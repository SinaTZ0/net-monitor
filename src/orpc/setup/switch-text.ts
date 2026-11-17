import { shortPortName } from "#/lib/port-names";

/*===== What a Switch Prints =====*/
// Readers for the IOS output the setup page works from (PLAN.md 3.10): `show version`, `show ip access-lists`, `show
// snmp user`, and the sections of a normalized running-config. Pure, so they're tested against captured text.

/*------ Config Sections ------*/
/**
 * The lines under a section header (` permit …` under `ip access-list extended X`), indentation kept, or null when the
 * config has no such header. A section ends at the first line that isn't indented deeper than its header.
 */
export function sectionLines({ config, header }: { config: string; header: string }): string[] | null {
  const lines = config.split("\n");
  const start = lines.indexOf(header);
  if (start === -1) return null;
  const depth = header.length - header.trimStart().length;
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === "" || line.length - line.trimStart().length <= depth) break;
    body.push(line);
  }
  return body;
}

/** The top-level lines (no indentation) of a config. */
export const topLines = (config: string) => config.split("\n").filter((line) => line !== "" && !line.startsWith(" "));

/*------ Management Interface ------*/
export type ManagementInterface = {
  /** `Vlan1`. */
  name: string;
  /** The access list filtering what reaches the switch (`ip access-group X in`), or null when nothing does. */
  accessGroup: string | null;
};

/** The interface holding the switch's own address, which is the one the monitor talks to. */
export function managementInterface({
  config,
  address,
}: {
  config: string;
  address: string;
}): ManagementInterface | null {
  for (const line of topLines(config)) {
    const name = /^interface (\S+)$/.exec(line)?.[1];
    if (!name) continue;
    const body = sectionLines({ config, header: line }) ?? [];
    if (!body.some((entry) => new RegExp(`^ ip address ${address.replaceAll(".", "\\.")} `).test(entry))) continue;
    const group = body.map((entry) => /^ ip access-group (\S+) in$/.exec(entry)?.[1]).find(Boolean);
    return { name, accessGroup: group ?? null };
  }
  return null;
}

/*------ vty Lines ------*/
/**
 * The access lists on the vty lines (`access-class X in` under `line vty …`), each once. The monitor's SSH must pass
 * them as well as the management interface's list. `ipv6 access-class` is left out: the monitor speaks IPv4.
 */
export function vtyAccessClasses(config: string): string[] {
  const names = new Set<string>();
  for (const header of topLines(config).filter((line) => line.startsWith("line vty "))) {
    for (const line of sectionLines({ config, header }) ?? []) {
      const name = /^ access-class (\S+) in\b/.exec(line)?.[1];
      if (name) names.add(name);
    }
  }
  return [...names];
}

/*------ show version ------*/
export type SwitchFacts = {
  hostname: string | null;
  model: string | null;
  osVersion: string | null;
  serial: string | null;
};

export function parseShowVersion(output: string): SwitchFacts {
  const text = output.replaceAll("\r", "");
  const first = (pattern: RegExp) => pattern.exec(text)?.[1] ?? null;
  return {
    hostname: first(/^(\S+) uptime is /m),
    model: first(/^Model number\s*:\s*(\S+)/m) ?? first(/^cisco (\S+) \(/m),
    osVersion: first(/Cisco IOS Software,.*?Version ([^,\s]+)/),
    serial: first(/^System serial number\s*:\s*(\S+)/m) ?? first(/^Processor board ID (\S+)/m),
  };
}

/*------ show ip access-lists ------*/
export type AccessListKind = "extended" | "standard";
export type AccessListEntry = { seq: number; text: string };
export type AccessList = { name: string; kind: AccessListKind; entries: AccessListEntry[] };

/**
 * One list from `show ip access-lists <name>`: its kind and numbered entries, without the hit counters and time-range
 * states IOS adds (`(12 matches)`, `(active)`). Null when the switch has no list by that name.
 */
export function parseAccessList({ output, name }: { output: string; name: string }): AccessList | null {
  const lines = output.replaceAll("\r", "").split("\n");
  const start = lines.findIndex((line) =>
    new RegExp(`^(Extended|Standard) IP access list ${escape(name)}$`).test(line),
  );
  if (start === -1) return null;
  const kind: AccessListKind = lines[start].startsWith("Extended") ? "extended" : "standard";
  const entries: AccessListEntry[] = [];
  for (const line of lines.slice(start + 1)) {
    const match = /^\s+(\d+) (.+)$/.exec(line);
    if (!match) break;
    const text = match[2]
      .replace(/\s*\(\d+ matches?\)/, "")
      .replace(/\s*\((active|inactive)\)/, "")
      .replace(/\s+/g, " ")
      .trim();
    entries.push({ seq: Number(match[1]), text });
  }
  return { name, kind, entries };
}

const escape = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

/*------ show users ------*/
/**
 * The address this session comes from, as the switch sees it: the `Location` of the line IOS marks with `*`.
 * Null when the switch doesn't print one as an address (a name from DNS, or a switch that doesn't know the command).
 */
export function parseSessionSource(output: string): string | null {
  const own = output
    .replaceAll("\r", "")
    .split("\n")
    .find((line) => line.startsWith("*"));
  const last = own?.trim().split(/\s+/).at(-1);
  return last && /^\d+\.\d+\.\d+\.\d+$/.test(last) ? last : null;
}

/*------ show snmp user ------*/
export type SnmpUser = { user: string; group: string | null };

/** The SNMPv3 users: IOS keeps them out of the running-config, so this is the only place they show. */
export function parseSnmpUsers(output: string): SnmpUser[] {
  const users: SnmpUser[] = [];
  for (const line of output.replaceAll("\r", "").split("\n")) {
    const user = /^User name:\s*(\S+)/.exec(line)?.[1];
    if (user) users.push({ user, group: null });
    const group = /^Group-name:\s*(\S+)/.exec(line)?.[1];
    const last = users.at(-1);
    if (group && last) last.group = group;
  }
  return users;
}

/*------ IOS Errors ------*/
/** A line IOS prints when it refuses a command; other `%` lines are notes (`% Warning…`). */
const REFUSAL =
  /^%\s*(Invalid input|Incomplete command|Ambiguous command|Unknown command|Error|.*not (found|allowed|supported)|.*failed)/im;

/** What the switch said when it refused a command, or null when it took it. */
export function refusalOf(output: string): string | null {
  const line = output
    .replaceAll("\r", "")
    .split("\n")
    .find((entry) => REFUSAL.test(entry.trim()));
  return line ? line.trim().slice(0, 200) : null;
}

/*------ show cdp neighbors detail ------*/
export type CdpEntry = {
  /** This switch's port, short (`Gi0/24`). */
  localPort: string;
  /** CDP's device ID as sent: a hostname, sometimes with a domain. */
  remoteDeviceId: string;
  remoteIp: string | null;
  /** The neighbour's port, short; null when it sent none. */
  remotePort: string | null;
  remotePlatform: string | null;
};

/**
 * Each neighbour in `show cdp neighbors detail`, the same facts the collector reads over SNMP (`cdpCacheTable`), so a
 * switch just added over SSH has its CDP before its first SNMP poll. Entries without a device ID or a local port are
 * left out.
 */
export function parseCdpDetail(output: string): CdpEntry[] {
  const entries: CdpEntry[] = [];
  for (const block of output.replaceAll("\r", "").split(/^-{5,}$/m)) {
    const remoteDeviceId = /^Device ID:\s*(\S+)/m.exec(block)?.[1];
    const ports = /^Interface:\s*([^,]+),\s*Port ID \(outgoing port\):\s*(.*)$/m.exec(block);
    if (!remoteDeviceId || !ports) continue;
    const remotePort = ports[2].trim();
    entries.push({
      localPort: shortPortName(ports[1]),
      remoteDeviceId,
      remoteIp: /^\s*IP(?:v4)? address:\s*(\d+\.\d+\.\d+\.\d+)/m.exec(block)?.[1] ?? null,
      remotePort: remotePort ? shortPortName(remotePort) : null,
      remotePlatform: /^Platform:\s*([^,\n]+)/m.exec(block)?.[1].trim() ?? null,
    });
  }
  return entries;
}
