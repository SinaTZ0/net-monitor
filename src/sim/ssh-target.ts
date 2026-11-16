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
