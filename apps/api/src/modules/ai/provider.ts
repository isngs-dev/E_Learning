import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { type AiInsight, AiInsightSchema } from '@elearning/contracts';
import { z } from 'zod';
import type { AiModel, Usage } from './rules.ts';

/** The AI's mark for one written answer (D-49). Range is checked against the question later. */
export const AiMarkSchema = z.object({
  marks: z.number().int().min(0),
  comment: z.string().min(1).max(1000),
});
export type AiMark = z.infer<typeof AiMarkSchema>;

export type AiMarkReply =
  | { outcome: 'OK'; mark: AiMark; usage: Usage }
  | { outcome: 'REFUSED' | 'INVALID_OUTPUT'; usage: Usage };

export type AiReply =
  | { outcome: 'OK'; insight: AiInsight; usage: Usage }
  | { outcome: 'REFUSED' | 'INVALID_OUTPUT'; usage: Usage };

/** Provider-neutral boundary (ADR 0007). Tests use a stand-in; nothing else calls a vendor. */
export interface AiProvider {
  readonly model: AiModel;
  /** Throws when the provider cannot be reached: timeouts, rate limits, outages, credentials. */
  analyse(prompt: { system: string; user: string }): Promise<AiReply>;
  /** Marks one written answer. Throws like `analyse` when the provider cannot be reached. */
  mark(prompt: { system: string; user: string }): Promise<AiMarkReply>;
}

const INSIGHT_FORMAT = zodOutputFormat(AiInsightSchema);
const MARK_FORMAT = zodOutputFormat(AiMarkSchema);

/**
 * Claude through the official SDK. The schema constrains the reply; length limits the API
 * cannot enforce are checked here, so an over-long reply is stored as invalid, with its usage.
 */
export function anthropicProvider(model: AiModel, apiKey?: string): AiProvider {
  // The SDK retries timeouts, 429 and 5xx twice; nothing retries on top of that.
  const client = new Anthropic({
    ...(apiKey === undefined ? {} : { apiKey }),
    timeout: 60_000,
    maxRetries: 2,
  });
  return {
    model,
    async analyse({ system, user }) {
      const response = await client.messages.create({
        model,
        max_tokens: 16_000,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: { effort: 'medium', format: INSIGHT_FORMAT },
      });
      const usage = {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      };
      if (response.stop_reason === 'refusal') return { outcome: 'REFUSED', usage };
      const text = response.content.find((block) => block.type === 'text')?.text;
      if (response.stop_reason !== 'end_turn' || text === undefined) {
        return { outcome: 'INVALID_OUTPUT', usage };
      }
      return parseInsight(text, usage);
    },
    async mark({ system, user }) {
      const response = await client.messages.create({
        model,
        max_tokens: 4_000,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: { effort: 'medium', format: MARK_FORMAT },
      });
      const usage = {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      };
      if (response.stop_reason === 'refusal') return { outcome: 'REFUSED', usage };
      const text = response.content.find((block) => block.type === 'text')?.text;
      if (response.stop_reason !== 'end_turn' || text === undefined) {
        return { outcome: 'INVALID_OUTPUT', usage };
      }
      return parseMark(text, usage);
    },
  };
}

export function parseMark(text: string, usage: Usage): AiMarkReply {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { outcome: 'INVALID_OUTPUT', usage };
  }
  const parsed = AiMarkSchema.safeParse(json);
  return parsed.success
    ? { outcome: 'OK', mark: parsed.data, usage }
    : { outcome: 'INVALID_OUTPUT', usage };
}

export function parseInsight(text: string, usage: Usage): AiReply {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { outcome: 'INVALID_OUTPUT', usage };
  }
  const parsed = AiInsightSchema.safeParse(json);
  return parsed.success
    ? { outcome: 'OK', insight: parsed.data, usage }
    : { outcome: 'INVALID_OUTPUT', usage };
}
