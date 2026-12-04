# ADR 0008: React SPA, React Aria Components and a CSS-token design system

- Status: Accepted
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Decision

- React 19.3 with Vite 8.4, React Router 8.5 (data mode) and TanStack Query 5.108. The SPA is served by the API from the same origin.
- React Aria Components 1.23 provides the accessible, unstyled behaviour. Styling is CSS Modules on top of the design tokens in `apps/web/src/design-system/tokens.css`. Icons come from Phosphor (one family). IBM Plex Sans and Plex Serif fonts are self-hosted.
- Content Security Policy: `script-src 'self'` and `style-src 'self'`, plus one SHA-256 hash for React Aria's fixed `touch-action` stylesheet; `'unsafe-inline'` is never used. The E2E suite fails on any console error, so a changed stylesheet is caught.
- `npm run check:contrast` checks every token pair against WCAG 2.2 AA in CI.

## Consequences

- eslint-plugin-jsx-a11y does not yet support ESLint 10, so it is not used. Accessibility is enforced by React Aria and axe-core scans in Playwright at desktop, tablet and mobile sizes.
- Initial JS is about 150 kB gzipped. Route-level code splitting is planned for when feature routes arrive (Sprint 1).
