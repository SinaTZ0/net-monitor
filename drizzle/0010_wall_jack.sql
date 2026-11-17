CREATE TABLE "wall_jack" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "wall_jack_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"device_id" integer NOT NULL,
	"port" text NOT NULL,
	"label" text NOT NULL,
	"named_by" text,
	"named_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wall_jack_device_id_port_unique" UNIQUE("device_id","port")
);
--> statement-breakpoint
ALTER TABLE "wall_jack" ADD CONSTRAINT "wall_jack_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wall_jack" ADD CONSTRAINT "wall_jack_named_by_user_id_fk" FOREIGN KEY ("named_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;