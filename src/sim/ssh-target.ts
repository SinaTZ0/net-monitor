import { connect } from "node:net";

import type { SshTarget } from "#/orpc/config/ssh.server";

/*===== Simulated SSH Address =====*/
// Where a simulated switch's SSH server listens (`src/sim/ssh.server.ts`, PLAN.md 6), kept apart from the server so the
// app reads the address without loading the simulation.

export const SIM_SSH_BASE_PORT = 16_400;

export function simSshTarget(entry: { id: number }): SshTarget {
  return { host: "127.0.0.1", port: SIM_SSH_BASE_PORT + entry.id };
}

/** An admin's own account on every simulated switch, for the setup page (PLAN.md 3.10): what an admin types there. */
export const SIM_ADMIN = { username: "admin", password: "admin" } as const;

/** The simulation looks for new devices every 5 s; a little longer covers one look. */
const SIM_SSH_WAIT_MS = 7000;
const SIM_SSH_RETRY_MS = 250;

/**
 * Waits until a just-added device's simulated SSH server listens (or gives up quietly after a few seconds), so the
 * monitor's first sign-in doesn't fail only because the simulation hasn't seen the device yet.
 */
export async function waitForSimSsh(entry: { id: number }): Promise<void> {
  const { host, port } = simSshTarget(entry);
  const deadline = Date.now() + SIM_SSH_WAIT_MS;
  while (Date.now() < deadline) {
    const listening = await new Promise<boolean>((resolve) => {
      const socket = connect({ host, port });
      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("error", () => resolve(false));
    });
    if (listening) return;
    await new Promise((resolve) => setTimeout(resolve, SIM_SSH_RETRY_MS));
  }
}
