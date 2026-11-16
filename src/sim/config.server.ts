import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { normalizeConfig } from "#/orpc/config/config-text";
import { emptyExtras } from "#/sim/ios-config";
import type { SimSwitchExtras } from "#/sim/ios-config";

/*===== Simulated Running-Configs =====*/
// What a simulated switch answers to `show running-config` (PLAN.md 6): the redacted s_013 config from
// `field-data/configs/` with the switch's own name and address, kept in `.sim/configs/<name>.cfg` and edited by the
// commands `pnpm sim syslog change` logs, so the archive sees each change as a new version with that diff. Delete the
// folder to start every switch over from the template. `<name>.startup.cfg` is what `show startup-config` prints: a
// copy of the running-config made by `pnpm sim save` (`write memory`), so changes stay unsaved until then.

const TEMPLATE = "field-data/configs/s_013_2960g-confg.redacted.txt";
const TEMPLATE_NAME = "s_013_2960g";
const TEMPLATE_ADDRESS = "192.168.0.21";

const pathOf = (name: string) => `.sim/configs/${name}.cfg`;
const startupPathOf = (name: string) => `.sim/configs/${name}.startup.cfg`;

/** Made-up hex, the same for the same seed: a stand-in for a type-7 password or an MD5 secret. */
const fakeHex = (seed: string, length: number) =>
  createHash("sha256").update(seed).digest("hex").slice(0, length).toUpperCase();

/**
 * Puts made-up secrets where the fixture says `<redacted>`, so the archive's masking has real-looking values to hide,
 * as it will on the switches (type-7 passwords, an MD5 enable secret, a plain community).
 */
function withFakeSecrets(config: string, name: string): string {
  return config
    .replaceAll(
      /^(username (\S+) .*password 7) <redacted>$/gm,
      (_, head: string, user: string) => `${head} ${fakeHex(`${name}:${user}`, 12)}`,
    )
    .replace("enable secret 5 <redacted>", `enable secret 5 $1$${fakeHex(name, 4)}$${fakeHex(`${name}:enable`, 22)}`)
    .replace("snmp-server community <redacted> RW", `snmp-server community Sim${fakeHex(name, 6)} RW`)
    .replace("username and password <redacted>", "username and password.");
}

type SimSwitchRef = { name: string; address: string };

/** The switch's config as stored (normalized, no header), made from the template on first use. */
export async function readSimConfig({ name, address }: SimSwitchRef): Promise<string> {
  try {
    return await readFile(pathOf(name), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const template = normalizeConfig(readFileSync(TEMPLATE, "utf8"));
  const config = withFakeSecrets(template.replaceAll(TEMPLATE_NAME, name).replaceAll(TEMPLATE_ADDRESS, address), name);
  await writeSimConfig({ name, config });
  return config;
}

/** The saved config; a switch never saved yet saves its running-config first, as one that booted from it would be. */
export async function readSimStartup(ref: SimSwitchRef): Promise<string> {
  try {
    return await readFile(startupPathOf(ref.name), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return saveSimConfig(ref);
}

/** `write memory`: the running-config becomes the startup-config. */
export async function saveSimConfig(ref: SimSwitchRef): Promise<string> {
  const config = await readSimConfig(ref);
  await writeFileAtomic({ path: startupPathOf(ref.name), text: config });
  return config;
}

/** Replaces the switch's running-config (a configuration session in the simulated shell). */
export async function writeSimConfig({ name, config }: { name: string; config: string }): Promise<void> {
  await writeFileAtomic({ path: pathOf(name), text: config });
}

/*===== Beside the Config =====*/
// What a switch keeps outside its running-config: access-list numbers typed by hand, SNMPv3 users, account passwords.
const extrasPathOf = (name: string) => `.sim/configs/${name}.extras.json`;

export async function readSimExtras(name: string): Promise<SimSwitchExtras> {
  try {
    return {
      ...emptyExtras(),
      ...(JSON.parse(await readFile(extrasPathOf(name), "utf8")) as Partial<SimSwitchExtras>),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return emptyExtras();
  }
}

export async function writeSimExtras({ name, extras }: { name: string; extras: SimSwitchExtras }): Promise<void> {
  await writeFileAtomic({ path: extrasPathOf(name), text: JSON.stringify(extras, null, 2) });
}

async function writeFileAtomic({ path, text }: { path: string; text: string }): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, text);
  await rename(`${path}.tmp`, path);
}

/*===== Applying Commands =====*/
/**
 * The setting a command line sets, for finding the line it replaces: `description`, `switchport access vlan`,
 * `shutdown`. A command of one word is its own key; otherwise every word but the value.
 */
function settingOf(command: string): string {
  const words = command
    .trim()
    .replace(/^no\s+/, "")
    .split(/\s+/);
  if (words[0] === "description") return "description";
  return words.length === 1 ? words[0] : words.slice(0, -1).join(" ");
}

/**
 * Edits the config the way IOS would for the simple commands the simulation types: `interface X` enters a section
 * (made if missing), a sub-command replaces the line that sets the same thing or is added, `no ...` removes it,
 * `exit`/`end` leave the section. A top-level command is added before the `line` section, `hostname` replaced.
 */
export function applyCommands({ config, commands }: { config: string; commands: string[] }): string {
  const lines = config.split("\n");
  let section: string | null = null;

  /** The index range of a section's sub-commands, the header excluded. */
  const sectionRange = (header: string) => {
    const start = lines.indexOf(header);
    if (start === -1) return null;
    let end = start + 1;
    while (end < lines.length && lines[end].startsWith(" ")) end++;
    return { start: start + 1, end };
  };

  for (const raw of commands) {
    const command = raw.trim();
    if (command === "" || command === "exit" || command === "end") {
      section = null;
      continue;
    }
    if (command.startsWith("interface ")) {
      section = command;
      if (!lines.includes(section)) {
        const before = lines.findIndex((line) => line.startsWith("interface Vlan"));
        lines.splice(before === -1 ? lines.length - 1 : before, 0, section, "!");
      }
      continue;
    }
    const negated = command.startsWith("no ");
    const setting = settingOf(command);
    if (section) {
      const range = sectionRange(section);
      if (!range) continue;
      const found = lines
        .slice(range.start, range.end)
        .findIndex((line) => line === ` ${setting}` || line.startsWith(` ${setting} `));
      const at = found === -1 ? -1 : range.start + found;
      if (negated) {
        if (at !== -1) lines.splice(at, 1);
      } else if (at !== -1) lines[at] = ` ${command}`;
      else lines.splice(range.end, 0, ` ${command}`);
      continue;
    }
    if (command.startsWith("hostname ")) {
      const at = lines.findIndex((line) => line.startsWith("hostname "));
      if (at !== -1) lines[at] = command;
      continue;
    }
    if (negated) {
      const at = lines.indexOf(command.slice(3));
      if (at !== -1) lines.splice(at, 1);
      continue;
    }
    if (!lines.includes(command)) {
      const before = lines.findIndex((line) => line.startsWith("line con"));
      lines.splice(before === -1 ? lines.length - 1 : before, 0, command);
    }
  }
  return lines.join("\n");
}

/** Applies the commands to the switch's running-config; the startup-config keeps what it had. */
export async function changeSimConfig({ commands, ...ref }: SimSwitchRef & { commands: string[] }): Promise<void> {
  // Made before the change if it doesn't exist yet, so the change shows as unsaved.
  await readSimStartup(ref);
  const config = await readSimConfig(ref);
  await writeSimConfig({ name: ref.name, config: applyCommands({ config, commands }) });
}

/*===== show running-config =====*/
/**
 * The config as the switch prints it over SSH: CRLF, the size header, a fresh change stamp and an NTP clock period that
 * drifts, which the archive's normalization has to drop for an unchanged config to read as unchanged.
 */
export function showRunningConfig({ config, user }: { config: string; user: string }): string {
  const body = config.replace(
    /\nntp server/,
    `\nntp clock-period ${36_028_000 + Math.floor(Math.random() * 2000)}\nntp server`,
  );
  const text = [
    "",
    "Building configuration...",
    "",
    `Current configuration : ${body.length} bytes`,
    "!",
    `! Last configuration change at ${iosStamp()} Tehran by ${user}`,
    "!",
    body,
    "",
  ].join("\n");
  return text.replaceAll("\n", "\r\n");
}

/** What `show startup-config` prints: its own size header and stamps over the saved text. */
export function showStartupConfig({ config }: { config: string }): string {
  const text = [
    `Using ${config.length} out of 524288 bytes`,
    "!",
    `! Last configuration change at ${iosStamp()} Tehran by admin`,
    `! NVRAM config last updated at ${iosStamp()} Tehran by admin`,
    "!",
    config,
    "",
  ].join("\n");
  return text.replaceAll("\n", "\r\n");
}

/*===== show version =====*/
/** Enough of `show version` for the setup page to read the model, serial number and IOS version. */
export function showVersion({
  name,
  model,
  osVersion,
}: {
  name: string;
  model: string | null;
  osVersion: string | null;
}) {
  const version = osVersion ?? "15.0(2)SE2";
  const text = [
    `Cisco IOS Software, C2960 Software (C2960-LANBASEK9-M), Version ${version}, RELEASE SOFTWARE (fc1)`,
    "Technical Support: http://www.cisco.com/techsupport",
    "",
    `${name} uptime is 1 year, 2 weeks, 3 days, 4 hours, 5 minutes`,
    'System image file is "flash:c2960-lanbasek9-mz.150-2.SE2.bin"',
    "",
    `cisco ${model ?? "WS-C2960G-24TC-L"} (PowerPC405) processor (revision D0) with 65536K bytes of memory.`,
    `Processor board ID FOC${fakeHex(`${name}:serial`, 8)}`,
    "",
    `Model number                    : ${model ?? "WS-C2960G-24TC-L"}`,
    `System serial number            : FOC${fakeHex(`${name}:serial`, 8)}`,
    "",
  ].join("\n");
  return text.replaceAll("\n", "\r\n");
}

/** Now in Tehran, for the stamps above (the archive drops those lines, so the exact IOS format doesn't matter). */
function iosStamp(): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tehran",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date());
}
