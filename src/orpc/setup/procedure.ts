import { archiveAccount } from "#/orpc/config/service";
import { base } from "#/orpc/implementer.server";
import { requireRoleMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";
import {
  activateWithMonitorAccount,
  applySetup,
  checkSwitches,
  failureText,
  prepareSetup,
  readSetupDevice,
  readSetupSettings,
  saveOnSwitch,
} from "#/orpc/setup/service";
import type { SetupFailure } from "#/orpc/setup/service";
import { m } from "#/paraglide/messages";

/*===== Device Setup =====*/
// Admins only: these sign in to a switch with the monitor's own account and change its config.
const noData = { data: { errors: [], fields: {} } };
const failureData = (failure: SetupFailure, reason: (text: string) => string) => ({
  data: { errors: [failure.kind === "failed" ? reason(failure.reason) : failureText(failure)], fields: {} },
});

export const setupSettingsProcedure = base.setup.settings
  .use(requireRoleMiddleware("admin"))
  .handler(() => readSetupSettings());

export const setupDeviceProcedure = base.setup.device
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const found = await readSetupDevice({ db: context.db, deviceId: input.deviceId });
    if (!found) throw errors.NOT_FOUND(noData);
    return found;
  });

export const setupPrepareProcedure = base.setup.prepare
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await prepareSetup({ db: context.db, deviceId: input.deviceId, clock: input.clock });
    if (!("kind" in result)) return result;
    switch (result.kind) {
      case "not-found":
        throw errors.NOT_FOUND(noData);
      case "off":
      case "no-account":
        throw errors.NOT_CONFIGURED(failureData(result, String));
      case "failed":
        throw errors.SWITCH_FAILED(failureData(result, (reason) => m.setup_detail_read_failed({ reason })));
    }
  });

export const setupRunProcedure = base.setup.run
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async function* ({ context, input }) {
    yield* applySetup({
      db: context.db,
      deviceId: input.deviceId,
      clock: input.clock,
      planHash: input.planHash,
    });
  });

export const setupSaveProcedure = base.setup.save
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await saveOnSwitch({ db: context.db, deviceId: input.deviceId });
    if (!("kind" in result)) return result;
    switch (result.kind) {
      case "not-found":
        throw errors.NOT_FOUND(noData);
      case "off":
      case "no-account":
        throw errors.NOT_CONFIGURED(failureData(result, String));
      case "failed":
        throw errors.SWITCH_FAILED(failureData(result, (reason) => m.setup_detail_save_failed({ reason })));
    }
  });

export const setupActivateProcedure = base.setup.activate
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await activateWithMonitorAccount({ db: context.db, deviceId: input.deviceId });
    switch (result.kind) {
      case "ready":
        return { missing: result.missing };
      case "not-found":
        throw errors.NOT_FOUND(noData);
      case "off":
        throw errors.NOT_CONFIGURED({ data: { errors: [m.setup_detail_no_account()], fields: {} } });
      case "failed":
        throw errors.SWITCH_FAILED({
          data: { errors: [m.setup_detail_monitor_sign_in_failed({ reason: result.reason })], fields: {} },
        });
    }
  });

export const setupCheckManyProcedure = base.setup.checkMany
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async function* ({ context, input, errors }) {
    if (!archiveAccount()) {
      throw errors.NOT_CONFIGURED({ data: { errors: [m.setup_detail_no_account()], fields: {} } });
    }
    yield* checkSwitches({ db: context.db, deviceIds: input.deviceIds });
  });
