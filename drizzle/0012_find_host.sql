CREATE TABLE "arp_change" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "arp_change_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"device_id" integer NOT NULL,
	"ip" "inet" NOT NULL,
	"from_mac" text NOT NULL,
	"to_mac" text NOT NULL,
	"from_seen_at" timestamp with time zone NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "arp_entry" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "arp_entry_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"device_id" integer NOT NULL,
	"ip" "inet" NOT NULL,
	"mac" text NOT NULL,
	"interface" text NOT NULL,
	"vlan" integer,
	"own" boolean DEFAULT false NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "arp_entry_device_id_ip_mac_unique" UNIQUE("device_id","ip","mac")
);
--> statement-breakpoint
CREATE TABLE "arp_read" (
	"device_id" integer PRIMARY KEY NOT NULL,
	"queued_at" timestamp with time zone,
	"attempted_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"entries" integer,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "mac_seen" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "mac_seen_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"device_id" integer NOT NULL,
	"port" text NOT NULL,
	"vlan" integer NOT NULL,
	"mac" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mac_seen_device_id_port_vlan_mac_unique" UNIQUE("device_id","port","vlan","mac")
);
--> statement-breakpoint
ALTER TABLE "arp_change" ADD CONSTRAINT "arp_change_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arp_entry" ADD CONSTRAINT "arp_entry_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arp_read" ADD CONSTRAINT "arp_read_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mac_seen" ADD CONSTRAINT "mac_seen_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "arp_change_ip_at_idx" ON "arp_change" USING btree ("ip","at");--> statement-breakpoint
CREATE INDEX "arp_change_at_idx" ON "arp_change" USING btree ("at");--> statement-breakpoint
CREATE INDEX "arp_entry_ip_idx" ON "arp_entry" USING btree ("ip");--> statement-breakpoint
CREATE INDEX "arp_entry_mac_idx" ON "arp_entry" USING btree ("mac");--> statement-breakpoint
CREATE INDEX "arp_entry_last_seen_at_idx" ON "arp_entry" USING btree ("last_seen_at");--> statement-breakpoint
CREATE INDEX "mac_seen_mac_idx" ON "mac_seen" USING btree ("mac");--> statement-breakpoint
CREATE INDEX "mac_seen_last_seen_at_idx" ON "mac_seen" USING btree ("last_seen_at");