import { oc } from "@orpc/contract";
import { z } from "zod";

import { AREA_KINDS } from "#/lib/network-constants";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Buildings and Floors =====*/
// Admins make the campus's buildings and each building's floors (areas) in the app: the campus page adds, renames and
// deletes buildings, the building map's arrange mode its floors. A topology file can still load them (`pnpm
// db:seed:topology`), and matches what is here by name. Structure only; `validation.ts` checks the names.

const nameSchema = z.string().max(500);
/** A floor's level: higher floors get higher numbers, and the map draws them from the top. */
const levelSchema = z.int().min(-100).max(1000);

const buildingInputSchema = z.strictObject({ name: nameSchema });
const buildingRenameInputSchema = z.strictObject({ buildingId: z.int().positive(), name: nameSchema });
const buildingIdInputSchema = z.strictObject({ buildingId: z.int().positive() });

const areaFieldsSchema = { name: nameSchema, kind: z.enum(AREA_KINDS), sort: levelSchema };
const areaCreateInputSchema = z.strictObject({
  buildingId: z.int().positive(),
  ...areaFieldsSchema,
  /**
   * Where it goes on the map, worked out by the page from the floors as they are drawn (unsaved moves included). Null:
   * laid out automatically, below every saved box.
   */
  box: z
    .strictObject({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() })
    .nullable(),
});
const areaUpdateInputSchema = z.strictObject({ areaId: z.int().positive(), ...areaFieldsSchema });
const areaIdInputSchema = z.strictObject({ areaId: z.int().positive() });

export type BuildingInput = z.infer<typeof buildingInputSchema>;
export type BuildingRenameInput = z.infer<typeof buildingRenameInputSchema>;
export type AreaCreateInput = z.infer<typeof areaCreateInputSchema>;
export type AreaUpdateInput = z.infer<typeof areaUpdateInputSchema>;

/*===== Errors =====*/
const adminErrors = { ...commonErrors, ...authErrors, ...roleErrors };

const notFoundErrors = {
  NOT_FOUND: { message: "Building or floor not found.", data: errorDataSchema },
};

const inUseErrors = {
  /** The building still has devices: they would lose their history, so they are moved or removed first. */
  CONFLICT: { message: "The building still has devices.", data: errorDataSchema },
};

/*===== Procedures =====*/
// Admins only: buildings and floors are on everyone's map.

/** `INVALID_INPUT` carries the field messages: an empty or long name, or one another building has. */
export const buildingCreateContract = oc
  .errors(adminErrors)
  .input(buildingInputSchema)
  .output(z.object({ id: z.int() }));

export const buildingRenameContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(buildingRenameInputSchema)
  .output(z.void());

/** Deletes an empty building with its floors. `CONFLICT` while it has devices. */
export const buildingRemoveContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...inUseErrors })
  .input(buildingIdInputSchema)
  .output(z.void());

/** `INVALID_INPUT` carries the field messages: an empty or long name, or one another floor of the building has. */
export const buildingCreateAreaContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(areaCreateInputSchema)
  .output(z.object({ id: z.int() }));

export const buildingUpdateAreaContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(areaUpdateInputSchema)
  .output(z.void());

/** Deletes a floor. Its devices stay, off the map, in the devices panel: `unplaced` counts them. */
export const buildingRemoveAreaContract = oc
  .errors({ ...adminErrors, ...notFoundErrors })
  .input(areaIdInputSchema)
  .output(z.object({ unplaced: z.int() }));

export const buildingContract = {
  create: buildingCreateContract,
  rename: buildingRenameContract,
  remove: buildingRemoveContract,
  createArea: buildingCreateAreaContract,
  updateArea: buildingUpdateAreaContract,
  removeArea: buildingRemoveAreaContract,
};
