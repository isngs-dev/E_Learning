# ADR 0005: DigitalOcean Spaces private storage with quarantine-then-promote uploads

- Status: Accepted (implementation in Sprint 2)
- Date: 2026-12-04
- Owner: Engineering (Sprint 0)

## Context

D-27 approved DigitalOcean Spaces. Render has no object storage, and Render disks block scaling and zero-downtime deploys.

## Decision

- One bucket per environment, plus a separate backups bucket. Objects use the `private` ACL and there is no bucket policy.
- The application talks to Spaces through the AWS SDK v3 with a custom endpoint, behind a storage adapter. Runtime keys are limited to their own bucket.
- Upload: the server issues a presigned multipart upload to `quarantine/<opaque key>`. The worker then verifies size, magic bytes and the allowlist (D-20), optionally scans the file, and promotes it to `content/`. The file is served only when its status is `AVAILABLE`.
- Download: a presigned GET URL valid for 5 minutes or less, issued only after an enrolment check. The Spaces CDN is off.
- Lifecycle rules remove stale quarantine objects and incomplete multipart uploads after 7 days. Versioning is on and must be enabled through the API.

## Consequences

Encryption at rest must be confirmed with DigitalOcean (D-30). File backups need a scheduled cross-region copy (D-31).
