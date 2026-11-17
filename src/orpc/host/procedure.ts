import { archiveAccount } from "#/orpc/config/service";
import { enqueueArpReads } from "#/orpc/host/jobs.server";
import { findHost, startHostReads } from "#/orpc/host/service";
import { enqueueHubReads } from "#/orpc/hub/jobs.server";
import { base } from "#/orpc/implementer.server";
import { requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Find a Host =====*/
// Every signed-in user may look up and ask for a read now: both only read, and a read already waiting for a device
// isn't queued twice, so pressing again costs nothing.

export const hostFindProcedure = base.host.find
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context, input }) => findHost({ db: context.db, q: input.q }));

export const hostReadProcedure = base.host.read
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    if (!archiveAccount()) throw errors.NOT_CONFIGURED({ data: { errors: [], fields: {} } });
    const { switchIds, coreIds } = await startHostReads({ db: context.db, ...input });
    await Promise.all([enqueueHubReads(switchIds), enqueueArpReads(coreIds)]);
    return { queued: switchIds.length + coreIds.length };
  });
