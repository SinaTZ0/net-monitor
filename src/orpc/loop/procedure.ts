import { base } from "#/orpc/implementer.server";
import { listLoops } from "#/orpc/loop/service";
import { requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Loops and MAC Flaps =====*/
// Every signed-in user may look: it only reads the syslog events. The page polls every 15 s while open, four calls a
// minute, well inside the API's limit.

export const loopListProcedure = base.loop.list
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context, input }) => listLoops({ db: context.db, days: input.days }));
