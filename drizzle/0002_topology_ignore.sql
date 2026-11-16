CREATE TABLE "topology_ignore" (
	"key" text PRIMARY KEY NOT NULL,
	"summary" text NOT NULL,
	"ignored_by" text,
	"ignored_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "topology_ignore" ADD CONSTRAINT "topology_ignore_ignored_by_user_id_fk" FOREIGN KEY ("ignored_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;