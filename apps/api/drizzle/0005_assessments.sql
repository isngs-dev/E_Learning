-- Hand-edited: item position unique is DEFERRABLE (reorders swap positions) and the
-- immutability triggers at the end freeze published versions, their items and item objectives.
CREATE TYPE "public"."assessment_stage" AS ENUM('COURSE_PRE', 'MODULE_PRE', 'MODULE_POST', 'COURSE_POST');--> statement-breakpoint
CREATE TYPE "public"."benchmark_metric" AS ENUM('POST_SCORE', 'IMPROVEMENT', 'OBJECTIVE_SCORE');--> statement-breakpoint
CREATE TYPE "public"."pairing_mode" AS ENUM('SAME_QUESTIONS', 'EQUIVALENT_OBJECTIVES');--> statement-breakpoint
CREATE TYPE "public"."question_type" AS ENUM('SINGLE_CHOICE', 'MULTIPLE_SELECT', 'TRUE_FALSE', 'DESCRIPTIVE');--> statement-breakpoint
CREATE TYPE "public"."assessment_version_status" AS ENUM('DRAFT', 'PUBLISHED', 'SUPERSEDED');--> statement-breakpoint
CREATE TABLE "assessment_item_objectives" (
	"item_id" uuid NOT NULL,
	"objective_id" uuid NOT NULL,
	CONSTRAINT "assessment_item_objectives_item_id_objective_id_pk" PRIMARY KEY("item_id","objective_id")
);
--> statement-breakpoint
CREATE TABLE "assessment_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"assessment_version_id" uuid NOT NULL,
	"question_id" uuid DEFAULT uuidv7() NOT NULL,
	"position" integer NOT NULL,
	"type" "question_type" NOT NULL,
	"content" jsonb NOT NULL,
	"marks" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_items_version_position" UNIQUE("assessment_version_id","position") DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT "assessment_items_assessmentVersionId_questionId_unique" UNIQUE("assessment_version_id","question_id"),
	CONSTRAINT "marks_range" CHECK ("assessment_items"."marks" between 1 and 100),
	CONSTRAINT "position_positive" CHECK ("assessment_items"."position" > 0),
	CONSTRAINT "type_matches_content" CHECK ("assessment_items"."content" ->> 'type' = "assessment_items"."type"::text)
);
--> statement-breakpoint
CREATE TABLE "assessment_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"assessment_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"status" "assessment_version_status" DEFAULT 'DRAFT' NOT NULL,
	"pass_mark_percent" integer,
	"pairing_mode" "pairing_mode",
	"policy" jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"published_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_versions_assessmentId_versionNo_unique" UNIQUE("assessment_id","version_no"),
	CONSTRAINT "pass_mark_range" CHECK ("assessment_versions"."pass_mark_percent" between 1 and 100),
	CONSTRAINT "published_has_publisher" CHECK (("assessment_versions"."status" = 'DRAFT') = ("assessment_versions"."published_at" is null and "assessment_versions"."published_by" is null))
);
--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"course_id" uuid NOT NULL,
	"module_id" uuid,
	"stage" "assessment_stage" NOT NULL,
	"title" text NOT NULL,
	"created_by" uuid NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "module_iff_module_stage" CHECK (("assessments"."stage" in ('MODULE_PRE', 'MODULE_POST')) = ("assessments"."module_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "benchmarks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"course_id" uuid NOT NULL,
	"name" text NOT NULL,
	"is_kra" boolean DEFAULT false NOT NULL,
	"metric" "benchmark_metric" NOT NULL,
	"module_id" uuid,
	"objective_id" uuid,
	"threshold" integer NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "threshold_range" CHECK ("benchmarks"."threshold" between 0 and 100),
	CONSTRAINT "objective_iff_objective_metric" CHECK (("benchmarks"."metric" = 'OBJECTIVE_SCORE') = ("benchmarks"."objective_id" is not null)),
	CONSTRAINT "objective_metric_course_level" CHECK ("benchmarks"."metric" <> 'OBJECTIVE_SCORE' or "benchmarks"."module_id" is null)
);
--> statement-breakpoint
CREATE TABLE "learning_objectives" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"course_id" uuid NOT NULL,
	"statement" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assessment_item_objectives" ADD CONSTRAINT "assessment_item_objectives_item_id_assessment_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."assessment_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_item_objectives" ADD CONSTRAINT "assessment_item_objectives_objective_id_learning_objectives_id_fk" FOREIGN KEY ("objective_id") REFERENCES "public"."learning_objectives"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_items" ADD CONSTRAINT "assessment_items_assessment_version_id_assessment_versions_id_fk" FOREIGN KEY ("assessment_version_id") REFERENCES "public"."assessment_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_versions" ADD CONSTRAINT "assessment_versions_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_versions" ADD CONSTRAINT "assessment_versions_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_module_id_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."modules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD CONSTRAINT "benchmarks_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD CONSTRAINT "benchmarks_module_id_modules_id_fk" FOREIGN KEY ("module_id") REFERENCES "public"."modules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benchmarks" ADD CONSTRAINT "benchmarks_objective_id_learning_objectives_id_fk" FOREIGN KEY ("objective_id") REFERENCES "public"."learning_objectives"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_objectives" ADD CONSTRAINT "learning_objectives_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assessment_item_objectives_objective_id_index" ON "assessment_item_objectives" USING btree ("objective_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_versions_one_draft" ON "assessment_versions" USING btree ("assessment_id") WHERE "assessment_versions"."status" = 'DRAFT';--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_versions_one_published" ON "assessment_versions" USING btree ("assessment_id") WHERE "assessment_versions"."status" = 'PUBLISHED';--> statement-breakpoint
CREATE UNIQUE INDEX "assessments_course_stage_live" ON "assessments" USING btree ("course_id","stage") WHERE "assessments"."module_id" is null and "assessments"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "assessments_module_stage_live" ON "assessments" USING btree ("module_id","stage") WHERE "assessments"."module_id" is not null and "assessments"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "benchmarks_course_id_index" ON "benchmarks" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "learning_objectives_course_id_index" ON "learning_objectives" USING btree ("course_id");--> statement-breakpoint
CREATE FUNCTION "assessment_version_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'DRAFT' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'PUBLISHED' AND NEW.status = 'SUPERSEDED'
     AND (to_jsonb(NEW) - 'status' - 'updated_at') = (to_jsonb(OLD) - 'status' - 'updated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'assessment version % is % and cannot be changed', OLD.id, OLD.status
    USING ERRCODE = 'check_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER "assessment_versions_immutable" BEFORE UPDATE OR DELETE ON "assessment_versions"
  FOR EACH ROW EXECUTE FUNCTION "assessment_version_guard"();
--> statement-breakpoint
CREATE FUNCTION "assessment_draft_required"(version_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  current_status assessment_version_status;
BEGIN
  SELECT status INTO current_status FROM assessment_versions WHERE id = version_id FOR SHARE;
  IF current_status IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'assessment version % is % and cannot be changed', version_id, current_status
      USING ERRCODE = 'check_violation';
  END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION "assessment_item_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM assessment_draft_required(OLD.assessment_version_id);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM assessment_draft_required(NEW.assessment_version_id);
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
--> statement-breakpoint
CREATE TRIGGER "assessment_items_immutable" BEFORE INSERT OR UPDATE OR DELETE ON "assessment_items"
  FOR EACH ROW EXECUTE FUNCTION "assessment_item_guard"();
--> statement-breakpoint
CREATE FUNCTION "assessment_item_objective_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  version_id uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT assessment_version_id INTO version_id FROM assessment_items WHERE id = OLD.item_id;
    -- Not found: the item itself is being deleted (cascade), which its own trigger checked.
    IF FOUND THEN PERFORM assessment_draft_required(version_id); END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    SELECT assessment_version_id INTO version_id FROM assessment_items WHERE id = NEW.item_id;
    IF FOUND THEN PERFORM assessment_draft_required(version_id); END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
--> statement-breakpoint
CREATE TRIGGER "assessment_item_objectives_immutable" BEFORE INSERT OR UPDATE OR DELETE ON "assessment_item_objectives"
  FOR EACH ROW EXECUTE FUNCTION "assessment_item_objective_guard"();
