import {
  addDeviceRange,
  checkDeviceRange,
  addOtherDevice,
  addSwitch,
  confirmSwitchKind,
  listDeviceRows,
  listDevices,
  moveDevices,
  readDeviceDetail,
  readDeviceEditOptions,
  readDeviceFormOptions,
  removeDevices,
  setSetupStage,
  updateDevice,
} from "#/orpc/device/service";
import { base } from "#/orpc/implementer.server";
import { requireRoleMiddleware, requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";
import { m } from "#/paraglide/messages";

/*===== Detail =====*/
export const deviceDetailProcedure = base.device.detail
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await readDeviceDetail({ db: context.db, deviceId: input.deviceId });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return result.detail;
  });

/*===== All =====*/
export const deviceAllProcedure = base.device.all
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context }) => listDeviceRows({ db: context.db }));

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

export const deviceAddSwitchProcedure = base.device.addSwitch
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await addSwitch({ db: context.db, input });
    if (result.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: result.fields } });
    return result;
  });

export const deviceConfirmKindProcedure = base.device.confirmKind
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const found = await confirmSwitchKind({ db: context.db, deviceId: input.deviceId, kind: input.kind });
    if (!found) throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return {};
  });

export const deviceSetStageProcedure = base.device.setStage
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const found = await setSetupStage({ db: context.db, deviceId: input.deviceId, stage: input.stage });
    if (!found) throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return {};
  });

export const deviceAddOtherProcedure = base.device.addOther
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await addOtherDevice({ db: context.db, input });
    if (result.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: result.fields } });
    return { deviceId: result.deviceId, name: result.name };
  });

// Checked before the first address, so a mistake comes back as field errors and nothing is tried.
export const deviceAddRangeProcedure = base.device.addRange
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async function* ({ context, input, errors }) {
    const checked = await checkDeviceRange({ db: context.db, input });
    if (checked.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: checked.fields } });
    if (checked.kind === "off") {
      throw errors.NOT_CONFIGURED({ data: { errors: [m.device_range_error_off()], fields: {} } });
    }
    yield* addDeviceRange({ db: context.db, input, addresses: checked.addresses, account: checked.account });
  });

/*===== Group Actions =====*/
// Admins only: the selection on the devices page.
export const deviceRemoveProcedure = base.device.remove
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input }) => ({
    removed: await removeDevices({ db: context.db, deviceIds: input.deviceIds }),
  }));

export const deviceMoveProcedure = base.device.move
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await moveDevices({ db: context.db, input });
    if (result.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: result.fields } });
    return { moved: result.moved };
  });

/*===== Editing a Device =====*/
// Admins only: what a device is decides everyone's map, its upstream device and who alerts.
export const deviceEditOptionsProcedure = base.device.editOptions
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await readDeviceEditOptions({ db: context.db, deviceId: input.deviceId });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return result.options;
  });

export const deviceUpdateProcedure = base.device.update
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await updateDevice({
      db: context.db,
      input,
      actor: context.user.name || context.user.email,
    });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    if (result.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: result.fields } });
    return { changed: result.changed };
  });
