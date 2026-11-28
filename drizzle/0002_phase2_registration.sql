CREATE TYPE "public"."division" AS ENUM('MENS_INDUSTRY', 'WOMENS_INDUSTRY', 'MENS_UNIVERSITY', 'WOMENS_UNIVERSITY');--> statement-breakpoint
CREATE TYPE "public"."identifier_type" AS ENUM('NIC', 'UNIVERSITY_ID', 'COMPANY_ID');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('BANK_TRANSFER', 'CASH_DEPOSIT', 'ONLINE_TRANSFER');--> statement-breakpoint
CREATE TYPE "public"."payment_slip_status" AS ENUM('PENDING', 'VERIFIED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."player_role" AS ENUM('BATTER', 'BOWLER', 'ALL_ROUNDER', 'WICKET_KEEPER');--> statement-breakpoint
CREATE TYPE "public"."team_status" AS ENUM('DRAFT', 'PENDING_VERIFICATION', 'CHANGES_REQUESTED', 'APPROVED', 'WAITLISTED', 'REJECTED', 'WITHDRAWN');--> statement-breakpoint
CREATE TABLE "teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"edition_year" smallint DEFAULT 2026 NOT NULL,
	"registration_code" varchar(24),
	"captain_user_id" uuid NOT NULL,
	"division" "division" NOT NULL,
	"team_name" varchar(100) NOT NULL,
	"organization_name" varchar(150) NOT NULL,
	"captain_name" varchar(120) NOT NULL,
	"captain_email" varchar(255) NOT NULL,
	"captain_phone" varchar(30) NOT NULL,
	"vice_captain_phone" varchar(30),
	"status" "team_status" DEFAULT 'DRAFT' NOT NULL,
	"fee_amount_lkr" integer NOT NULL,
	"review_notes" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teams_registration_code_unique" UNIQUE("registration_code")
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"full_name" varchar(120) NOT NULL,
	"role" "player_role" NOT NULL,
	"is_captain" boolean DEFAULT false NOT NULL,
	"is_substitute" boolean DEFAULT false NOT NULL,
	"identifier_type" "identifier_type" NOT NULL,
	"identifier_number" varchar(40) NOT NULL,
	"jersey_number" smallint,
	"tshirt_size" varchar(8),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_slips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"file_key" text NOT NULL,
	"file_mime_type" varchar(80) NOT NULL,
	"file_size_bytes" integer NOT NULL,
	"bank_name" varchar(100) NOT NULL,
	"payment_method" "payment_method" NOT NULL,
	"reference_number" varchar(100) NOT NULL,
	"paid_amount_lkr" integer NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"status" "payment_slip_status" DEFAULT 'PENDING' NOT NULL,
	"reviewer_notes" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_captain_user_id_users_id_fk" FOREIGN KEY ("captain_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_slips" ADD CONSTRAINT "payment_slips_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_slips" ADD CONSTRAINT "payment_slips_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_slips" ADD CONSTRAINT "payment_slips_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "teams_edition_division_name_uidx" ON "teams" USING btree ("edition_year","division",lower("team_name")) WHERE "teams"."status" <> 'WITHDRAWN';--> statement-breakpoint
CREATE INDEX "teams_captain_user_id_idx" ON "teams" USING btree ("captain_user_id");--> statement-breakpoint
CREATE INDEX "teams_edition_status_division_idx" ON "teams" USING btree ("edition_year","status","division");--> statement-breakpoint
CREATE INDEX "players_team_id_idx" ON "players" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "players_identifier_number_idx" ON "players" USING btree ("identifier_number");--> statement-breakpoint
CREATE INDEX "payment_slips_team_created_idx" ON "payment_slips" USING btree ("team_id","created_at" desc);--> statement-breakpoint
CREATE INDEX "payment_slips_status_created_idx" ON "payment_slips" USING btree ("status","created_at" asc);--> statement-breakpoint
CREATE INDEX "payment_slips_reference_number_idx" ON "payment_slips" USING btree ("reference_number");