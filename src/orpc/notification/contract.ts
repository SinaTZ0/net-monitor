import { oc } from "@orpc/contract";
import { z } from "zod";

import { EVENT_TYPES, NOTIFICATION_CHANNEL_KINDS, NOTIFICATION_STATUSES } from "#/lib/network-constants";
import { channelConfigSchema } from "#/orpc/notification/channel-config";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Notifications =====*/
// `/settings/notifications` (PLAN.md 3.6), admins only: the channels messages go to, which event types each one gets,
// and the latest deliveries.

const channelSchema = z.object({
  id: z.int(),
  kind: z.enum(NOTIFICATION_CHANNEL_KINDS),
  name: z.string(),
  enabled: z.boolean(),
  /** Enough of the settings to recognise the channel (`channelHint`); never the token. */
  hint: z.string(),
  /** Its settings can't be read: `NOTIFY_SECRET_KEY` changed since they were saved. */
  unreadable: z.boolean(),
});

export type NotificationChannel = z.infer<typeof channelSchema>;

const ruleRowSchema = z.object({
  eventType: z.enum(EVENT_TYPES),
  throttleSeconds: z.int(),
  /** The channels that get this type. */
  channelIds: z.array(z.int()),
});

const deliverySchema = z.object({
  id: z.int(),
  createdAt: z.date(),
  sentAt: z.date().nullable(),
  status: z.enum(NOTIFICATION_STATUSES),
  attempts: z.int(),
  error: z.string().nullable(),
  channelId: z.int(),
  eventType: z.enum(EVENT_TYPES),
  deviceName: z.string().nullable(),
});

export type NotificationDelivery = z.infer<typeof deliverySchema>;

const overviewSchema = z.object({
  channels: z.array(channelSchema),
  rules: z.array(ruleRowSchema),
  deliveries: z.array(deliverySchema),
});

export type NotificationOverview = z.infer<typeof overviewSchema>;

/*===== Errors =====*/
const notFoundErrors = { NOT_FOUND: { message: "Channel not found.", data: errorDataSchema } };
/** The test message didn't go through; `data.errors[0]` says why (from the channel's API, never its token). */
const sendErrors = { SEND_FAILED: { message: "The message could not be sent.", data: errorDataSchema } };

const adminErrors = { ...commonErrors, ...authErrors, ...roleErrors };

/*===== Procedures =====*/
const nameSchema = z.string().trim().min(1).max(60);
const idSchema = z.int().positive();
/** The throttles the settings offer: none, a minute, five, fifteen, an hour. */
export const THROTTLE_CHOICES = [0, 60, 300, 900, 3600] as const;

export const notificationOverviewContract = oc.errors(adminErrors).output(overviewSchema);

export const notificationCreateChannelContract = oc
  .errors(adminErrors)
  .input(z.strictObject({ name: nameSchema, config: channelConfigSchema }))
  .output(z.object({ id: z.int() }));

export const notificationUpdateChannelContract = oc.errors({ ...adminErrors, ...notFoundErrors }).input(
  z.strictObject({
    id: idSchema,
    name: nameSchema.optional(),
    enabled: z.boolean().optional(),
    /** New settings replace the saved ones whole: the token is never sent back to fill a form with. */
    config: channelConfigSchema.optional(),
  }),
);

export const notificationDeleteChannelContract = oc.errors(adminErrors).input(z.strictObject({ id: idSchema }));

export const notificationSetRuleContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(z.strictObject({ eventType: z.enum(EVENT_TYPES), channelId: idSchema, enabled: z.boolean() }));

export const notificationSetThrottleContract = oc.errors(adminErrors).input(
  z.strictObject({
    eventType: z.enum(EVENT_TYPES),
    seconds: z.union(THROTTLE_CHOICES.map((value) => z.literal(value))),
  }),
);

export const notificationTestContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...sendErrors })
  .input(z.strictObject({ channelId: idSchema }));

export const notificationContract = {
  overview: notificationOverviewContract,
  createChannel: notificationCreateChannelContract,
  updateChannel: notificationUpdateChannelContract,
  deleteChannel: notificationDeleteChannelContract,
  setRule: notificationSetRuleContract,
  setThrottle: notificationSetThrottleContract,
  test: notificationTestContract,
};
