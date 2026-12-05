-- Sprint 8: course certificates (D-07). One per enrolment, never deleted; revocation keeps the row.
CREATE TYPE "public"."certificate_status" AS ENUM('ISSUED', 'REVOKED');--> statement-breakpoint
CREATE TABLE "certificates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"reference" text NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"learner_name" text NOT NULL,
	"course_title" text NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" "certificate_status" DEFAULT 'ISSUED' NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoked_reason" text,
	CONSTRAINT "certificates_reference_unique" UNIQUE("reference"),
	CONSTRAINT "certificates_enrolmentId_unique" UNIQUE("enrolment_id")
);
--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Certificates are never deleted or edited; the only change is ISSUED -> REVOKED with its reason.
CREATE FUNCTION "certificate_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'ISSUED' AND NEW.status = 'REVOKED'
     AND NEW.revoked_at IS NOT NULL AND NEW.revoked_reason IS NOT NULL
     AND (to_jsonb(NEW) - 'status' - 'revoked_at' - 'revoked_by' - 'revoked_reason')
       = (to_jsonb(OLD) - 'status' - 'revoked_at' - 'revoked_by' - 'revoked_reason') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'certificate % cannot be changed', OLD.id USING ERRCODE = 'check_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER "certificates_fixed" BEFORE UPDATE OR DELETE ON "certificates"
  FOR EACH ROW EXECUTE FUNCTION "certificate_guard"();
