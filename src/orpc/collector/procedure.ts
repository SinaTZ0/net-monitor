import { readCollectorStatus } from "#/orpc/collector/service";
import { base } from "#/orpc/implementer.server";
import { requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Status =====*/
export const collectorStatusProcedure = base.collector.status
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context }) => readCollectorStatus({ db: context.db }));
