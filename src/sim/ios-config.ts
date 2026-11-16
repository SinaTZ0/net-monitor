import { createHash } from "node:crypto";

/*===== Simulated IOS Configuration Mode =====*/
// What a simulated switch does with the lines an admin (or the setup page, PLAN.md 3.10) types after `configure
// terminal`: enough of IOS for the template in PLAN.md 4.1 and its undo. Sections (`interface`, `ip access-list`,
// `archive` → `log config`, `line`) are entered and left with `exit`; a top-level line that sets one thing replaces
// the line that set it; `no …` removes. Access-list entries keep IOS's numbers, and the SNMPv3 users and account
// passwords live beside the config, as on a switch, where neither shows in the running-config. Pure: the SSH server
// loads and saves the state around it.

export type SimSwitchExtras = {
  /** Access-list entries typed with a number: `<list>\n<entry>` → its number. The rest are numbered by position. */
  aclSeqs: Record<string, number>;
  snmpUsers: { user: string; group: string }[];
  /** Account passwords, which the running-config shows only hashed. */
  accounts: Record<string, string>;
};

export const emptyExtras = (): SimSwitchExtras => ({ aclSeqs: {}, snmpUsers: [], accounts: {} });

type Mode = { header: string; depth: number; kind: "acl" | "section" };

/** Section headers entered from global configuration mode, and the prompt each shows. */
const TOP_SECTIONS: { pattern: RegExp; prompt: string }[] = [
  { pattern: /^interface \S+$/, prompt: "config-if" },
  { pattern: /^ip access-list extended \S+$/, prompt: "config-ext-nacl" },
  { pattern: /^ip access-list standard \S+$/, prompt: "config-std-nacl" },
  { pattern: /^archive$/, prompt: "config-archive" },
  { pattern: /^line (con|vty) .+$/, prompt: "config-line" },
  { pattern: /^time-range \S+$/, prompt: "config-time-range" },
];
const NESTED_SECTIONS: Record<string, { pattern: RegExp; prompt: string }[]> = {
  archive: [{ pattern: /^log config$/, prompt: "config-archive-log-cfg" }],
};

/** Top-level settings with one value: a new line replaces the old. */
const SINGLE_VALUED = [
  "hostname",
  "clock timezone",
  "clock summer-time",
  "service timestamps log",
  "service timestamps debug",
  "logging trap",
  "logging source-interface",
  "logging buffered",
  "snmp-server location",
  "snmp-server contact",
  "ip default-gateway",
];

const INVALID = "                ^\n% Invalid input detected at '^' marker.\n";

export type TypedResult = {
  /** What the switch prints back. */
  output: string;
  /** IOS asks `[confirm]` before doing it (`no username`). */
  confirm?: boolean;
};

/** One configuration session: from `configure terminal` to `end`. */
export class SimConfigSession {
  private lines: string[];
  private modes: Mode[] = [];
  /** Every command it took, for the `CFGLOG` lines and `CONFIG_I` at the end. */
  readonly typed: string[] = [];

  constructor(
    config: string,
    readonly extras: SimSwitchExtras,
  ) {
    this.lines = config.split("\n");
  }

  get config(): string {
    return this.lines.join("\n");
  }

  /** The `(config…)` part of the prompt. */
  get prompt(): string {
    const mode = this.modes.at(-1);
    if (!mode) return "config";
    if (mode.kind === "acl") return mode.header.includes("extended") ? "config-ext-nacl" : "config-std-nacl";
    const parent = this.modes.at(-2);
    const options = parent ? (NESTED_SECTIONS[parent.header.trim()] ?? []) : TOP_SECTIONS;
    return options.find((option) => option.pattern.test(mode.header.trim()))?.prompt ?? "config";
  }

  /** Types one line; returns `end` when the session is over. */
  type(raw: string): TypedResult | "end" {
    const command = raw.trim().replace(/\s+/g, " ");
    if (command === "") return { output: "" };
    if (command === "end") return "end";
    if (command === "exit") {
      if (this.modes.length === 0) return "end";
      this.modes.pop();
      return { output: "" };
    }
    const result = this.modes.length === 0 ? this.top(command) : this.inSection(command);
    if (!result.output.includes("% Invalid")) this.typed.push(command);
    return result;
  }

  /*------ Sections ------*/
  private enter(header: string, kind: Mode["kind"]) {
    const depth = this.modes.length;
    const indented = `${" ".repeat(depth)}${header}`;
    const range = this.body();
    const scope = range ? this.lines.slice(range.start, range.end) : this.lines;
    if (!scope.includes(indented)) {
      if (range) this.lines.splice(range.end, 0, indented);
      // A new section starts after a `!`, as IOS separates them.
      else this.lines.splice(this.topInsertAt(), 0, "!", indented);
    }
    this.modes.push({ header: indented, depth, kind });
  }

  /** The index range of the current section's own lines (its header excluded). */
  private body(): { start: number; end: number } | null {
    let start = 0;
    let end = this.lines.length;
    for (const mode of this.modes) {
      const at = this.lines.slice(start, end).indexOf(mode.header);
      if (at === -1) return null;
      start = start + at + 1;
      let stop = start;
      while (stop < end && this.lines[stop].startsWith(" ".repeat(mode.depth + 1))) stop++;
      end = stop;
    }
    return this.modes.length === 0 ? null : { start, end };
  }

  /** New top-level lines go before the `line` sections, as IOS keeps most settings above them. */
  private topInsertAt(): number {
    const at = this.lines.findIndex((line) => line.startsWith("line con"));
    return at === -1 ? Math.max(this.lines.length - 1, 0) : at;
  }

  private removeSection(header: string) {
    const at = this.lines.indexOf(header);
    if (at === -1) return;
    let end = at + 1;
    while (end < this.lines.length && this.lines[end].startsWith(" ")) end++;
    // With the `!` before it, which a new section brings.
    const start = this.lines[at - 1] === "!" ? at - 1 : at;
    this.lines.splice(start, end - start);
  }

  /*------ Global Configuration ------*/
  private top(command: string): TypedResult {
    const section = TOP_SECTIONS.find((option) => option.pattern.test(command));
    if (section) {
      this.enter(command, command.startsWith("ip access-list") ? "acl" : "section");
      return { output: "" };
    }

    if (command.startsWith("no ")) {
      const target = command.slice(3);
      if (TOP_SECTIONS.some((option) => option.pattern.test(target))) {
        this.removeSection(target);
        if (target.startsWith("ip access-list")) this.forgetSeqs(target.split(" ").at(-1)!);
        return { output: "" };
      }
      const snmp = /^snmp-server user (\S+) (\S+) v3$/.exec(target);
      if (snmp) {
        this.extras.snmpUsers = this.extras.snmpUsers.filter((entry) => entry.user !== snmp[1]);
        return { output: "" };
      }
      const user = /^username (\S+)$/.exec(target);
      if (user) {
        delete this.extras.accounts[user[1]];
        this.removeTop(target);
        return {
          output: "This operation will remove all username related configurations with same name.",
          confirm: true,
        };
      }
      this.removeTop(target);
      return { output: "" };
    }

    const snmp = /^snmp-server user (\S+) (\S+) v3 auth sha \S+ priv aes 128 \S+$/.exec(command);
    if (snmp) {
      this.extras.snmpUsers = [
        ...this.extras.snmpUsers.filter((entry) => entry.user !== snmp[1]),
        { user: snmp[1], group: snmp[2] },
      ];
      return { output: "" };
    }
    if (command.startsWith("snmp-server user ")) return { output: INVALID };

    const account = /^username (\S+) privilege (\d+) secret (\S+)$/.exec(command);
    if (account) {
      const [, name, level, password] = account;
      this.extras.accounts[name] = password;
      const hash = createHash("md5").update(password).digest("base64").replace(/=+$/, "").slice(0, 22);
      this.setTop({ line: `username ${name} privilege ${level} secret 5 $1$sim$${hash}`, key: `username ${name}` });
      return { output: "" };
    }

    const key = SINGLE_VALUED.find((setting) => command === setting || command.startsWith(`${setting} `));
    this.setTop({ line: command, key: key ?? null });
    return { output: "" };
  }

  private removeTop(target: string) {
    this.lines = this.lines.filter((line) => line !== target && !line.startsWith(`${target} `));
  }

  /** Puts a top-level line in, replacing the one with the same `key` (or the same text). */
  private setTop({ line, key }: { line: string; key: string | null }) {
    const at = this.lines.findIndex(
      (existing) => existing === line || (key !== null && (existing === key || existing.startsWith(`${key} `))),
    );
    if (at !== -1) this.lines[at] = line;
    else this.lines.splice(this.topInsertAt(), 0, line);
  }

  /*------ Inside a Section ------*/
  private inSection(command: string): TypedResult {
    const mode = this.modes.at(-1)!;
    const nested = (NESTED_SECTIONS[mode.header.trim()] ?? []).find((option) => option.pattern.test(command));
    if (nested) {
      this.enter(command, "section");
      return { output: "" };
    }
    if (mode.kind === "acl") return this.inAccessList(command, mode);

    const range = this.body()!;
    const indent = " ".repeat(mode.depth + 1);
    const own = this.lines.slice(range.start, range.end);
    if (command.startsWith("no ")) {
      const target = command.slice(3);
      const at = own.findIndex((line) => line === `${indent}${target}` || line.startsWith(`${indent}${target} `));
      if (at !== -1) this.lines.splice(range.start + at, 1);
      return { output: "" };
    }
    // `logging size 100` replaces `logging size 200`: the same words but the last, three words or more.
    const words = command.split(" ");
    const setting = words.length >= 3 ? words.slice(0, -1).join(" ") : null;
    const at = own.findIndex(
      (line) =>
        line === `${indent}${command}` ||
        (setting !== null &&
          line.startsWith(`${indent}${setting} `) &&
          line.split(" ").length === indent.length + words.length),
    );
    if (at !== -1) this.lines[range.start + at] = `${indent}${command}`;
    else this.lines.splice(range.end, 0, `${indent}${command}`);
    return { output: "" };
  }

  /*------ Access Lists ------*/
  private listName(mode: Mode) {
    return mode.header.trim().split(" ").at(-1)!;
  }

  private forgetSeqs(list: string) {
    for (const key of Object.keys(this.extras.aclSeqs))
      if (key.startsWith(`${list}\n`)) delete this.extras.aclSeqs[key];
  }

  /** The list's entries in order, with their numbers. */
  entries(list: string, header?: string): { seq: number; text: string; index: number }[] {
    const head =
      header ?? this.lines.find((line) => new RegExp(`^ip access-list (extended|standard) ${list}$`).test(line));
    if (!head) return [];
    const start = this.lines.indexOf(head) + 1;
    const out: { seq: number; text: string; index: number }[] = [];
    let previous = 0;
    for (let index = start; index < this.lines.length && this.lines[index].startsWith(" "); index++) {
      const text = this.lines[index].trim();
      const seq = this.extras.aclSeqs[`${list}\n${text}`] ?? Math.floor(previous / 10) * 10 + 10;
      out.push({ seq, text, index });
      previous = seq;
    }
    return out;
  }

  private inAccessList(command: string, mode: Mode): TypedResult {
    const list = this.listName(mode);
    const entries = this.entries(list, mode.header);
    const range = this.body()!;

    const removeSeq = /^no (\d+)$/.exec(command);
    if (removeSeq) {
      const entry = entries.find((candidate) => candidate.seq === Number(removeSeq[1]));
      if (entry) {
        this.lines.splice(entry.index, 1);
        delete this.extras.aclSeqs[`${list}\n${entry.text}`];
      }
      return { output: "" };
    }
    if (command.startsWith("no ")) {
      const entry = entries.find((candidate) => candidate.text === command.slice(3));
      if (entry) {
        this.lines.splice(entry.index, 1);
        delete this.extras.aclSeqs[`${list}\n${entry.text}`];
      }
      return { output: "" };
    }

    const numbered = /^(\d+) ((permit|deny|remark) .+)$/.exec(command);
    const text = numbered ? numbered[2] : command;
    if (!/^(permit|deny|remark) /.test(text)) return { output: INVALID };
    if (entries.some((entry) => entry.text === text)) return { output: "% Duplicate sequence number or entry" };
    if (!numbered) {
      this.lines.splice(range.end, 0, ` ${text}`);
      return { output: "" };
    }
    const seq = Number(numbered[1]);
    if (entries.some((entry) => entry.seq === seq)) return { output: "% Duplicate sequence number" };
    const after = entries.find((entry) => entry.seq > seq);
    this.lines.splice(after ? after.index : range.end, 0, ` ${text}`);
    this.extras.aclSeqs[`${list}\n${text}`] = seq;
    return { output: "" };
  }
}

/*===== show ip access-lists =====*/
/** What IOS prints for the switch's lists (or the one named), numbered. */
export function showAccessLists({
  config,
  extras,
  name,
}: {
  config: string;
  extras: SimSwitchExtras;
  name?: string;
}): string {
  const session = new SimConfigSession(config, extras);
  const blocks: string[] = [];
  for (const line of config.split("\n")) {
    const match = /^ip access-list (extended|standard) (\S+)$/.exec(line);
    if (!match || (name && match[2] !== name)) continue;
    const title = `${match[1] === "extended" ? "Extended" : "Standard"} IP access list ${match[2]}`;
    const entries = session.entries(match[2], line).filter((entry) => !entry.text.startsWith("remark"));
    blocks.push([title, ...entries.map((entry) => `    ${entry.seq} ${entry.text}`)].join("\n"));
  }
  return blocks.join("\n");
}

/** What `show snmp user` prints. */
export function showSnmpUsers(extras: SimSwitchExtras): string {
  return extras.snmpUsers
    .map((entry) =>
      [
        `User name: ${entry.user}`,
        "Engine ID: 800000090300001A2B3C4D5E",
        "storage-type: nonvolatile        active",
        "Authentication Protocol: SHA",
        "Privacy Protocol: AES128",
        `Group-name: ${entry.group}`,
        "",
      ].join("\n"),
    )
    .join("\n");
}
