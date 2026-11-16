import { createDevice, listDevices, readDeviceDetail, readDeviceFormOptions } from "#/orpc/device/service";
import { base } from "#/orpc/implementer.server";
import { requireRoleMiddleware, requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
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

/*===== Adding a Device =====*/
// Admins only: a new device is on everyone's map, and the collector starts polling it.
export const deviceFormOptionsProcedure = base.device.formOptions
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(({ context }) => readDeviceFormOptions({ db: context.db }));

export const deviceCreateProcedure = base.device.create
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await createDevice({ db: context.db, input });
    if (result.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: result.fields } });
    return { id: result.id };
  });
