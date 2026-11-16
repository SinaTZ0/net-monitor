CREATE TABLE "area" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "area_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"building_id" integer NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'floor' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"position_x" double precision,
	"position_y" double precision,
	"width" double precision,
	"height" double precision,
	CONSTRAINT "area_building_id_name_unique" UNIQUE("building_id","name")
);
--> statement-breakpoint
CREATE TABLE "building" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "building_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"map_x" double precision,
	"map_y" double precision,
	CONSTRAINT "building_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "cdp_neighbor" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cdp_neighbor_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"device_id" integer NOT NULL,
	"local_port" text NOT NULL,
	"remote_device_id" text NOT NULL,
	"remote_ip" "inet",
	"remote_port" text,
	"remote_platform" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cdp_neighbor_device_port_remote_unique" UNIQUE("device_id","local_port","remote_device_id")
);
--> statement-breakpoint
CREATE TABLE "collector_heartbeat" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" text DEFAULT '' NOT NULL,
	"stats" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "collector_heartbeat_single_row" CHECK ("collector_heartbeat"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "config_version" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "config_version_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"device_id" integer NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sha256" text NOT NULL,
	"content" text NOT NULL,
	"trigger" text NOT NULL,
	"event_id" bigint
);
--> statement-breakpoint
CREATE TABLE "device" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "device_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"mgmt_ip" "inet" NOT NULL,
	"building_id" integer NOT NULL,
	"area_id" integer,
	"side" text,
	"parent_device_id" integer,
	"model" text,
	"os_version" text,
	"serial" text,
	"snmp_enabled" boolean DEFAULT false NOT NULL,
	"ssh_enabled" boolean DEFAULT false NOT NULL,
	"position_x" double precision,
	"position_y" double precision,
	"source" text DEFAULT 'manual' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_mgmt_ip_unique" UNIQUE("mgmt_ip")
);
--> statement-breakpoint
CREATE TABLE "device_status" (
	"device_id" integer PRIMARY KEY NOT NULL,
	"state" text DEFAULT 'unknown' NOT NULL,
	"since" timestamp with time zone DEFAULT now() NOT NULL,
	"last_ping_at" timestamp with time zone,
	"rtt_ms" real,
	"consecutive_fail" integer DEFAULT 0 NOT NULL,
	"last_snmp_at" timestamp with time zone,
	"sys_uptime_seconds" bigint
);
--> statement-breakpoint
CREATE TABLE "event" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "event_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"device_id" integer,
	"type" text NOT NULL,
	"actor_user" text,
	"actor_ip" "inet",
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"syslog_message_id" bigint,
	"is_system" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "link" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "link_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"a_device_id" integer NOT NULL,
	"a_port" text NOT NULL,
	"b_device_id" integer,
	"b_label" text,
	"b_port" text,
	"kind" text NOT NULL,
	"measure_side" text DEFAULT 'a' NOT NULL,
	"speed_override_mbps" integer,
	"members" jsonb,
	CONSTRAINT "link_a_end_unique" UNIQUE("a_device_id","a_port"),
	CONSTRAINT "link_b_named" CHECK ("link"."b_device_id" is not null or "link"."b_label" is not null)
);
--> statement-breakpoint
CREATE TABLE "interface" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "interface_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"device_id" integer NOT NULL,
	"if_index" integer NOT NULL,
	"if_name" text NOT NULL,
	"if_alias" text DEFAULT '' NOT NULL,
	"speed_mbps" integer,
	"oper_status" text,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "interface_device_id_if_index_unique" UNIQUE("device_id","if_index")
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notification_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"event_id" bigint NOT NULL,
	"channel_id" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_channel" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notification_channel_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"config_encrypted" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_rule" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "notification_rule_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"event_type" text NOT NULL,
	"channel_id" integer NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"throttle_seconds" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "notification_rule_event_type_channel_id_unique" UNIQUE("event_type","channel_id")
);
--> statement-breakpoint
CREATE TABLE "syslog_message" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "syslog_message_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"device_id" integer,
	"source_ip" "inet" NOT NULL,
	"severity" smallint,
	"facility" text,
	"mnemonic" text,
	"seq" integer,
	"device_time_text" text,
	"message" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "traffic_5m" (
	"interface_id" integer NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"in_avg" bigint NOT NULL,
	"in_max" bigint NOT NULL,
	"out_avg" bigint NOT NULL,
	"out_max" bigint NOT NULL,
	CONSTRAINT "traffic_5m_interface_id_bucket_pk" PRIMARY KEY("interface_id","bucket")
);
--> statement-breakpoint
CREATE TABLE "traffic_sample" (
	"interface_id" integer NOT NULL,
	"ts" timestamp with time zone NOT NULL,
	"in_bps" bigint NOT NULL,
	"out_bps" bigint NOT NULL,
	"in_err" integer,
	"out_err" integer,
	CONSTRAINT "traffic_sample_interface_id_ts_pk" PRIMARY KEY("interface_id","ts")
);
--> statement-breakpoint
ALTER TABLE "area" ADD CONSTRAINT "area_building_id_building_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."building"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cdp_neighbor" ADD CONSTRAINT "cdp_neighbor_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config_version" ADD CONSTRAINT "config_version_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "config_version" ADD CONSTRAINT "config_version_event_id_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."event"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_building_id_building_id_fk" FOREIGN KEY ("building_id") REFERENCES "public"."building"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_area_id_area_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."area"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_parent_device_id_device_id_fk" FOREIGN KEY ("parent_device_id") REFERENCES "public"."device"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_status" ADD CONSTRAINT "device_status_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_syslog_message_id_syslog_message_id_fk" FOREIGN KEY ("syslog_message_id") REFERENCES "public"."syslog_message"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link" ADD CONSTRAINT "link_a_device_id_device_id_fk" FOREIGN KEY ("a_device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link" ADD CONSTRAINT "link_b_device_id_device_id_fk" FOREIGN KEY ("b_device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interface" ADD CONSTRAINT "interface_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_event_id_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_channel_id_notification_channel_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."notification_channel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_rule" ADD CONSTRAINT "notification_rule_channel_id_notification_channel_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."notification_channel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "syslog_message" ADD CONSTRAINT "syslog_message_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "traffic_5m" ADD CONSTRAINT "traffic_5m_interface_id_interface_id_fk" FOREIGN KEY ("interface_id") REFERENCES "public"."interface"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "traffic_sample" ADD CONSTRAINT "traffic_sample_interface_id_interface_id_fk" FOREIGN KEY ("interface_id") REFERENCES "public"."interface"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "config_version_device_id_fetched_at_idx" ON "config_version" USING btree ("device_id","fetched_at");--> statement-breakpoint
CREATE INDEX "config_version_event_id_idx" ON "config_version" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "device_building_id_idx" ON "device" USING btree ("building_id");--> statement-breakpoint
CREATE INDEX "device_area_id_idx" ON "device" USING btree ("area_id");--> statement-breakpoint
CREATE INDEX "device_parent_device_id_idx" ON "device" USING btree ("parent_device_id");--> statement-breakpoint
CREATE INDEX "event_at_idx" ON "event" USING btree ("at");--> statement-breakpoint
CREATE INDEX "event_device_id_at_idx" ON "event" USING btree ("device_id","at");--> statement-breakpoint
CREATE INDEX "event_type_at_idx" ON "event" USING btree ("type","at");--> statement-breakpoint
CREATE INDEX "event_syslog_message_id_idx" ON "event" USING btree ("syslog_message_id");--> statement-breakpoint
CREATE INDEX "link_b_device_id_idx" ON "link" USING btree ("b_device_id");--> statement-breakpoint
CREATE INDEX "interface_device_id_if_name_idx" ON "interface" USING btree ("device_id","if_name");--> statement-breakpoint
CREATE INDEX "notification_event_id_idx" ON "notification" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "notification_channel_id_created_at_idx" ON "notification" USING btree ("channel_id","created_at");--> statement-breakpoint
CREATE INDEX "syslog_message_received_at_idx" ON "syslog_message" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "syslog_message_device_id_received_at_idx" ON "syslog_message" USING btree ("device_id","received_at");--> statement-breakpoint
CREATE INDEX "traffic_5m_bucket_idx" ON "traffic_5m" USING btree ("bucket");--> statement-breakpoint
CREATE INDEX "traffic_sample_ts_idx" ON "traffic_sample" USING btree ("ts");