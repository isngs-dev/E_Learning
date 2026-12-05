# ADR 0005: DigitalOcean Spaces private storage with quarantine-then-promote uploads

- Status: Accepted, implemented in Sprint 2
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

## Implementation notes (Sprint 2)

- Adapter: `apps/api/src/lib/storage.ts` (AWS SDK v3, path-style URLs so there is one storage origin for the CSP, checksums only when required so presigned part URLs work). Config: `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`; https is required in production except on loopback.
- Upload: `POST /api/v1/admin/topics/:id/uploads` refuses types and sizes outside D-20, then opens a multipart upload into `quarantine/`. The browser asks for part links in batches (15-minute links, 16 MiB parts, 3 in parallel) and completes the upload, which adds the resource and queues `courses.verify-upload` in one transaction.
- Verification (worker): stored size must equal the declared size and the limit; the signature must match the extension (`%PDF-`, MP4 `ftyp`, WebM EBML + `webm`, Office ZIP with `[Content_Types].xml` and the right main part; macro projects are rejected). Only the first 4 KB and the ZIP directory are read. Passed files are copied to `content/` with the right content type; failed files are deleted and the reason is shown to the Admin. No antivirus yet (D-37).
- Delivery: `GET /api/v1/{admin|learner}/resources/:id/file` checks access (learners: enrolment, visible course, live module/topic/resource, `AVAILABLE` file; otherwise 404) and answers `302` to a 5-minute presigned GET with `Cache-Control: no-store`, the detected content type and an RFC 6266 `Content-Disposition` (PDF and video inline, Office files as attachments). The video player asks for a fresh link if one expires mid-playback.
- Malware scan (Sprint 9, D-37): after the size and signature checks, the worker streams the quarantined object to ClamAV (`clamd` INSTREAM over TCP, 4 MiB chunks, nothing written to the worker's disk). A threat means `REJECTED` and the object deleted. No answer (scanner down, timeout, clamd error) throws, so the job retries and the file stays quarantined: it fails closed. `MALWARE_SCAN=clamav` is required in production. ClamAV limits are set to 2047 MiB with `AlertExceedsMax`, so anything bigger than it can scan is rejected, never passed.
- Clean-up: the worker job `courses.purge-abandoned-uploads` (hourly) removes uploads never attached to a resource after 24 hours. On Spaces, also add the 7-day lifecycle rule for `quarantine/` and incomplete multipart uploads when the bucket is created.
- Bucket set-up: `npm run storage:setup -w @elearning/api` (or `node apps/api/dist/cli/storage-setup.js` hosted) creates the bucket if needed and sets CORS to allow `PUT/GET/HEAD` from `PUBLIC_ORIGIN` and expose `ETag`.
- Local and CI: SeaweedFS 4.56 (`chrislusf/seaweedfs`), since MinIO's images are no longer published. Verified against it: per-origin CORS, presigned multipart, range reads, server-side copy, and refusal of unsigned, tampered and expired requests.
