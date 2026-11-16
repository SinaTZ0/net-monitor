CREATE TABLE "config_fetch" (
	"device_id" integer PRIMARY KEY NOT NULL,
	"attempted_at" timestamp with time zone NOT NULL,
	"succeeded_at" timestamp with time zone,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "config_version" ADD COLUMN "lines_added" integer;--> statement-breakpoint
ALTER TABLE "config_version" ADD COLUMN "lines_removed" integer;--> statement-breakpoint
ALTER TABLE "config_fetch" ADD CONSTRAINT "config_fetch_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;