import helmet from '@fastify/helmet';
import type { FastifyInstance } from 'fastify';

/**
 * React Aria injects one fixed stylesheet (`touch-action` for pressable elements, id
 * `react-aria-pressable-style`). It is allowed by exact hash rather than 'unsafe-inline'.
 * If a React Aria upgrade changes it, the E2E console-error check fails and this hash
 * must be recomputed from node_modules/react-aria/dist/private/interactions/usePress.mjs.
 */
const REACT_ARIA_PRESSABLE_STYLE_HASH = "'sha256-38RhXrc7EdReTKsOm23ZPOCUgniTUUcjky8QOOrQx6o='";

/** Security headers, including a strict Content Security Policy (Security.md §4). */
export async function registerSecurityHeaders(
  app: FastifyInstance,
  { storageOrigin }: { storageOrigin: string },
): Promise<void> {
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", REACT_ARIA_PRESSABLE_STYLE_HASH],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        // Browsers upload straight to private storage and play video from presigned links.
        connectSrc: ["'self'", storageOrigin],
        mediaSrc: ["'self'", storageOrigin],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
    crossOriginEmbedderPolicy: false,
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
}
