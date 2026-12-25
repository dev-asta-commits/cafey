ALTER TABLE "user_pref" DROP COLUMN "layout";--> statement-breakpoint
ALTER TABLE "user_pref" ADD COLUMN "zen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE TABLE "palette" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"theme" text NOT NULL,
	"share_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "palette_share_code_unique" UNIQUE("share_code")
);
--> statement-breakpoint
ALTER TABLE "palette" ADD CONSTRAINT "palette_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
