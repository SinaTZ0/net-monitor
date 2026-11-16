import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { simOutagesSchema, simStateSchema } from "#/sim/network";
import type { SimOutages, SimState } from "#/sim/network";

/*===== Simulation Files =====*/
// `pnpm sim` and the collector share the simulation through two small files in `.sim/` (gitignored), read again every
// round, so a change shows on the next ping without restarting anything. Each file has one writer: the state is
// `pnpm sim`'s, the outages are the collector's.

const STATE_FILE = ".sim/state.json";
const OUTAGES_FILE = ".sim/outages.json";

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

/** Written next to the file, then renamed over it, so a reader never sees half a file. */
async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
  await rename(`${path}.tmp`, path);
}

/** The simulation's settings; the defaults (everything on) when `pnpm sim` never ran. */
export async function readSimState(): Promise<SimState> {
  return simStateSchema.parse(await readJson(STATE_FILE));
}

export function writeSimState(state: SimState): Promise<void> {
  return writeJson(STATE_FILE, state);
}

export async function readSimOutages(): Promise<SimOutages> {
  return simOutagesSchema.parse(await readJson(OUTAGES_FILE));
}

export function writeSimOutages(outages: SimOutages): Promise<void> {
  return writeJson(OUTAGES_FILE, outages);
}
