import { managementInterface, sectionLines, topLines, vtyAccessClasses } from "#/orpc/setup/switch-text";
import type { AccessList, SnmpUser } from "#/orpc/setup/switch-text";

/*===== Setup Plan =====*/
// What the setup page adds to a switch (PLAN.md 3.10, the template in 4.1): only the lines it doesn't have yet, each
// with the commands that undo it and how to tell it took. Pure: the switch's state goes in, the plan comes out, so the
// rules are tested on captured configs and the page shows exactly what will be typed.

// No account section: the setup signs in with the monitor's own account, so a switch it reaches already has one.
export const SETUP_SECTIONS = ["access", "time", "logging", "logins", "archive", "snmp"] as const;
export type SetupSection = (typeof SETUP_SECTIONS)[number];

/** A stored section name (`device.setup_missing` is plain text) that is still one of the template's. */
export const isSetupSection = (value: string): value is SetupSection =>
  (SETUP_SECTIONS as readonly string[]).includes(value);

/** A line the running-config must (or must no longer) hold once the change took. */
export type Expectation =
  | {
      kind: "line";
      /** The section headers the line sits under, outermost first; empty for a top-level line. */
      path: string[];
      line: string;
      present: boolean;
      /** `line` followed by more words counts too (`clock summer-time` with whatever follows). */
      prefix?: boolean;
    }
  /** SNMPv3 users never show in the running-config: `show snmp user` lists them. */
  | { kind: "snmp-user"; user: string };

export type SetupChange = {
  section: SetupSection;
  /** The lines as an admin reads them before saying yes, secrets hidden. */
  shown: string[];
  /** Typed in global configuration mode, which they leave the shell in again. */
  commands: string[];
  /** Puts back what was there, typed the same way. Holds no secrets. */
  undo: string[];
  expect: Expectation[];
};

/** Something the admin should know about the plan; the page words it. */
export type SetupNote =
  | { code: "no-interface" }
  | { code: "no-access-group"; interface: string }
  | { code: "access-list-missing"; name: string }
  | { code: "access-list-unsupported"; name: string }
  | { code: "access-list-top"; name: string }
  | { code: "access-list-bottom"; name: string }
  | { code: "access-list-before"; name: string; seq: number }
  | { code: "access-list-no-room"; name: string; seq: number }
  | { code: "other-ntp-servers"; servers: string[] }
  | { code: "logging-source-other"; interface: string }
  | { code: "snmp-off" }
  | { code: "snmp-user-exists"; user: string }
  /** The vty list may or may not let the monitor in (a time-range, a port range…); the admin checks it. */
  | { code: "vty-access-class"; name: string }
  | { code: "vty-access-class-denies"; name: string; monitor: string }
  /** The switch sees the monitor's session come from `seen`, not the configured `MONITOR_ADDRESS`. */
  | { code: "monitor-address-mismatch"; seen: string; configured: string }
  | { code: "vty-access-class-missing"; name: string };

export type SetupPlan = {
  changes: SetupChange[];
  /** What the switch already has, so the admin sees it was checked. */
  present: { section: SetupSection; line: string }[];
  notes: SetupNote[];
};

export type SetupSettings = {
  /** The monitor's address as the switch sees it (`<MON>`). */
  monitor: string;
  /** The switch's own management address (`<SELF>`). */
  self: string;
  ntpServer: string;
  /** Whether to set the clock: NTP from `ntpServer` and no summer time (Iran dropped it in 2022). */
  clock: boolean;
  snmp: { user: string; authKey: string; privKey: string } | null;
};

export type SwitchState = {
  /** The normalized running-config. */
  config: string;
  /** The list in the management interface's `ip access-group … in`, as `show ip access-lists` numbers it. */
  accessList: AccessList | null;
  /** The lists the vty lines' `access-class … in` names, as `show ip access-lists` prints them; null when missing. */
  vtyAccessLists: { name: string; list: AccessList | null }[];
  /** The address the switch sees the monitor's own SSH session come from (`show users`); null when unknown. */
  sessionSource: string | null;
  snmpUsers: SnmpUser[];
};

/** The names the template gives its SNMP pieces (PLAN.md 4.1). */
export const SNMP_GROUP = "MON";
export const SNMP_VIEW = "RO";
export const SNMP_ACCESS_LIST = "ACL-MON";
const HIDDEN = "••••••";

export function planSetup({ state, settings }: { state: SwitchState; settings: SetupSettings }): SetupPlan {
  const plan: SetupPlan = { changes: [], present: [], notes: [] };
  // Every line below lets in, and sends syslog to, `settings.monitor`: if the switch sees the monitor elsewhere, they'd
  // be for the wrong host. Said first, so the admin fixes the setting before typing anything.
  if (state.sessionSource && state.sessionSource !== settings.monitor) {
    plan.notes.push({ code: "monitor-address-mismatch", seen: state.sessionSource, configured: settings.monitor });
  }
  const top = topLines(state.config);
  const mgmt = managementInterface({ config: state.config, address: settings.self });

  planAccess({ plan, state, settings, mgmt });
  if (settings.clock) planTime({ plan, top, settings });
  planLogging({ plan, top, settings, mgmtName: mgmt?.name ?? null });
  planLogins({ plan, top });
  planArchive({ plan, config: state.config });
  planSnmp({ plan, state, top, settings });
  planVtyAccess({ plan, state, settings });
  return plan;
}

/** Adds the line when the switch lacks it; otherwise lists it as present. */
function topLevel({
  plan,
  top,
  section,
  line,
  undo,
  matches = (existing) => existing === line || existing.startsWith(`${line} `),
}: {
  plan: SetupPlan;
  top: string[];
  section: SetupSection;
  line: string;
  undo: string[];
  matches?: (existing: string) => boolean;
}) {
  const existing = top.find(matches);
  if (existing) {
    plan.present.push({ section, line: existing });
    return;
  }
  plan.changes.push({
    section,
    shown: [line],
    commands: [line],
    undo,
    expect: [{ kind: "line", path: [], line, present: true, prefix: true }],
  });
}

/*===== Access List =====*/
type Rule = { protocol: "tcp" | "udp" | "icmp"; source: string; destination: string; port?: number; icmp?: string };

const ruleText = (rule: Rule) =>
  [
    "permit",
    rule.protocol,
    `host ${rule.source}`,
    `host ${rule.destination}`,
    rule.port === undefined ? "" : `eq ${PORT_NAME[rule.port] ?? rule.port}`,
    rule.icmp ?? "",
  ]
    .filter(Boolean)
    .join(" ");

/** How IOS prints the ports the template uses (it keeps 22 as a number). */
const PORT_NAME: Record<number, string> = { 123: "ntp", 161: "snmp" };
const PORT_NUMBER: Record<string, number> = {
  ftp: 21,
  ssh: 22,
  telnet: 23,
  smtp: 25,
  domain: 53,
  bootps: 67,
  bootpc: 68,
  tftp: 69,
  www: 80,
  ntp: 123,
  snmp: 161,
  snmptrap: 162,
  syslog: 514,
};

/**
 * The monitor's ping, SNMP and SSH (and the NTP server's answers, when setting the clock) through the management
 * interface's access list (PLAN.md 4.1). New lines go at the top, numbered below the list's first line; with no room
 * there, before the first line that would deny them; with no such line, at the bottom. The list is never re-applied
 * or renumbered: a list taken off the interface for a moment lets everyone in, and a wrong one locks everyone out.
 */
function planAccess({
  plan,
  state,
  settings,
  mgmt,
}: {
  plan: SetupPlan;
  state: SwitchState;
  settings: SetupSettings;
  mgmt: ReturnType<typeof managementInterface>;
}) {
  if (!mgmt) return void plan.notes.push({ code: "no-interface" });
  if (!mgmt.accessGroup) return void plan.notes.push({ code: "no-access-group", interface: mgmt.name });
  const name = mgmt.accessGroup;
  const list = state.accessList;
  // IOS lets everything through a list that's named on the interface but doesn't exist.
  if (!list) return void plan.notes.push({ code: "access-list-missing", name });
  if (list.kind !== "extended" || /^\d+$/.test(name)) {
    return void plan.notes.push({ code: "access-list-unsupported", name });
  }

  const rules: Rule[] = [
    { protocol: "tcp", source: settings.monitor, destination: settings.self, port: 22 },
    { protocol: "icmp", source: settings.monitor, destination: settings.self, icmp: "echo" },
    { protocol: "udp", source: settings.monitor, destination: settings.self, port: 161 },
  ];
  if (settings.clock)
    rules.push({ protocol: "udp", source: settings.ntpServer, destination: settings.self, port: 123 });

  const entries = list.entries.map((entry) => ({ ...entry, ace: parseEntry(entry.text) }));
  const needed: Rule[] = [];
  let firstDeny: number | null = null;
  for (const rule of rules) {
    const first = entries.findIndex((entry) => entry.ace !== null && mayMatch(entry.ace, rule));
    const hit = first === -1 ? null : entries[first];
    if (hit?.ace && covers(hit.ace, rule)) {
      plan.present.push({ section: "access", line: hit.text });
      continue;
    }
    needed.push(rule);
    const deny = entries.findIndex(
      (entry) => entry.ace !== null && entry.ace.action === "deny" && mayMatch(entry.ace, rule),
    );
    if (deny !== -1 && (firstDeny === null || deny < firstDeny)) firstDeny = deny;
  }
  if (needed.length === 0) return;

  /*------ Where They Go ------*/
  let seqs: (number | null)[];
  const firstSeq = list.entries[0]?.seq;
  if (firstSeq !== undefined && firstSeq > needed.length) {
    seqs = needed.map((_, index) => index + 1);
    plan.notes.push({ code: "access-list-top", name });
  } else if (firstDeny === null) {
    // Nothing in the list denies them: the bottom (where IOS puts a line without a number) works.
    seqs = needed.map(() => null);
    plan.notes.push({ code: "access-list-bottom", name });
  } else {
    const before = list.entries[firstDeny].seq;
    const after = firstDeny === 0 ? 0 : list.entries[firstDeny - 1].seq;
    if (before - after - 1 < needed.length) {
      return void plan.notes.push({ code: "access-list-no-room", name, seq: before });
    }
    seqs = needed.map((_, index) => after + 1 + index);
    plan.notes.push({ code: "access-list-before", name, seq: before });
  }

  const header = `ip access-list extended ${name}`;
  needed.forEach((rule, index) => {
    const text = ruleText(rule);
    const seq = seqs[index];
    const typed = seq === null ? text : `${seq} ${text}`;
    plan.changes.push({
      section: "access",
      shown: [typed],
      commands: [header, typed, "exit"],
      undo: [header, seq === null ? `no ${text}` : `no ${seq}`, "exit"],
      expect: [{ kind: "line", path: [header], line: ` ${text}`, present: true }],
    });
  });
}

/*------ Access List Entries ------*/
type Address = { kind: "any" } | { kind: "host"; ip: string } | { kind: "wildcard"; ip: string; wildcard: string };
type Entry = {
  action: "permit" | "deny";
  protocol: string;
  source: Address;
  destination: Address;
  /** It names a source port, which the monitor's traffic may or may not have. */
  sourcePort: boolean;
  /** `eq N`; `"other"` for a range, `gt`, `lt` or `neq`. */
  port: number | "other" | null;
  icmp: string | null;
  timeRange: boolean;
  /** Anything else after the addresses (`established`, `dscp …`), which narrows what it matches. */
  extra: boolean;
};

const IPV4 = /^\d+\.\d+\.\d+\.\d+$/;

/** An extended list's entry as `show ip access-lists` prints it (number and counters removed); null for a remark. */
export function parseEntry(text: string): Entry | null {
  const words = text.split(" ");
  const action = words[0];
  if (action !== "permit" && action !== "deny") return null;
  const protocol = words[1];
  let at = 2;
  const address = (): Address => {
    if (words[at] === "any") {
      at += 1;
      return { kind: "any" };
    }
    if (words[at] === "host") {
      at += 2;
      return { kind: "host", ip: words[at - 1] };
    }
    at += 2;
    return { kind: "wildcard", ip: words[at - 2], wildcard: words[at - 1] };
  };
  const portSpec = (): number | "other" | null => {
    const operator = words[at];
    if (operator === "eq") {
      // `eq www 443`: more than one port; only one is matched here.
      const ports: number[] = [];
      at += 1;
      while (at < words.length && (PORT_NUMBER[words[at]] !== undefined || /^\d+$/.test(words[at]))) {
        ports.push(PORT_NUMBER[words[at]] ?? Number(words[at]));
        at += 1;
      }
      return ports.length === 1 ? ports[0] : "other";
    }
    if (operator === "gt" || operator === "lt" || operator === "neq") {
      at += 2;
      return "other";
    }
    if (operator === "range") {
      at += 3;
      return "other";
    }
    return null;
  };

  const source = address();
  const sourcePort = (protocol === "tcp" || protocol === "udp") && portSpec() !== null;
  const destination = address();
  const port = protocol === "tcp" || protocol === "udp" ? portSpec() : null;
  let icmp: string | null = null;
  let timeRange = false;
  let extra = false;
  while (at < words.length) {
    const word = words[at];
    if (word === "time-range") {
      timeRange = true;
      at += 2;
    } else if (word === "log" || word === "log-input") {
      at += 1;
    } else if (protocol === "icmp" && icmp === null && /^[a-z-]+$/.test(word)) {
      icmp = word;
      at += 1;
    } else {
      extra = true;
      at += 1;
    }
  }
  return { action, protocol, source, destination, sourcePort, port, icmp, timeRange, extra };
}

const toNumber = (ip: string) => ip.split(".").reduce((total, part) => total * 256 + Number(part), 0);

/** Whether the address in an entry takes in `ip`. */
function holds(address: Address, ip: string): boolean {
  if (address.kind === "any") return true;
  if (address.kind === "host") return address.ip === ip;
  if (!IPV4.test(address.ip) || !IPV4.test(address.wildcard)) return false;
  // A wildcard's 1 bits are the ones that may differ.
  const mask = ~toNumber(address.wildcard) >>> 0;
  return (toNumber(address.ip) & mask) >>> 0 === (toNumber(ip) & mask) >>> 0;
}

/** Whether the entry could apply to the rule's traffic (an entry that narrows further still might). */
function mayMatch(entry: Entry, rule: Rule): boolean {
  if (entry.protocol !== "ip" && entry.protocol !== rule.protocol) return false;
  if (!holds(entry.source, rule.source) || !holds(entry.destination, rule.destination)) return false;
  if (typeof entry.port === "number" && entry.port !== rule.port) return false;
  if (entry.icmp !== null && rule.icmp !== undefined && entry.icmp !== rule.icmp) return false;
  return true;
}

/** Whether the entry surely lets the rule's traffic in, at any hour. */
function covers(entry: Entry, rule: Rule): boolean {
  return (
    entry.action === "permit" &&
    mayMatch(entry, rule) &&
    !entry.timeRange &&
    !entry.sourcePort &&
    !entry.extra &&
    entry.port !== "other" &&
    (entry.icmp === null || entry.icmp === rule.icmp)
  );
}

/*===== Clock =====*/
function planTime({ plan, top, settings }: { plan: SetupPlan; top: string[]; settings: SetupSettings }) {
  const summer = top.find((line) => line.startsWith("clock summer-time"));
  if (summer) {
    plan.changes.push({
      section: "time",
      shown: ["no clock summer-time"],
      commands: ["no clock summer-time"],
      undo: [summer],
      expect: [{ kind: "line", path: [], line: "clock summer-time", present: false, prefix: true }],
    });
  }
  topLevel({
    plan,
    top,
    section: "time",
    line: `ntp server ${settings.ntpServer}`,
    undo: [`no ntp server ${settings.ntpServer}`],
  });
  const others = top
    .map((line) => /^ntp server (\S+)/.exec(line)?.[1])
    .filter((server): server is string => server !== undefined && server !== settings.ntpServer);
  if (others.length > 0) plan.notes.push({ code: "other-ntp-servers", servers: others });
}

/*===== Syslog =====*/
const TIMESTAMPS = "service timestamps log datetime msec localtime show-timezone";
/** Levels that send informational messages (logins, config changes) or more. */
const VERBOSE_TRAPS = new Set(["informational", "debugging", "6", "7"]);

function planLogging({
  plan,
  top,
  settings,
  mgmtName,
}: {
  plan: SetupPlan;
  top: string[];
  settings: SetupSettings;
  mgmtName: string | null;
}) {
  topLevel({
    plan,
    top,
    section: "logging",
    line: `logging host ${settings.monitor}`,
    undo: [`no logging host ${settings.monitor}`],
  });

  // Timestamps with the date instead of the uptime, so a message says when it happened.
  const stamps = top.find((line) => line.startsWith("service timestamps log "));
  if (stamps === TIMESTAMPS) plan.present.push({ section: "logging", line: stamps });
  else {
    plan.changes.push({
      section: "logging",
      shown: [TIMESTAMPS],
      commands: [TIMESTAMPS],
      undo: [stamps ?? "no service timestamps log"],
      expect: [{ kind: "line", path: [], line: TIMESTAMPS, present: true }],
    });
  }
  // Numbered messages, so a lost one shows as a gap.
  topLevel({
    plan,
    top,
    section: "logging",
    line: "service sequence-numbers",
    undo: ["no service sequence-numbers"],
  });

  // No `logging trap` line is IOS's default, informational.
  const trap = top.find((line) => line.startsWith("logging trap "));
  if (trap && !VERBOSE_TRAPS.has(trap.slice("logging trap ".length))) {
    plan.changes.push({
      section: "logging",
      shown: ["logging trap informational"],
      commands: ["logging trap informational"],
      undo: [trap],
      expect: [{ kind: "line", path: [], line: "logging trap", present: false, prefix: true }],
    });
  }

  // From the management address, which is the one the monitor knows the switch by.
  if (mgmtName) {
    const source = top.find((line) => line.startsWith("logging source-interface "));
    if (!source) {
      topLevel({
        plan,
        top,
        section: "logging",
        line: `logging source-interface ${mgmtName}`,
        undo: ["no logging source-interface"],
      });
    } else if (source === `logging source-interface ${mgmtName}`) {
      plan.present.push({ section: "logging", line: source });
    } else {
      plan.notes.push({ code: "logging-source-other", interface: source.slice("logging source-interface ".length) });
    }
  }
}

/*===== Logins =====*/
function planLogins({ plan, top }: { plan: SetupPlan; top: string[] }) {
  for (const line of ["login on-success log", "login on-failure log"]) {
    topLevel({ plan, top, section: "logins", line, undo: [`no ${line}`] });
  }
}

/*===== Config Change Log =====*/
const ARCHIVE_PATH = ["archive", " log config"];

/** `archive` → `log config`: each config command sent as syslog, passwords hidden (PLAN.md 3.5). */
function planArchive({ plan, config }: { plan: SetupPlan; config: string }) {
  const archive = sectionLines({ config, header: "archive" });
  const log = archive ? sectionLines({ config: archive.join("\n"), header: " log config" }) : null;
  const has = (sub: string) => log?.some((line) => line === `  ${sub}` || line.startsWith(`  ${sub} `)) ?? false;

  const wanted = ["logging enable", "notify syslog contenttype plaintext", "hidekeys"];
  // Its own size, if it has one, is kept.
  if (!has("logging size")) wanted.splice(1, 0, "logging size 200");
  const missing = wanted.filter((sub) => !has(sub));
  for (const sub of wanted.filter(has)) plan.present.push({ section: "archive", line: sub });
  if (missing.length === 0) return;

  plan.changes.push({
    section: "archive",
    shown: ["archive", " log config", ...missing.map((sub) => `  ${sub}`)],
    commands: ["archive", "log config", ...missing, "exit", "exit"],
    undo: archive ? ["archive", "log config", ...missing.map((sub) => `no ${sub}`), "exit", "exit"] : ["no archive"],
    expect: missing.map((sub) => ({ kind: "line", path: ARCHIVE_PATH, line: `  ${sub}`, present: true })),
  });
}

/*===== SNMP =====*/
/** SNMPv3, read-only, answered only to the monitor (PLAN.md 4.1). */
function planSnmp({
  plan,
  state,
  top,
  settings,
}: {
  plan: SetupPlan;
  state: SwitchState;
  top: string[];
  settings: SetupSettings;
}) {
  if (!settings.snmp) return void plan.notes.push({ code: "snmp-off" });
  const { user, authKey, privKey } = settings.snmp;

  const header = `ip access-list standard ${SNMP_ACCESS_LIST}`;
  const list = sectionLines({ config: state.config, header });
  if (list?.includes(` permit ${settings.monitor}`)) {
    plan.present.push({ section: "snmp", line: `${header} / permit ${settings.monitor}` });
  } else {
    plan.changes.push({
      section: "snmp",
      shown: [header, ` permit ${settings.monitor}`],
      commands: [header, `permit ${settings.monitor}`, "exit"],
      undo: list ? [header, `no permit ${settings.monitor}`, "exit"] : [`no ${header}`],
      expect: [{ kind: "line", path: [header], line: ` permit ${settings.monitor}`, present: true }],
    });
  }
  topLevel({
    plan,
    top,
    section: "snmp",
    line: `snmp-server view ${SNMP_VIEW} iso included`,
    undo: [`no snmp-server view ${SNMP_VIEW} iso`],
  });
  topLevel({
    plan,
    top,
    section: "snmp",
    line: `snmp-server group ${SNMP_GROUP} v3 priv read ${SNMP_VIEW} access ${SNMP_ACCESS_LIST}`,
    undo: [`no snmp-server group ${SNMP_GROUP} v3 priv`],
  });

  if (state.snmpUsers.some((entry) => entry.user === user)) {
    plan.notes.push({ code: "snmp-user-exists", user });
    return;
  }
  const typed = (auth: string, priv: string) =>
    `snmp-server user ${user} ${SNMP_GROUP} v3 auth sha ${auth} priv aes 128 ${priv}`;
  plan.changes.push({
    section: "snmp",
    shown: [typed(HIDDEN, HIDDEN)],
    commands: [typed(authKey, privKey)],
    undo: [`no snmp-server user ${user} ${SNMP_GROUP} v3`],
    expect: [{ kind: "snmp-user", user }],
  });
}

/*===== The vty Lines =====*/
/**
 * An access class on the vty lines is a second list the monitor's SSH must pass. Whichever list the lines name is read
 * and checked against `MONITOR_ADDRESS`. Nothing is added to it: the monitor read it over SSH, so the list already lets
 * its session in. A list that turns `MONITOR_ADDRESS` away means the setting is wrong, not the list. When `show users`
 * told where the session comes from, the mismatch note already says so, and only what lets the monitor in is listed.
 */
function planVtyAccess({ plan, state, settings }: { plan: SetupPlan; state: SwitchState; settings: SetupSettings }) {
  const sourceKnown = state.sessionSource !== null;
  for (const name of vtyAccessClasses(state.config)) {
    const list = state.vtyAccessLists.find((entry) => entry.name === name)?.list ?? null;
    const verdict = list ? vtyVerdict({ list, monitor: settings.monitor, self: settings.self }) : null;
    if (verdict?.kind === "permit") {
      plan.present.push({ section: "access", line: `access-class ${name} / ${verdict.seq} ${verdict.text}` });
    } else if (sourceKnown) {
      // The session got through: the mismatch note (or nothing, when the addresses agree) covers it.
    } else if (!verdict) {
      plan.notes.push({ code: "vty-access-class-missing", name });
    } else if (verdict.kind === "deny") {
      plan.notes.push({ code: "vty-access-class-denies", name, monitor: settings.monitor });
    } else {
      plan.notes.push({ code: "vty-access-class", name });
    }
  }
}

type VtyVerdict = { kind: "permit"; seq: number; text: string } | { kind: "deny" } | { kind: "unsure" };

/**
 * What the list does to the monitor's SSH: the first entry that may match decides, and a list that ends without one
 * denies (IOS's implicit `deny any`). An entry that only might match (a time-range, a port range) leaves it unsure.
 */
function vtyVerdict({ list, monitor, self }: { list: AccessList; monitor: string; self: string }): VtyVerdict {
  const rule: Rule = { protocol: "tcp", source: monitor, destination: self, port: 22 };
  for (const entry of list.entries) {
    if (list.kind === "standard") {
      const ace = parseStandardEntry(entry.text);
      if (!ace) return { kind: "unsure" };
      if (!holds(ace.source, monitor)) continue;
      return ace.action === "permit" ? { kind: "permit", seq: entry.seq, text: entry.text } : { kind: "deny" };
    }
    const ace = parseEntry(entry.text);
    if (!ace || !mayMatch(ace, rule)) continue;
    if (covers(ace, rule)) return { kind: "permit", seq: entry.seq, text: entry.text };
    const surely = !ace.timeRange && !ace.sourcePort && !ace.extra && ace.port !== "other";
    return ace.action === "deny" && surely ? { kind: "deny" } : { kind: "unsure" };
  }
  return { kind: "deny" };
}

/**
 * A standard list's entry, as `show ip access-lists` prints it (`permit 10.0.0.0, wildcard bits 0.0.0.255`,
 * `permit 10.0.0.5`, `deny any`) or as the config holds it (`permit host 10.0.0.5`, `permit 10.0.0.0 0.0.0.255`).
 * A trailing `log` doesn't change what it matches. Null for anything else.
 */
function parseStandardEntry(text: string): { action: "permit" | "deny"; source: Address } | null {
  const words = text.replace(", wildcard bits ", " ").split(" ");
  if (words.at(-1) === "log") words.pop();
  const [action, ...rest] = words;
  if (action !== "permit" && action !== "deny") return null;
  if (rest.length === 1 && rest[0] === "any") return { action, source: { kind: "any" } };
  if (rest.length === 1 && IPV4.test(rest[0])) return { action, source: { kind: "host", ip: rest[0] } };
  if (rest.length === 2 && rest[0] === "host" && IPV4.test(rest[1])) {
    return { action, source: { kind: "host", ip: rest[1] } };
  }
  if (rest.length === 2 && IPV4.test(rest[0]) && IPV4.test(rest[1])) {
    return { action, source: { kind: "wildcard", ip: rest[0], wildcard: rest[1] } };
  }
  return null;
}

/*===== Checking =====*/
/** The lines under a path of section headers; the whole config's top level for an empty path. */
function linesAt({ config, path }: { config: string; path: string[] }): string[] | null {
  let lines = config.split("\n");
  for (const header of path) {
    const body = sectionLines({ config: lines.join("\n"), header });
    if (!body) return null;
    lines = body;
  }
  return path.length === 0 ? topLines(config) : lines;
}

/** The expectations a running-config (and SNMP user list) doesn't meet. */
export function unmetExpectations({
  expect,
  config,
  snmpUsers,
}: {
  expect: Expectation[];
  config: string;
  snmpUsers: SnmpUser[];
}): Expectation[] {
  return expect.filter((expectation) => {
    if (expectation.kind === "snmp-user") return !snmpUsers.some((entry) => entry.user === expectation.user);
    const lines = linesAt({ config, path: expectation.path }) ?? [];
    const found = lines.some(
      (line) => line === expectation.line || (expectation.prefix && line.startsWith(`${expectation.line} `)),
    );
    return found !== expectation.present;
  });
}
