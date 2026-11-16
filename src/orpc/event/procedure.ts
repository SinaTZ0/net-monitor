import { exportEvents, listEvents } from "#/orpc/event/service";
import { base } from "#/orpc/implementer.server";
import { requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Audit Log =====*/
// Every signed-in user reads the log, viewers too: it names switch accounts and addresses, not app users.

export const eventListProcedure = base.event.list
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context, input }) => listEvents({ db: context.db, filters: input }));

export const eventExportProcedure = base.event.export
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context, input }) => exportEvents({ db: context.db, filters: input }));
