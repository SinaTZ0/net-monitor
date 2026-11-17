import { and, count, eq, max, ne } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { area, building, device } from "#/db/schema";

/*===== Buildings =====*/
export async function buildingExists({ db, buildingId }: { db: Database; buildingId: number }): Promise<boolean> {
  const [row] = await db.select({ id: building.id }).from(building).where(eq(building.id, buildingId));
  return row !== undefined;
}

/** Whether another building than `exceptId` has the name. */
export async function buildingNameTaken({
  db,
  name,
  exceptId,
}: {
  db: Database;
  name: string;
  exceptId?: number;
}): Promise<boolean> {
  const [row] = await db
    .select({ id: building.id })
    .from(building)
    .where(and(eq(building.name, name), exceptId === undefined ? undefined : ne(building.id, exceptId)));
  return row !== undefined;
}

/** The next building's place in the campus order: after every other. */
export async function nextBuildingSort({ db }: { db: Database }): Promise<number> {
  const [row] = await db.select({ sort: max(building.sort) }).from(building);
  return row?.sort === null || row?.sort === undefined ? 0 : row.sort + 1;
}

export async function insertBuilding({ db, values }: { db: Database; values: typeof building.$inferInsert }) {
  const [row] = await db.insert(building).values(values).returning({ id: building.id });
  return row;
}

/** @returns Whether the building existed. */
export async function updateBuildingName({
  db,
  buildingId,
  name,
}: {
  db: Database;
  buildingId: number;
  name: string;
}): Promise<boolean> {
  const rows = await db
    .update(building)
    .set({ name })
    .where(eq(building.id, buildingId))
    .returning({ id: building.id });
  return rows.length > 0;
}

export async function countBuildingDevices({ db, buildingId }: { db: Database; buildingId: number }): Promise<number> {
  const [row] = await db.select({ count: count() }).from(device).where(eq(device.buildingId, buildingId));
  return row?.count ?? 0;
}

/** Deletes a building and, by the foreign key's cascade, its floors. */
export async function deleteBuilding({ db, buildingId }: { db: Database; buildingId: number }): Promise<void> {
  await db.delete(building).where(eq(building.id, buildingId));
}

/*===== Floors =====*/
export async function findArea({ db, areaId }: { db: Database; areaId: number }) {
  const [row] = await db.select({ id: area.id, buildingId: area.buildingId }).from(area).where(eq(area.id, areaId));
  return row;
}

/** Whether another floor than `exceptId` in the building has the name. */
export async function areaNameTaken({
  db,
  buildingId,
  name,
  exceptId,
}: {
  db: Database;
  buildingId: number;
  name: string;
  exceptId?: number;
}): Promise<boolean> {
  const [row] = await db
    .select({ id: area.id })
    .from(area)
    .where(
      and(
        eq(area.buildingId, buildingId),
        eq(area.name, name),
        exceptId === undefined ? undefined : ne(area.id, exceptId),
      ),
    );
  return row !== undefined;
}

export async function insertArea({ db, values }: { db: Database; values: typeof area.$inferInsert }) {
  const [row] = await db.insert(area).values(values).returning({ id: area.id });
  return row;
}

export async function updateArea({
  db,
  areaId,
  values,
}: {
  db: Database;
  areaId: number;
  values: Pick<typeof area.$inferInsert, "name" | "kind" | "sort">;
}): Promise<void> {
  await db.update(area).set(values).where(eq(area.id, areaId));
}

/**
 * Takes a floor's devices off the map: no floor, column or position, so they wait in the map's devices panel. Without
 * it the foreign key would only clear their floor, and they would stay on the canvas at positions meant for the floor.
 *
 * @returns How many devices were on the floor.
 */
export async function unplaceAreaDevices({ db, areaId }: { db: Database; areaId: number }): Promise<number> {
  const rows = await db
    .update(device)
    .set({ areaId: null, side: null, positionX: null, positionY: null })
    .where(eq(device.areaId, areaId))
    .returning({ id: device.id });
  return rows.length;
}

export async function deleteArea({ db, areaId }: { db: Database; areaId: number }): Promise<void> {
  await db.delete(area).where(eq(area.id, areaId));
}
