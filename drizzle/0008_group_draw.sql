CREATE TABLE "draw_places" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"edition_year" smallint NOT NULL,
	"place" varchar(2) NOT NULL,
	"team_id" uuid NOT NULL,
	"drawn_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "draw_places" ADD CONSTRAINT "draw_places_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "draw_places" ADD CONSTRAINT "draw_places_drawn_by_users_id_fk" FOREIGN KEY ("drawn_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "draw_places_edition_place_idx" ON "draw_places" USING btree ("edition_year","place");--> statement-breakpoint
CREATE UNIQUE INDEX "draw_places_team_idx" ON "draw_places" USING btree ("team_id");