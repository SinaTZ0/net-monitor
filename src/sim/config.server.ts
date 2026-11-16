import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { normalizeConfig } from "#/orpc/config/config-text";

/*===== Simulated Running-Configs =====*/
// What a simulated switch answers to `show running-config` (PLAN.md 6): the redacted s_013 config from
// `field-data/configs/` with the switch's own name and address, kept in `.sim/configs/<name>.cfg` and edited by the
// commands `pnpm sim syslog change` logs, so the archive sees each change as a new version with that diff. Delete the
// folder to start every switch over from the template.

const TEMPLATE = "field-data/configs/s_013_2960g-confg.redacted.txt";
const TEMPLATE_NAME = "s_013_2960g";
const TEMPLATE_ADDRESS = "192.168.0.21";

const pathOf = (name: string) => `.sim/configs/${name}.cfg`;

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

async function writeSimConfig({ name, config }: { name: string; config: string }): Promise<void> {
  const path = pathOf(name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, config);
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

/** Applies the commands to the switch's stored config. */
export async function changeSimConfig({ commands, ...ref }: SimSwitchRef & { commands: string[] }): Promise<void> {
  const config = await readSimConfig(ref);
  await writeSimConfig({ name: ref.name, config: applyCommands({ config, commands }) });
}

/*===== show running-config =====*/
/**
 * The config as the switch prints it over SSH: CRLF, the size header, a fresh change stamp and an NTP clock period that
 * drifts, which the archive's normalization has to drop for an unchanged config to read as unchanged.
 */
export function showRunningConfig({ config, user }: { config: string; user: string }): string {
  const stamp = new Intl.DateTimeFormat("en-US", {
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
    `! Last configuration change at ${stamp} Tehran by ${user}`,
    "!",
    body,
    "",
  ].join("\n");
  return text.replaceAll("\n", "\r\n");
}
