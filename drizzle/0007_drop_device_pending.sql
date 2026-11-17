-- Waiting devices are gone (PLAN.md 3.10): a switch is only added once the monitor signs in, so the ones still waiting go too.
DELETE FROM "device" WHERE "pending";--> statement-breakpoint
ALTER TABLE "device" DROP COLUMN "pending";
