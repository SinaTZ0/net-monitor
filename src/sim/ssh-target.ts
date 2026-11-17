import { connect } from "node:net";

import type { SshTarget } from "#/orpc/config/ssh.server";

/*===== Simulated SSH Address =====*/
// Where a simulated switch's SSH server listens (`src/sim/ssh.server.ts`, PLAN.md 6), kept apart from the server so the
// app reads the address without loading the simulation.

export const SIM_SSH_BASE_PORT = 16_400;

export function simSshTarget(entry: { id: number }): SshTarget {
  return { host: "127.0.0.1", port: SIM_SSH_BASE_PORT + entry.id };
}

/*===== Switches the Database Doesn't List =====*/
// Switches on the simulated network that no device row names yet, so adding a range of addresses
// (`device.addRange`) has something to find. s_414 is the one CDP already reports beside s_413
// (`src/sim/snmp-model.ts`). Each listens on its own port until it is added; from then on it is a device like the
// rest, on `SIM_SSH_BASE_PORT + id`, with the same name, config and accounts.

/** Below the devices' ports: `SIM_SSH_BASE_PORT` minus the list's size never reaches a device's. */
const SIM_UNLISTED_BASE_PORT = 16_300;

export type SimUnlistedSwitch = {
  name: string;
  address: string;
  model: string;
  /** Whether it already has the monitor's own account (`SWITCH_SSH_USER`), as a switch set up by hand would. */
  monitorAccount: boolean;
};

export const SIM_UNLISTED: readonly SimUnlistedSwitch[] = [
  { name: "s_414_2960g", address: "192.168.0.97", model: "WS-C2960G-24TC-L", monitorAccount: true },
  { name: "s_415_2960g", address: "192.168.0.98", model: "WS-C2960G-48TC-L", monitorAccount: true },
  // Answers SSH but not to the monitor: a range skips it.
  { name: "s_416_2960g", address: "192.168.0.99", model: "WS-C2960G-24TC-L", monitorAccount: false },
];

export const simUnlisted = (address: string) => SIM_UNLISTED.find((entry) => entry.address === address) ?? null;

/** Where an unlisted switch answers SSH; null for an address where nothing does. */
export function simAddressTarget(address: string): SshTarget | null {
  const index = SIM_UNLISTED.findIndex((entry) => entry.address === address);
  return index === -1 ? null : { host: "127.0.0.1", port: SIM_UNLISTED_BASE_PORT + index };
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
