import { base } from "#/orpc/implementer.server";
import { requireRoleMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";
import {
  createChannel,
  deleteChannel,
  readNotificationOverview,
  sendTestMessage,
  setRule,
  setThrottle,
  updateChannel,
} from "#/orpc/notification/service";

/*===== Notification Settings =====*/
// Admins only: the channels hold bot tokens, and the rules decide who hears about what.
const noData = { data: { errors: [], fields: {} } };

export const notificationOverviewProcedure = base.notification.overview
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(({ context }) => readNotificationOverview({ db: context.db }));

export const notificationCreateChannelProcedure = base.notification.createChannel
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(({ context, input }) => createChannel({ db: context.db, name: input.name, config: input.config }));

export const notificationUpdateChannelProcedure = base.notification.updateChannel
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await updateChannel({ db: context.db, ...input });
    if (result.kind === "not-found") throw errors.NOT_FOUND(noData);
  });

export const notificationDeleteChannelProcedure = base.notification.deleteChannel
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(({ context, input }) => deleteChannel({ db: context.db, id: input.id }));

export const notificationSetRuleProcedure = base.notification.setRule
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await setRule({ db: context.db, ...input });
    if (result.kind === "not-found") throw errors.NOT_FOUND(noData);
  });

export const notificationSetThrottleProcedure = base.notification.setThrottle
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(({ context, input }) => setThrottle({ db: context.db, ...input }));

export const notificationTestProcedure = base.notification.test
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await sendTestMessage({ db: context.db, channelId: input.channelId });
    if (result.kind === "not-found") throw errors.NOT_FOUND(noData);
    if (result.kind === "failed") throw errors.SEND_FAILED({ data: { errors: [result.reason], fields: {} } });
  });
