import { base } from "#/orpc/implementer.server";
import { listPlaces, readScope, watchPorts } from "#/orpc/jack/service";
import { requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Jack Finder =====*/
// Every signed-in user, viewers too: the tool only reads, and finding a jack is everyday work for the whole team.
// `watch` is polled every 2 s while a hunt runs; one person's hunt is 30 calls a minute, well inside the API's limit.

export const jackPlacesProcedure = base.jack.places
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context }) => listPlaces(context.db));

export const jackClockProcedure = base.jack.clock.use(requireUserMiddleware).handler(() => ({ now: new Date() }));

export const jackScopeProcedure = base.jack.scope
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await readScope({ db: context.db, ...input });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return result.scope;
  });

export const jackWatchProcedure = base.jack.watch
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context, input }) => watchPorts({ db: context.db, ...input }));
