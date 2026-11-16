import { listDevices, readDeviceDetail } from "#/orpc/device/service";
import { base } from "#/orpc/implementer.server";
import { requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Detail =====*/
export const deviceDetailProcedure = base.device.detail
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await readDeviceDetail({ db: context.db, deviceId: input.deviceId });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return result.detail;
  });

/*===== List =====*/
export const deviceListProcedure = base.device.list
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context }) => listDevices({ db: context.db }));
