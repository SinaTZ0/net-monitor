ALTER TABLE "config_fetch" ADD COLUMN "host_key" text;--> statement-breakpoint
ALTER TABLE "config_fetch" ADD COLUMN "offered_host_key" text;--> statement-breakpoint
ALTER TABLE "config_fetch" ADD COLUMN "startup" text;--> statement-breakpoint
ALTER TABLE "config_fetch" ADD COLUMN "unsaved" boolean;