CREATE TABLE "balls" (
	"id" serial PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"innings_number" integer NOT NULL,
	"seq" integer NOT NULL,
	"over_number" integer NOT NULL,
	"ball_in_over" integer NOT NULL,
	"legal_ball" boolean NOT NULL,
	"batter_name" text NOT NULL,
	"non_striker_name" text NOT NULL,
	"bowler_name" text NOT NULL,
	"runs_off_bat" integer DEFAULT 0 NOT NULL,
	"extras" integer DEFAULT 0 NOT NULL,
	"extra_type" text,
	"total_runs" integer DEFAULT 0 NOT NULL,
	"is_wicket" boolean DEFAULT false NOT NULL,
	"wicket_type" text,
	"dismissed_player" text,
	"is_four" boolean DEFAULT false NOT NULL,
	"is_six" boolean DEFAULT false NOT NULL,
	"event_label" text NOT NULL,
	"commentary" text NOT NULL,
	"commentary_source" text DEFAULT 'fallback' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"user_id" integer NOT NULL,
	"user_display_name" text NOT NULL,
	"user_role" text DEFAULT 'fan' NOT NULL,
	"message" text NOT NULL,
	"moderation_status" text DEFAULT 'approved' NOT NULL,
	"moderation_reason" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "innings" (
	"id" serial PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"innings_number" integer NOT NULL,
	"batting_team" text NOT NULL,
	"bowling_team" text NOT NULL,
	"total_runs" integer DEFAULT 0 NOT NULL,
	"wickets" integer DEFAULT 0 NOT NULL,
	"legal_balls" integer DEFAULT 0 NOT NULL,
	"extras_total" integer DEFAULT 0 NOT NULL,
	"extras_wides" integer DEFAULT 0 NOT NULL,
	"extras_no_balls" integer DEFAULT 0 NOT NULL,
	"extras_byes" integer DEFAULT 0 NOT NULL,
	"extras_leg_byes" integer DEFAULT 0 NOT NULL,
	"target" integer,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"series" text DEFAULT 'KrikBuzz Premier T20' NOT NULL,
	"format" text DEFAULT 'T20' NOT NULL,
	"venue" text NOT NULL,
	"team_a" text NOT NULL,
	"team_a_short" text NOT NULL,
	"team_b" text NOT NULL,
	"team_b_short" text NOT NULL,
	"overs_limit" integer DEFAULT 20 NOT NULL,
	"status" text DEFAULT 'live' NOT NULL,
	"current_innings" integer DEFAULT 1 NOT NULL,
	"simulator_running" boolean DEFAULT true NOT NULL,
	"simulator_interval_ms" integer DEFAULT 3000 NOT NULL,
	"toss_info" text DEFAULT '' NOT NULL,
	"result_text" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "moderation_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"user_id" integer NOT NULL,
	"user_display_name" text NOT NULL,
	"message_preview" text NOT NULL,
	"status" text NOT NULL,
	"reason" text NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" serial PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"team" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"batting_order" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prediction_results" (
	"id" serial PRIMARY KEY NOT NULL,
	"prediction_id" integer NOT NULL,
	"match_id" text NOT NULL,
	"innings_number" integer NOT NULL,
	"over_number" integer NOT NULL,
	"user_id" integer NOT NULL,
	"user_display_name" text NOT NULL,
	"actual_runs" integer NOT NULL,
	"actual_bucket" text NOT NULL,
	"predicted_bucket" text NOT NULL,
	"points" integer NOT NULL,
	"outcome" text NOT NULL,
	"settled_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "prediction_results_prediction_id_unique" UNIQUE("prediction_id")
);
--> statement-breakpoint
CREATE TABLE "predictions" (
	"id" serial PRIMARY KEY NOT NULL,
	"match_id" text NOT NULL,
	"innings_number" integer NOT NULL,
	"over_number" integer NOT NULL,
	"user_id" integer NOT NULL,
	"user_display_name" text NOT NULL,
	"bucket" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"password_hash" text,
	"role" text DEFAULT 'fan' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "balls" ADD CONSTRAINT "balls_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "innings" ADD CONSTRAINT "innings_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_events" ADD CONSTRAINT "moderation_events_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "moderation_events" ADD CONSTRAINT "moderation_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prediction_results" ADD CONSTRAINT "prediction_results_prediction_id_predictions_id_fk" FOREIGN KEY ("prediction_id") REFERENCES "public"."predictions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prediction_results" ADD CONSTRAINT "prediction_results_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prediction_results" ADD CONSTRAINT "prediction_results_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "balls_match_seq_idx" ON "balls" USING btree ("match_id","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "innings_match_num_idx" ON "innings" USING btree ("match_id","innings_number");--> statement-breakpoint
CREATE UNIQUE INDEX "players_match_team_name_idx" ON "players" USING btree ("match_id","team","name");--> statement-breakpoint
CREATE UNIQUE INDEX "predictions_unique_user_over_idx" ON "predictions" USING btree ("match_id","innings_number","over_number","user_id");