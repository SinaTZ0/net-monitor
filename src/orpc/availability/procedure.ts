import { readAvailability } from "#/orpc/availability/service";
import { base } from "#/orpc/implementer.server";
import { requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Availability =====*/
// Anyone signed in: it says no more than the map and the events do.
export const availabilityRangeProcedure = base.availability.range
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context, input }) => readAvailability({ db: context.db, from: input.from, to: input.to }));
