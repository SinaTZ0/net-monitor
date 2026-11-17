import { enqueueAllConfigFetches, enqueueConfigFetches } from "#/orpc/config/jobs.server";
import {
  archiveConfigured,
  fetchAndStoreConfig,
  listArchiveDevices,
  readConfigDiff,
  readConfigOverview,
  readConfigText,
  trustHostKey,
} from "#/orpc/config/service";
import { base } from "#/orpc/implementer.server";
import { requireRoleMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Config Archive =====*/
// Admins only: the configs hold the switches' passwords, and a fetch signs in to a switch.
const noData = { data: { errors: [], fields: {} } };

export const configDevicesProcedure = base.config.devices
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(({ context }) => listArchiveDevices({ db: context.db }));

export const configOverviewProcedure = base.config.overview
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const overview = await readConfigOverview({ db: context.db, deviceId: input.deviceId, eventId: input.eventId });
    if (!overview) throw errors.NOT_FOUND(noData);
    return overview;
  });

export const configDiffProcedure = base.config.diff
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const diff = await readConfigDiff({
      db: context.db,
      deviceId: input.deviceId,
      toId: input.to,
      fromId: input.from,
      reveal: input.reveal,
      full: input.full,
    });
    if (!diff) throw errors.NOT_FOUND(noData);
    return diff;
  });

export const configTextProcedure = base.config.text
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const text = await readConfigText({ db: context.db, versionId: input.versionId, reveal: input.reveal });
    if (!text) throw errors.NOT_FOUND(noData);
    return text;
  });

export const configFetchNowProcedure = base.config.fetchNow
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const outcome = await fetchAndStoreConfig({ db: context.db, deviceId: input.deviceId, trigger: "manual" });
    switch (outcome.kind) {
      case "not-found":
        throw errors.NOT_FOUND(noData);
      case "off":
        throw errors.NOT_CONFIGURED(noData);
      case "failed":
        throw errors.FETCH_FAILED({ data: { errors: [outcome.reason], fields: {} } });
      default:
        return { outcome: outcome.kind, versionId: outcome.versionId };
    }
  });

/** Pins the SSH host key the switch offered in place of the pinned one (`NOT_FOUND` when it offered none). */
export const configTrustHostKeyProcedure = base.config.trustHostKey
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    if (!(await trustHostKey({ db: context.db, deviceId: input.deviceId }))) throw errors.NOT_FOUND(noData);
  });

/** Queues every switch's fetch; they run one after another in the background and fill `/configs` as they finish. */
export const configFetchAllProcedure = base.config.fetchAll
  .use(requireRoleMiddleware("admin"))
  .handler(async ({ errors }) => {
    if (!archiveConfigured()) throw errors.NOT_CONFIGURED(noData);
    return { queued: await enqueueAllConfigFetches({ trigger: "manual" }) };
  });

export const configFetchSomeProcedure = base.config.fetchSome
  .use(requireRoleMiddleware("admin"))
  .handler(async ({ input, errors }) => {
    if (!archiveConfigured()) throw errors.NOT_CONFIGURED(noData);
    return { queued: await enqueueConfigFetches({ deviceIds: input.deviceIds }) };
  });
