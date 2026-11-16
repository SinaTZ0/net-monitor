import { base } from "#/orpc/implementer.server";
import { readCampus, readMapSnapshot, saveMapPositions } from "#/orpc/map/service";
import { requireRoleMiddleware, requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== Campus =====*/
export const mapCampusProcedure = base.map.campus
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context }) => readCampus({ db: context.db }));

/*===== Snapshot =====*/
export const mapSnapshotProcedure = base.map.snapshot
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await readMapSnapshot({ db: context.db, buildingId: input.buildingId });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
    return result.snapshot;
  });

/*===== Save Positions =====*/
export const mapSavePositionsProcedure = base.map.savePositions
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await saveMapPositions({ db: context.db, input });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: { errors: [], fields: {} } });
  });
