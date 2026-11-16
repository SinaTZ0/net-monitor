import { base } from "#/orpc/implementer.server";
import { requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";
import { readLinkSeries, readPortSeries } from "#/orpc/traffic/service";

/*===== Link =====*/
export const trafficLinkProcedure = base.traffic.link
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await readLinkSeries({ db: context.db, linkId: input.linkId, range: input.range });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return result.series;
  });

/*===== Port =====*/
export const trafficPortProcedure = base.traffic.port
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await readPortSeries({ db: context.db, interfaceId: input.interfaceId, range: input.range });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return result.series;
  });
