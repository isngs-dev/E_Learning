import nodemailer from 'nodemailer';
import { isLoopbackHost, type WorkerConfig } from '../config/env.ts';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(message: EmailMessage): Promise<void>;
  close(): void;
}

/**
 * SMTP mailer (Mailpit locally, SendGrid in hosted environments).
 * The X-SMTPAPI header disables SendGrid click tracking so password links are never
 * rewritten through a third-party tracking domain (ADR 0012). Other servers ignore it.
 */
export function createMailer(config: WorkerConfig): Mailer {
  const transport = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    // Production refuses to send unencrypted, except to a server on this machine (local E2E).
    requireTLS: config.NODE_ENV === 'production' && !isLoopbackHost(config.SMTP_HOST),
    ...(config.SMTP_USER === undefined
      ? {}
      : { auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD ?? '' } }),
  });
  return {
    async send(message) {
      await transport.sendMail({
        from: config.EMAIL_FROM,
        ...message,
        headers: {
          'X-SMTPAPI': JSON.stringify({ filters: { clicktrack: { settings: { enable: 0 } } } }),
        },
      });
    },
    close: () => {
      transport.close();
    },
  };
}
