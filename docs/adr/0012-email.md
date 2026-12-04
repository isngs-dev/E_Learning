# ADR 0012: Transactional email through SendGrid SMTP

- Status: Accepted (implementation in Sprint 1)
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Decision

- Nodemailer over SMTP: Mailpit locally, SendGrid in staging and production. The SendGrid API key is limited to Mail Send.
- Emails are sent by the worker with retries.
- Click tracking is disabled, so reset and invitation tokens are never rewritten through a tracking domain.
- SPF, DKIM and DMARC must be configured for the sender domain before Sprint 1 exit.
- Password-reset responses are identical whether or not the account exists.
