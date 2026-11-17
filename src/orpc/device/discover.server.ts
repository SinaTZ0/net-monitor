import { connect } from "node:net";

import { env } from "#/env.server";
import { ConfigFetchError, execOnce } from "#/orpc/config/ssh.server";
import type { SshCredentials, SshTarget } from "#/orpc/config/ssh.server";
import { parseShowVersion } from "#/orpc/setup/switch-text";
import type { SwitchFacts } from "#/orpc/setup/switch-text";
import { simAddressTarget } from "#/sim/ssh-target";

/*===== Finding a Switch at an Address =====*/
// Before a switch is stored, the monitor asks the address who is there: whether anything answers SSH, then its own
// `show version` with the monitor's account, which names the switch. Nothing is pinned or stored here; adding the
// device signs in again and pins its host key then.

/** An address with nothing behind it costs this long; a live switch accepts a TCP connection far sooner. */
const PROBE_TIMEOUT_MS = 2000;

export type Identified =
  | { kind: "found"; facts: SwitchFacts & { hostname: string } }
  /** Nothing answered on the SSH port. */
  | { kind: "silent" }
  /** Something answered but the monitor couldn't sign in or read it; `reason` is English, never a password. */
  | { kind: "failed"; reason: string };

/** Where the address answers SSH. The simulation has no real addresses: only its unlisted switches answer there. */
const addressTarget = (address: string): SshTarget | null =>
  env.SIM_NETWORK ? simAddressTarget(address) : { host: address, port: 22 };

/** Whether a TCP connection to the SSH port opens in time: cheaper than a sign-in, which waits 15 s for silence. */
function sshAnswers(target: SshTarget): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: target.host, port: target.port, timeout: PROBE_TIMEOUT_MS });
    const done = (answered: boolean) => {
      socket.destroy();
      resolve(answered);
    };
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

/**
 * Signs in to whatever answers SSH at `address` with `account` and reads its `show version`.
 *
 * @returns `found` with the switch's hostname, model and IOS version; `failed` when it isn't a switch the monitor can
 * read (a refused account, a device that isn't IOS).
 */
export async function identifySwitch({
  address,
  account,
}: {
  address: string;
  account: SshCredentials;
}): Promise<Identified> {
  const target = addressTarget(address);
  if (!target || !(await sshAnswers(target))) return { kind: "silent" };
  try {
    const { output } = await execOnce({ target, credentials: account, command: "show version", hostKey: null });
    const facts = parseShowVersion(output);
    if (!facts.hostname) return { kind: "failed", reason: "show version names no hostname: not a Cisco IOS switch?" };
    return { kind: "found", facts: { ...facts, hostname: facts.hostname } };
  } catch (error) {
    if (error instanceof ConfigFetchError) return { kind: "failed", reason: error.message };
    throw error;
  }
}
