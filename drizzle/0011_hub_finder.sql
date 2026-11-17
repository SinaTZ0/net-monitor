CREATE TABLE "hub_note" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "hub_note_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"device_id" integer NOT NULL,
	"port" text NOT NULL,
	"note" text NOT NULL,
	"noted_by" text,
	"noted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hub_note_device_id_port_unique" UNIQUE("device_id","port")
);
--> statement-breakpoint
CREATE TABLE "mac_port" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "mac_port_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"device_id" integer NOT NULL,
	"port" text NOT NULL,
	"macs" jsonb NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"peak_macs" jsonb NOT NULL,
	"peak_at" timestamp with time zone NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mac_port_device_id_port_unique" UNIQUE("device_id","port")
);
--> statement-breakpoint
CREATE TABLE "mac_read" (
	"device_id" integer PRIMARY KEY NOT NULL,
	"queued_at" timestamp with time zone,
	"attempted_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "hub_note" ADD CONSTRAINT "hub_note_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_note" ADD CONSTRAINT "hub_note_noted_by_user_id_fk" FOREIGN KEY ("noted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mac_port" ADD CONSTRAINT "mac_port_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mac_read" ADD CONSTRAINT "mac_read_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mac_port_last_seen_at_idx" ON "mac_port" USING btree ("last_seen_at");