import {
  createArea,
  createBuilding,
  removeArea,
  removeBuilding,
  renameBuilding,
  updateAreaDetails,
} from "#/orpc/building/service";
import { base } from "#/orpc/implementer.server";
import { requireRoleMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";
import { m } from "#/paraglide/messages";

const NO_DATA = { errors: [], fields: {} };

/*===== Buildings =====*/
// Admins only: buildings and floors are on everyone's map.
export const buildingCreateProcedure = base.building.create
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await createBuilding({ db: context.db, input });
    if (result.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: result.fields } });
    return { id: result.id };
  });

export const buildingRenameProcedure = base.building.rename
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await renameBuilding({ db: context.db, input });
    if (result.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: result.fields } });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: NO_DATA });
  });

export const buildingRemoveProcedure = base.building.remove
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await removeBuilding({ db: context.db, buildingId: input.buildingId });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: NO_DATA });
    if (result.kind === "in-use") {
      throw errors.CONFLICT({ data: { errors: [m.building_error_in_use({ count: result.devices })], fields: {} } });
    }
  });

/*===== Floors =====*/
export const buildingCreateAreaProcedure = base.building.createArea
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await createArea({ db: context.db, input });
    if (result.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: result.fields } });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: NO_DATA });
    return { id: result.id };
  });

export const buildingUpdateAreaProcedure = base.building.updateArea
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await updateAreaDetails({ db: context.db, input });
    if (result.kind === "invalid") throw errors.INVALID_INPUT({ data: { errors: [], fields: result.fields } });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: NO_DATA });
  });

export const buildingRemoveAreaProcedure = base.building.removeArea
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await removeArea({ db: context.db, areaId: input.areaId });
    if (result.kind === "not-found") throw errors.NOT_FOUND({ data: NO_DATA });
    return { unplaced: result.unplaced };
  });
