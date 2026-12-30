ALTER TABLE "focus_session" ADD COLUMN "extra_seconds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "focus_session" ADD COLUMN "completed" boolean DEFAULT true NOT NULL;