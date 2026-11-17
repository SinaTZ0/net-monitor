import type { Database } from "#/db/client.server";
import { isUniqueViolation } from "#/db/unique-violation";
import { issuesToErrorData } from "#/lib/schema-issues";
import type { AreaCreateInput, AreaUpdateInput, BuildingInput, BuildingRenameInput } from "#/orpc/building/contract";
import {
  areaNameTaken,
  buildingExists,
  buildingNameTaken,
  countBuildingDevices,
  deleteArea,
  deleteBuilding,
  findArea,
  insertArea,
  insertBuilding,
  nextBuildingSort,
  unplaceAreaDevices,
  updateArea,
  updateBuildingName,
} from "#/orpc/building/repository";
import { placeNameSchema } from "#/orpc/building/validation";
import { m } from "#/paraglide/messages";

type Invalid = { kind: "invalid"; fields: Record<string, string> };

/** The name by `placeNameSchema`, or the field messages. */
function parseName(input: { name: string }): { kind: "success"; name: string } | Invalid {
  const parsed = placeNameSchema.safeParse(input);
  if (!parsed.success) return { kind: "invalid", fields: issuesToErrorData(parsed.error.issues).fields };
  return { kind: "success", name: parsed.data.name };
}

/*===== Buildings =====*/
/** Adds a building, last in the campus order. Its map starts empty: floors are added in its arrange mode. */
export async function createBuilding({
  db,
  input,
}: {
  db: Database;
  input: BuildingInput;
}): Promise<{ kind: "success"; id: number } | Invalid> {
  const parsed = parseName(input);
  if (parsed.kind === "invalid") return parsed;
  const invalid: Invalid = { kind: "invalid", fields: { name: m.building_error_name_taken() } };
  if (await buildingNameTaken({ db, name: parsed.name })) return invalid;

  try {
    const row = await insertBuilding({ db, values: { name: parsed.name, sort: await nextBuildingSort({ db }) } });
    return { kind: "success", id: row.id };
  } catch (error) {
    // Taken between the check and the insert.
    if (isUniqueViolation(error)) return invalid;
    throw error;
  }
}

export async function renameBuilding({
  db,
  input,
}: {
  db: Database;
  input: BuildingRenameInput;
}): Promise<{ kind: "success" } | { kind: "not-found" } | Invalid> {
  const parsed = parseName(input);
  if (parsed.kind === "invalid") return parsed;
  const invalid: Invalid = { kind: "invalid", fields: { name: m.building_error_name_taken() } };
  if (await buildingNameTaken({ db, name: parsed.name, exceptId: input.buildingId })) return invalid;

  try {
    const found = await updateBuildingName({ db, buildingId: input.buildingId, name: parsed.name });
    return found ? { kind: "success" } : { kind: "not-found" };
  } catch (error) {
    if (isUniqueViolation(error)) return invalid;
    throw error;
  }
}

/**
 * Deletes a building and its floors, only once it has no devices: deleting them with it would take their history too
 * (the foreign key refuses it anyway). `in-use` says how many are left to move or remove.
 */
export async function removeBuilding({
  db,
  buildingId,
}: {
  db: Database;
  buildingId: number;
}): Promise<{ kind: "success" } | { kind: "not-found" } | { kind: "in-use"; devices: number }> {
  if (!(await buildingExists({ db, buildingId }))) return { kind: "not-found" };
  const devices = await countBuildingDevices({ db, buildingId });
  if (devices > 0) return { kind: "in-use", devices };
  await deleteBuilding({ db, buildingId });
  return { kind: "success" };
}

/*===== Floors =====*/
/** Adds a floor or the outside area to a building, where the page put it (`box`). */
export async function createArea({
  db,
  input,
}: {
  db: Database;
  input: AreaCreateInput;
}): Promise<{ kind: "success"; id: number } | { kind: "not-found" } | Invalid> {
  const parsed = parseName(input);
  if (parsed.kind === "invalid") return parsed;
  if (!(await buildingExists({ db, buildingId: input.buildingId }))) return { kind: "not-found" };
  const invalid: Invalid = { kind: "invalid", fields: { name: m.floor_error_name_taken() } };
  if (await areaNameTaken({ db, buildingId: input.buildingId, name: parsed.name })) return invalid;

  const { box } = input;
  try {
    const row = await insertArea({
      db,
      values: {
        buildingId: input.buildingId,
        name: parsed.name,
        kind: input.kind,
        sort: input.sort,
        positionX: box?.x,
        positionY: box?.y,
        width: box?.width,
        height: box?.height,
      },
    });
    return { kind: "success", id: row.id };
  } catch (error) {
    if (isUniqueViolation(error)) return invalid;
    throw error;
  }
}

/** Renames a floor, or changes its kind or level. Its box stays where the admin put it. */
export async function updateAreaDetails({
  db,
  input,
}: {
  db: Database;
  input: AreaUpdateInput;
}): Promise<{ kind: "success" } | { kind: "not-found" } | Invalid> {
  const parsed = parseName(input);
  if (parsed.kind === "invalid") return parsed;
  const found = await findArea({ db, areaId: input.areaId });
  if (!found) return { kind: "not-found" };
  const invalid: Invalid = { kind: "invalid", fields: { name: m.floor_error_name_taken() } };
  if (await areaNameTaken({ db, buildingId: found.buildingId, name: parsed.name, exceptId: input.areaId })) {
    return invalid;
  }

  try {
    await updateArea({ db, areaId: input.areaId, values: { name: parsed.name, kind: input.kind, sort: input.sort } });
    return { kind: "success" };
  } catch (error) {
    if (isUniqueViolation(error)) return invalid;
    throw error;
  }
}

/** Deletes a floor. Its devices stay in the building, off the map, in the devices panel. */
export async function removeArea({
  db,
  areaId,
}: {
  db: Database;
  areaId: number;
}): Promise<{ kind: "success"; unplaced: number } | { kind: "not-found" }> {
  if (!(await findArea({ db, areaId }))) return { kind: "not-found" };
  const unplaced = await db.transaction(async (tx) => {
    const count = await unplaceAreaDevices({ db: tx, areaId });
    await deleteArea({ db: tx, areaId });
    return count;
  });
  return { kind: "success", unplaced };
}
