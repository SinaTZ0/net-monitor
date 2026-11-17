import { base } from "#/orpc/implementer.server";
import { listPlaces, nameJack, readScope, watchPorts } from "#/orpc/jack/service";
import { requireRoleMiddleware, requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Jack Finder =====*/
// Every signed-in user, viewers too, may hunt: it only reads, and finding a jack is everyday work for the whole team.
// Naming a jack writes a shared name, so it is for admins.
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

/** Admins only, as every other shared name (devices, buildings, floors) is. */
export const jackNameProcedure = base.jack.name
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await nameJack({ db: context.db, ...input, userId: context.user.id });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return { deviceId: input.deviceId, port: input.port, label: result.label };
  });
