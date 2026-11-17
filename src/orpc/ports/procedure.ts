import { base } from "#/orpc/implementer.server";
import { requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";
import { listErrorPorts, listUnusedPorts } from "#/orpc/ports/service";

/*===== Port Tools =====*/
// Both lists only read what the poller collected, so every signed-in user may look.

export const portsUnusedProcedure = base.ports.unused
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context }) => listUnusedPorts({ db: context.db }));

export const portsErrorsProcedure = base.ports.errors
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context, input }) => listErrorPorts({ db: context.db, window: input.window }));
