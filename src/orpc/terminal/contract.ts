import { asyncIteratorObject, oc } from "@orpc/contract";
import { z } from "zod";

import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors, roleErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Terminal =====*/
// An SSH terminal on a switch, in the browser (the map's and the devices page's device menu). The server signs in with
// the monitor's own account and relays the bytes: the switch's output streams down `open`, and what the person types
// goes up through `input`, a call per burst of keys. The SSH session lives as long as the `open` stream: closing the
// terminal (or the tab) ends it.

const idSchema = z.int().positive();
/** Handed out by `open`'s first event; only its opener may type into it. */
const sessionIdSchema = z.uuid();
/** The terminal's size in characters, as xterm.js measures it. */
const sizeSchema = { cols: z.int().min(20).max(500), rows: z.int().min(5).max(200) };

const terminalEventSchema = z.discriminatedUnion("kind", [
  /** Signed in: `input` and `resize` take this ID from now on. */
  z.object({ kind: z.literal("ready"), sessionId: sessionIdSchema }),
  /** What the switch printed, decoded as UTF-8, escape sequences and all. */
  z.object({ kind: z.literal("output"), data: z.string() }),
]);
export type TerminalEvent = z.infer<typeof terminalEventSchema>;

const notFoundErrors = { NOT_FOUND: { message: "Device not found.", data: errorDataSchema } };
const terminalErrors = {
  /** The monitor's own switch account (`SWITCH_SSH_USER`) isn't set. */
  NOT_CONFIGURED: { message: "The monitor has no switch account.", data: errorDataSchema },
  /** The switch couldn't be signed in to; `data.errors[0]` says why (never the password). */
  SWITCH_FAILED: { message: "The switch could not be reached.", data: errorDataSchema },
  /** Too many terminals open: the person's own, or on this switch (whose vty lines the monitor needs too). */
  CONFLICT: { message: "Too many terminals are open.", data: errorDataSchema },
};
const adminErrors = { ...commonErrors, ...authErrors, ...roleErrors };
const sessionErrors = { NOT_FOUND: { message: "The terminal is closed.", data: errorDataSchema } };

/*===== Procedures =====*/
/**
 * Signs in to a switch (a switch or a core) and streams its terminal. `monitor` types `terminal monitor` at the first
 * prompt, so the switch's log messages show in it. Records a `terminal_opened` event with the admin's name.
 */
export const terminalOpenContract = oc
  .errors({ ...adminErrors, ...notFoundErrors, ...terminalErrors })
  .input(z.strictObject({ deviceId: idSchema, monitor: z.boolean(), ...sizeSchema }))
  .output(asyncIteratorObject(terminalEventSchema));

/** Types into an open terminal: keys as xterm.js sends them, a paste in one piece. */
export const terminalInputContract = oc
  .errors({ ...adminErrors, ...sessionErrors })
  .input(z.strictObject({ sessionId: sessionIdSchema, data: z.string().min(1).max(16_384) }))
  .output(z.void());

/** The terminal was resized in the page: the switch is told its new size. */
export const terminalResizeContract = oc
  .errors({ ...adminErrors, ...sessionErrors })
  .input(z.strictObject({ sessionId: sessionIdSchema, ...sizeSchema }))
  .output(z.void());

export const terminalContract = {
  open: terminalOpenContract,
  input: terminalInputContract,
  resize: terminalResizeContract,
};
