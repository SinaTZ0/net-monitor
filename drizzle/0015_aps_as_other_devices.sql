-- Access points are other devices now, only told apart by the Wi-Fi icon. Their links become what a link drawn to
-- an other device is: `uplink`, from the access point (`a`) to its switch.
UPDATE "device" SET "kind" = 'other', "icon" = 'wifi' WHERE "kind" = 'ap';--> statement-breakpoint
UPDATE "link" SET "kind" = 'uplink' WHERE "kind" = 'ap';
