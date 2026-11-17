CREATE TABLE "ip_conflict_note" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ip_conflict_note_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"ip" "inet" NOT NULL,
	"note" text NOT NULL,
	"noted_by" text,
	"noted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ip_conflict_note_ip_unique" UNIQUE("ip")
);
--> statement-breakpoint
ALTER TABLE "ip_conflict_note" ADD CONSTRAINT "ip_conflict_note_noted_by_user_id_fk" FOREIGN KEY ("noted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;