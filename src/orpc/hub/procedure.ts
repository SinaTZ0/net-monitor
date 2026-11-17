import { archiveAccount } from "#/orpc/config/service";
import { enqueueHubReads } from "#/orpc/hub/jobs.server";
import { listHubs, noteHubPort, startReads } from "#/orpc/hub/service";
import { base } from "#/orpc/implementer.server";
import { requireRoleMiddleware, requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Hub Finder =====*/
// Every signed-in user may look and ask for a read now: both only read, and a read already waiting for a switch isn't
// queued twice, so pressing again costs nothing. Marking a port as expected is shared with everyone, so it is for
// admins.

export const hubListProcedure = base.hub.list
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context }) => listHubs({ db: context.db }));

export const hubReadProcedure = base.hub.read
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    if (!archiveAccount()) throw errors.NOT_CONFIGURED({ data: { errors: [], fields: {} } });
    const deviceIds = await startReads({ db: context.db, buildingId: input.buildingId });
    await enqueueHubReads(deviceIds);
    return { queued: deviceIds.length };
  });

export const hubNoteProcedure = base.hub.note
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await noteHubPort({ db: context.db, ...input, userId: context.user.id });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return { note: result.note };
  });
