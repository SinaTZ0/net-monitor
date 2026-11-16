import { createSocket } from "node:dgram";
import { readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";

import { env } from "#/env.server";
import { longPortName } from "#/sim/snmp-model";

/*===== Simulated Syslog =====*/
// What the switches would send (PLAN.md 6), for `pnpm sim syslog` and for `pnpm sim off`/`on` (a neighbour logs its
// port going down). Lines are built the way s_111 writes them (`field-data/syslog/`) and sent to the collector's
// syslog port on this machine, each behind an `@<address> ` envelope naming the switch it stands for: the collector
// honours that only with `SIM_NETWORK` (`src/collector/syslog.server.ts`).

/** Each simulated switch's next `service sequence-numbers` number, kept between runs so the collector sees no gaps. */
const SEQ_FILE = ".sim/syslog-seq.json";

export type SimLine = { tag: string; severity: number; text: string };

/** `*Mar 13 02:18:55.185 Tehran`-style device time, from the real clock in Tehran (NTP-synced, so no `*`). */
function deviceTime(now: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Tehran",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const ms = String(now.getMilliseconds()).padStart(3, "0");
  return `${parts.month} ${parts.day} ${parts.hour}:${parts.minute}:${parts.second}.${ms} Tehran`;
}

/*===== Scenarios =====*/
export function loginLines({ user, from }: { user: string; from: string }): SimLine[] {
  const now = deviceTime(new Date()).replace(/\.\d+ Tehran$/, " Tehran");
  return [
    {
      tag: "SEC_LOGIN-5-LOGIN_SUCCESS",
      severity: 5,
      text: `Login Success [user: ${user}] [Source: ${from}] [localport: 22] at ${now}`,
    },
  ];
}

/** One failed SSH attempt logs a line per auth method the client tries: two, like OpenSSH's password then keyboard. */
export function failedLines({ user, from, attempts }: { user: string; from: string; attempts: number }): SimLine[] {
  const now = deviceTime(new Date()).replace(/\.\d+ Tehran$/, " Tehran");
  return Array.from({ length: attempts * 2 }, () => ({
    tag: "SEC_LOGIN-4-LOGIN_FAILED",
    severity: 4,
    text: `Login failed [user: ${user}] [Source: ${from}] [localport: 22] [Reason: Login Authentication Failed] at ${now}`,
  }));
}

/** A typical edit: a port's description and VLAN. */
export function changeCommands(port: string): string[] {
  return [
    `interface ${longPortName(port)}`,
    `description Room-${100 + Math.floor(Math.random() * 300)}`,
    `switchport access vlan ${[10, 20, 50, 160][Math.floor(Math.random() * 4)]}`,
  ];
}

/** A login, each command's CFGLOG line, then `end`, which logs the `CONFIG_I`. */
export function changeLines({ user, from, commands }: { user: string; from: string; commands: string[] }): SimLine[] {
  return [
    ...loginLines({ user, from }),
    ...commands.map((command) => ({
      tag: "PARSER-5-CFGLOG_LOGGEDCMD",
      severity: 5,
      text: `User:${user}  logged command:${command} `,
    })),
    { tag: "SYS-5-CONFIG_I", severity: 5, text: `Configured from console by ${user} on vty0 (${from})` },
  ];
}

export function portLines({ port, state }: { port: string; state: "up" | "down" }): SimLine[] {
  const name = longPortName(port);
  return [
    { tag: "LINK-3-UPDOWN", severity: 3, text: `Interface ${name}, changed state to ${state}` },
    { tag: "LINEPROTO-5-UPDOWN", severity: 5, text: `Line protocol on Interface ${name}, changed state to ${state}` },
  ];
}

/** The captured s_111 session (`field-data/syslog/`), as sent then: its own sequence numbers and device times. */
export function capturedLines(): string[] {
  return readFileSync("field-data/syslog/s_111_2960g-2026-11-16.jsonl", "utf8")
    .trim()
    .split("\n")
    .map((line) => (JSON.parse(line) as { raw: string }).raw);
}

/*===== Sending =====*/
async function readSeqs(): Promise<Record<string, number>> {
  try {
    return JSON.parse(await readFile(SEQ_FILE, "utf8")) as Record<string, number>;
  } catch {
    return {};
  }
}

/**
 * Sends lines as the switch at `address` would, numbering them on from its last run.
 *
 * @param skip Numbers to leave out on purpose, to make a gap the collector reports.
 * @param raw Whole lines to send (the captured session) instead of `lines`, renumbered to follow on from the switch's
 *   last number: their own would look to the collector like thousands of lost messages.
 */
export async function sendSimSyslog({
  address,
  lines = [],
  raw = [],
  skip = 0,
}: {
  address: string;
  lines?: SimLine[];
  raw?: string[];
  skip?: number;
}): Promise<number> {
  const seqs = await readSeqs();
  let seq = seqs[address] ?? 1000;
  const datagrams = [
    ...raw.map((line) => {
      seq += 1;
      return line.replace(
        /^<(\d+)>\d+: \d+: /,
        (_, pri: string) => `<${pri}>${seq}: ${String(seq).padStart(6, "0")}: `,
      );
    }),
    ...lines.map((line, index) => {
      if (index === 1) seq += skip;
      seq += 1;
      const pri = 23 * 8 + line.severity; // facility local7, as IOS sends by default
      return `<${pri}>${seq}: ${String(seq).padStart(6, "0")}: ${deviceTime(new Date())}: %${line.tag}: ${line.text}`;
    }),
  ];
  seqs[address] = seq;
  await mkdir(".sim", { recursive: true });
  await writeFile(SEQ_FILE, `${JSON.stringify(seqs, null, 2)}\n`);

  const socket = createSocket("udp4");
  for (const datagram of datagrams) {
    await new Promise<void>((resolve, reject) =>
      socket.send(`@${address} ${datagram}`, env.SYSLOG_PORT, "127.0.0.1", (error) =>
        error ? reject(error) : resolve(),
      ),
    );
    // A switch spaces a session's lines by its typing; a little spacing keeps their order on the loopback too.
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  socket.close();
  return datagrams.length;
}
