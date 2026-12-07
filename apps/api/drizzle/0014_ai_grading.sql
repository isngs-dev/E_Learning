CREATE TYPE "public"."ai_grading_status" AS ENUM('PENDING', 'GRADED', 'FAILED');--> statement-breakpoint
ALTER TYPE "public"."grade_method" ADD VALUE 'AI';--> statement-breakpoint
CREATE TABLE "ai_gradings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"status" "ai_grading_status" DEFAULT 'PENDING' NOT NULL,
	"failure" "ai_failure",
	"model" text,
	"prompt_version" text,
	"input_hash" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "ai_gradings_attemptId_unique" UNIQUE("attempt_id")
);
--> statement-breakpoint
ALTER TABLE "ai_gradings" ADD CONSTRAINT "ai_gradings_attempt_id_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_gradings_started_at_index" ON "ai_gradings" USING btree ("started_at");