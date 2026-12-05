-- Hand-edited: the assessment_versions unique constraint moved before the composite foreign
-- key that needs it, and the integrity triggers appended at the end.
CREATE TYPE "public"."attempt_status" AS ENUM('IN_PROGRESS', 'PENDING_REVIEW', 'GRADED');--> statement-breakpoint
CREATE TYPE "public"."grade_method" AS ENUM('AUTO', 'MANUAL');--> statement-breakpoint
CREATE TABLE "attempt_grants" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"assessment_id" uuid NOT NULL,
	"granted_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attempt_results" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"raw_marks" integer NOT NULL,
	"max_marks" integer NOT NULL,
	"percentage" numeric(5, 2) NOT NULL,
	"passed" boolean NOT NULL,
	"rule_version" text NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	CONSTRAINT "attempt_results_attemptId_unique" UNIQUE("attempt_id"),
	CONSTRAINT "raw_in_range" CHECK ("attempt_results"."raw_marks" between 0 and "attempt_results"."max_marks")
);
--> statement-breakpoint
CREATE TABLE "attempts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"assessment_version_id" uuid NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"learner_id" uuid NOT NULL,
	"attempt_no" integer NOT NULL,
	"status" "attempt_status" DEFAULT 'IN_PROGRESS' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attempts_enrolmentId_assessmentId_attemptNo_unique" UNIQUE("enrolment_id","assessment_id","attempt_no"),
	CONSTRAINT "submitted_iff_not_in_progress" CHECK (("attempts"."status" = 'IN_PROGRESS') = ("attempts"."submitted_at" is null)),
	CONSTRAINT "attempt_no_positive" CHECK ("attempts"."attempt_no" > 0)
);
--> statement-breakpoint
CREATE TABLE "response_grades" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"response_id" uuid NOT NULL,
	"method" "grade_method" NOT NULL,
	"awarded_marks" integer NOT NULL,
	"max_marks" integer NOT NULL,
	"grader_id" uuid,
	"comment" text DEFAULT '' NOT NULL,
	"rule_version" text NOT NULL,
	"graded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "response_grades_responseId_unique" UNIQUE("response_id"),
	CONSTRAINT "awarded_in_range" CHECK ("response_grades"."awarded_marks" between 0 and "response_grades"."max_marks"),
	CONSTRAINT "manual_has_grader" CHECK (("response_grades"."method" = 'MANUAL') = ("response_grades"."grader_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "responses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"assessment_item_id" uuid NOT NULL,
	"answer" jsonb,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "responses_attemptId_assessmentItemId_unique" UNIQUE("attempt_id","assessment_item_id")
);
--> statement-breakpoint
ALTER TABLE "assessment_versions" ADD CONSTRAINT "assessment_versions_id_assessment" UNIQUE("id","assessment_id");--> statement-breakpoint
ALTER TABLE "attempt_grants" ADD CONSTRAINT "attempt_grants_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_grants" ADD CONSTRAINT "attempt_grants_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_grants" ADD CONSTRAINT "attempt_grants_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_results" ADD CONSTRAINT "attempt_results_attempt_id_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_learner_id_users_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempts" ADD CONSTRAINT "attempts_version_in_assessment_fk" FOREIGN KEY ("assessment_version_id","assessment_id") REFERENCES "public"."assessment_versions"("id","assessment_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "response_grades" ADD CONSTRAINT "response_grades_response_id_responses_id_fk" FOREIGN KEY ("response_id") REFERENCES "public"."responses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "response_grades" ADD CONSTRAINT "response_grades_grader_id_users_id_fk" FOREIGN KEY ("grader_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responses" ADD CONSTRAINT "responses_attempt_id_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "responses" ADD CONSTRAINT "responses_assessment_item_id_assessment_items_id_fk" FOREIGN KEY ("assessment_item_id") REFERENCES "public"."assessment_items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attempt_grants_enrolment_id_assessment_id_index" ON "attempt_grants" USING btree ("enrolment_id","assessment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "attempts_one_in_progress" ON "attempts" USING btree ("enrolment_id","assessment_id") WHERE "attempts"."status" = 'IN_PROGRESS';--> statement-breakpoint
CREATE INDEX "attempts_assessment_id_status_index" ON "attempts" USING btree ("assessment_id","status");--> statement-breakpoint
CREATE INDEX "attempts_learner_id_index" ON "attempts" USING btree ("learner_id");--> statement-breakpoint
--> statement-breakpoint
CREATE FUNCTION "attempt_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'attempt % cannot be deleted', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'submitted_at' - 'updated_at')
     IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'submitted_at' - 'updated_at')
     OR (OLD.status <> 'IN_PROGRESS' AND NEW.submitted_at IS DISTINCT FROM OLD.submitted_at)
     OR NOT (NEW.status = OLD.status
             OR (OLD.status = 'IN_PROGRESS' AND NEW.status IN ('PENDING_REVIEW', 'GRADED'))
             OR (OLD.status = 'PENDING_REVIEW' AND NEW.status = 'GRADED')) THEN
    RAISE EXCEPTION 'attempt % is % and cannot be changed this way', OLD.id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER "attempts_forward_only" BEFORE UPDATE OR DELETE ON "attempts"
  FOR EACH ROW EXECUTE FUNCTION "attempt_guard"();
--> statement-breakpoint
CREATE FUNCTION "response_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  attempt_row attempts%ROWTYPE;
  item_version uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.attempt_id <> OLD.attempt_id OR NEW.assessment_item_id <> OLD.assessment_item_id) THEN
    RAISE EXCEPTION 'a response cannot move to another attempt or question' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO attempt_row FROM attempts WHERE id = COALESCE(NEW.attempt_id, OLD.attempt_id) FOR SHARE;
  IF attempt_row.status IS DISTINCT FROM 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'attempt % is submitted and its answers cannot be changed', attempt_row.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT assessment_version_id INTO item_version FROM assessment_items WHERE id = NEW.assessment_item_id;
    IF item_version IS DISTINCT FROM attempt_row.assessment_version_id THEN
      RAISE EXCEPTION 'question % is not part of attempt %', NEW.assessment_item_id, attempt_row.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
--> statement-breakpoint
CREATE TRIGGER "responses_while_in_progress" BEFORE INSERT OR UPDATE OR DELETE ON "responses"
  FOR EACH ROW EXECUTE FUNCTION "response_guard"();
--> statement-breakpoint
CREATE FUNCTION "attempt_result_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.released_at IS NULL AND NEW.released_at IS NOT NULL
     AND (to_jsonb(NEW) - 'released_at') = (to_jsonb(OLD) - 'released_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'attempt result % cannot be changed', OLD.id USING ERRCODE = 'check_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER "attempt_results_fixed" BEFORE UPDATE OR DELETE ON "attempt_results"
  FOR EACH ROW EXECUTE FUNCTION "attempt_result_guard"();
