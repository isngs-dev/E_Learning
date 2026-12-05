-- Time limits (D-03 revised 2026-12-04). A timed attempt gets its deadline at start; the
-- attempt_guard trigger from 0006 already keeps every column but status, submitted_at and
-- updated_at fixed, so the deadline cannot move. The partial index serves the expiry sweep.
ALTER TABLE "attempts" ADD COLUMN "deadline_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "attempts_overdue" ON "attempts" USING btree ("deadline_at") WHERE "attempts"."status" = 'IN_PROGRESS' and "attempts"."deadline_at" is not null;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "deadline_after_start" CHECK ("attempts"."deadline_at" > "attempts"."started_at");