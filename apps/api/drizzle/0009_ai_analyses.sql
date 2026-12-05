-- Sprint 7: AI analyses of a learner's results (ADR 0007). Advisory only; the prompt itself is not stored.
CREATE TYPE "public"."ai_analysis_status" AS ENUM('PENDING', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."ai_failure" AS ENUM('UNAVAILABLE', 'REFUSED', 'INVALID_OUTPUT', 'BUDGET', 'NOTHING_TO_ANALYSE');--> statement-breakpoint
CREATE TABLE "ai_analyses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"status" "ai_analysis_status" DEFAULT 'PENDING' NOT NULL,
	"requested_by" uuid,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"failure" "ai_failure",
	"model" text,
	"prompt_version" text,
	"input_hash" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" integer DEFAULT 0 NOT NULL,
	"insight" jsonb
);
--> statement-breakpoint
ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_analyses_enrolment_id_requested_at_index" ON "ai_analyses" USING btree ("enrolment_id","requested_at");--> statement-breakpoint
CREATE INDEX "ai_analyses_requested_at_index" ON "ai_analyses" USING btree ("requested_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_analyses_one_pending" ON "ai_analyses" USING btree ("enrolment_id") WHERE "ai_analyses"."status" = 'PENDING';