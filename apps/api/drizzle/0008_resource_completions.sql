-- Sprint 6: resources a learner marked complete (D-12). Only the time of marking is kept.
CREATE TABLE "resource_completions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"resource_id" uuid NOT NULL,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resource_completions_enrolmentId_resourceId_unique" UNIQUE("enrolment_id","resource_id")
);
--> statement-breakpoint
ALTER TABLE "resource_completions" ADD CONSTRAINT "resource_completions_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_completions" ADD CONSTRAINT "resource_completions_resource_id_learning_resources_id_fk" FOREIGN KEY ("resource_id") REFERENCES "public"."learning_resources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "resource_completions_resource_id_index" ON "resource_completions" USING btree ("resource_id");