import { base } from "#/orpc/implementer.server";
import { addDrawnLink, readCampus, readMapSnapshot, removeDrawnLink, saveMapPositions } from "#/orpc/map/service";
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

/*===== Drawn Links =====*/
// Admins only, like arranging: a link moves a device in the network tree, and so who is alerted about it.
export const mapAddLinkProcedure = base.map.addLink
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await addDrawnLink({ db: context.db, input });
    if (result.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: result.fields } });
    return { linkId: result.linkId };
  });

export const mapRemoveLinkProcedure = base.map.removeLink
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input }) => ({
    removed: await removeDrawnLink({ db: context.db, linkId: input.linkId }),
  }));
