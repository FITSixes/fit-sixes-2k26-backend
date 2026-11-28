CREATE TYPE "public"."announcement_audience" AS ENUM('ALL', 'CAPTAINS', 'PUBLIC');--> statement-breakpoint
CREATE TYPE "public"."announcement_severity" AS ENUM('INFO', 'WARNING', 'URGENT');--> statement-breakpoint
CREATE TYPE "public"."email_token_purpose" AS ENUM('EMAIL_VERIFY', 'PASSWORD_RESET');--> statement-breakpoint
CREATE TYPE "public"."organization_type" AS ENUM('UNIVERSITY', 'INDUSTRY', 'INTERNAL');--> statement-breakpoint
CREATE TYPE "public"."stat_computed_source" AS ENUM('PARTICIPANTS', 'MATCHES', 'ORGANIZATIONS');--> statement-breakpoint
CREATE TYPE "public"."stat_mode" AS ENUM('MANUAL', 'AUTO_COMPUTED');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('CAPTAIN', 'SCORER', 'REVIEWER', 'ADMIN');--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"full_name" varchar(120) NOT NULL,
	"phone" varchar(30) NOT NULL,
	"organization_type" "organization_type" NOT NULL,
	"organization_name" varchar(150) NOT NULL,
	"role" "user_role" DEFAULT 'CAPTAIN' NOT NULL,
	"email_verified_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"refresh_token_hash" text NOT NULL,
	"user_agent" text,
	"ip_address" "inet",
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_refresh_token_hash_unique" UNIQUE("refresh_token_hash")
);
--> statement-breakpoint
CREATE TABLE "email_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" "email_token_purpose" NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "event_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"edition_year" smallint NOT NULL,
	"event_name" varchar(120) NOT NULL,
	"event_start_at" timestamp with time zone,
	"timezone" varchar(40) DEFAULT 'Asia/Colombo' NOT NULL,
	"hero_badge_text" varchar(80) DEFAULT 'Date announcing soon' NOT NULL,
	"is_preview_mode" boolean DEFAULT false NOT NULL,
	"preview_notice_text" varchar(120) DEFAULT 'Design preview, not the live site' NOT NULL,
	"registration_open_at" timestamp with time zone,
	"registration_close_at" timestamp with time zone,
	"squad_lock_at" timestamp with time zone,
	"partner_section_label" varchar(80) DEFAULT 'Our 2026 partners' NOT NULL,
	"partner_display_year" smallint DEFAULT 2026 NOT NULL,
	"venue_name" varchar(160),
	"venue_map_url" text,
	"contact_email" varchar(255),
	"contact_phone" varchar(30),
	"divisions_config" jsonb NOT NULL,
	"how_to_register_md" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_configs_edition_year_unique" UNIQUE("edition_year")
);
--> statement-breakpoint
CREATE TABLE "winners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"edition_year" smallint NOT NULL,
	"division" varchar(30) NOT NULL,
	"title" varchar(100) NOT NULL,
	"team_name" varchar(120) NOT NULL,
	"runner_up_team_name" varchar(120),
	"image_url" text NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"is_published" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"edition_year" smallint NOT NULL,
	"name" varchar(120) NOT NULL,
	"tier" varchar(30) NOT NULL,
	"logo_url" text NOT NULL,
	"website_url" text,
	"dark_background" boolean DEFAULT false NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"is_published" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"edition_year" smallint DEFAULT 2026 NOT NULL,
	"image_url" text NOT NULL,
	"alt_text" varchar(180) NOT NULL,
	"caption" varchar(300),
	"gallery_column" smallint NOT NULL,
	"gallery_order" smallint DEFAULT 0 NOT NULL,
	"show_in_ring" boolean DEFAULT false NOT NULL,
	"ring_order" smallint,
	"width" integer,
	"height" integer,
	"is_published" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_stats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(40) NOT NULL,
	"label" varchar(60) NOT NULL,
	"manual_value" integer NOT NULL,
	"suffix" varchar(8) DEFAULT '+' NOT NULL,
	"background_image_url" text NOT NULL,
	"mode" "stat_mode" DEFAULT 'MANUAL' NOT NULL,
	"computed_source" "stat_computed_source",
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"is_published" boolean DEFAULT true NOT NULL,
	CONSTRAINT "site_stats_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(140) NOT NULL,
	"body" text NOT NULL,
	"severity" "announcement_severity" DEFAULT 'INFO' NOT NULL,
	"target_audience" "announcement_audience" DEFAULT 'ALL' NOT NULL,
	"is_pinned" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"action" varchar(60) NOT NULL,
	"entity_type" varchar(40) NOT NULL,
	"entity_id" uuid NOT NULL,
	"before_state" jsonb,
	"after_state" jsonb,
	"ip_address" "inet",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_tokens" ADD CONSTRAINT "email_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_configs" ADD CONSTRAINT "event_configs_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_lower_uidx" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "users_role_is_active_idx" ON "users" USING btree ("role","is_active");--> statement-breakpoint
CREATE INDEX "sessions_user_id_expires_at_idx" ON "sessions" USING btree ("user_id","expires_at");--> statement-breakpoint
CREATE INDEX "email_tokens_user_purpose_expires_idx" ON "email_tokens" USING btree ("user_id","purpose","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "event_configs_active_uidx" ON "event_configs" USING btree ("is_active") WHERE "event_configs"."is_active" = true;--> statement-breakpoint
CREATE INDEX "winners_published_sort_year_idx" ON "winners" USING btree ("is_published","sort_order","edition_year");--> statement-breakpoint
CREATE INDEX "partners_year_published_sort_idx" ON "partners" USING btree ("edition_year","is_published","sort_order");--> statement-breakpoint
CREATE INDEX "media_assets_published_col_order_idx" ON "media_assets" USING btree ("is_published","gallery_column","gallery_order");--> statement-breakpoint
CREATE INDEX "media_assets_ring_order_idx" ON "media_assets" USING btree ("ring_order") WHERE "media_assets"."is_published" = true AND "media_assets"."show_in_ring" = true;--> statement-breakpoint
CREATE INDEX "announcements_published_pinned_expires_idx" ON "announcements" USING btree ("published_at","is_pinned","expires_at");--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity_type","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_user_id","created_at");