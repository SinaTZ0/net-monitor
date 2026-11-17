ALTER TABLE "device" ALTER COLUMN "building_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "setup_stage" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "icon" text;--> statement-breakpoint
-- A switch the monitor found lacking part of its lines was "not fully set up": the add flow continues it at that stage.
UPDATE "device" SET "setup_stage" = 'setup' WHERE "setup_missing" IS NOT NULL AND "kind" IN ('switch', 'core');
