import { requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { base } from "#/orpc/implementer.server";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";
import { readTvView } from "#/orpc/tv/service";

/*===== View =====*/
export const tvViewProcedure = base.tv.view
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context }) => readTvView({ db: context.db }));
