import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { hideCommandSecrets, parseSyslogLine, syslogFact } from "#/collector/syslog-parse";
import { createConfigSessions, createSequenceTracker, GAP_SETTLE_MS } from "#/collector/syslog-tracking";

/*===== Fixtures =====*/
// Real lines from s_111, captured over syslog on 2026-11-16 (PLAN.md 3.2).
const captured = readFileSync("field-data/syslog/s_111_2960g-2026-11-16.jsonl", "utf8")
  .trim()
  .split("\n")
  .map((line) => (JSON.parse(line) as { raw: string }).raw);

const facts = captured.map((raw) => syslogFact(parseSyslogLine(raw)));
const factOf = (line: string) => syslogFact(parseSyslogLine(line));

/** A config-change line (CFGLOG) as a switch sends it. */
const line = (command: string) =>
  `<189>12: 000012: Nov 16 23:57:01.120 Tehran: %PARSER-5-CFGLOG_LOGGEDCMD: User:admin  logged command:${command} `;

describe("hideCommandSecrets", () => {
  it("hides the passwords and keys a typed command carries, and nothing else", () => {
    expect(hideCommandSecrets(line("username nmon privilege 15 secret y-fURnRbGFh5N0Ko"))).toBe(
      line("username nmon privilege 15 secret *****"),
    );
    expect(hideCommandSecrets(line("snmp-server user nmon MON v3 auth sha a-key-1 priv aes 128 p-key-2"))).toBe(
      line("snmp-server user nmon MON v3 auth sha ***** priv aes 128 *****"),
    );
    expect(hideCommandSecrets(line("snmp-server community Public1 RW"))).toBe(line("snmp-server community ***** RW"));
    expect(hideCommandSecrets(line("logging host 192.168.94.253"))).toBe(line("logging host 192.168.94.253"));
    // Not a typed command: as it came.
    const login = "<189>13: %SEC_LOGIN-5-LOGIN_SUCCESS: Login Success [user: admin] [Source: 10.0.0.1] [localport: 22]";
    expect(hideCommandSecrets(login)).toBe(login);
  });
});

describe("parseSyslogLine", () => {
  it("reads the tag, the sequence number and the device time of a real line", () => {
    expect(
      parseSyslogLine(
        "<189>11978: 011974: *Mar 13 02:18:55.185 Tehran: %SYS-5-CONFIG_I: Configured from console by nmon-dev on vty0 (192.168.94.254)",
      ),
    ).toEqual({
      severity: 5,
      facility: "SYS",
      mnemonic: "CONFIG_I",
      seq: 11974,
      deviceTime: "*Mar 13 02:18:55.185 Tehran",
      text: "Configured from console by nmon-dev on vty0 (192.168.94.254)",
    });
  });

  it("numbers every captured line in order", () => {
    const seqs = captured.map((raw) => parseSyslogLine(raw).seq);
    expect(seqs).toEqual(seqs.map((_, index) => 11966 + index));
  });
});

describe("syslogFact", () => {
  it("reads logins, failures and config sessions from the capture", () => {
    expect(facts).toContainEqual({ type: "login_success", user: "nmon-dev", ip: "192.168.94.254" });
    expect(facts).toContainEqual({
      type: "login_failed",
      user: "nmon-dev",
      ip: "192.168.94.254",
      reason: "Login Authentication Failed",
    });
    // The double space after the user and the trailing space after the command are trimmed.
    expect(facts).toContainEqual({ type: "config_command", user: "nmon-dev", command: "no shutdown" });
    expect(facts).toContainEqual({ type: "config_changed", user: "nmon-dev", ip: "192.168.94.254", via: "vty0" });
    // LOGGINGHOST_STARTSTOP is stored, not an event.
    expect(facts.filter((fact) => fact === null)).toHaveLength(1);
  });

  it("makes port events from LINK only, in the short port name", () => {
    expect(
      factOf(
        "<187>12: 000012: *Mar 13 02:30:01 Tehran: %LINK-3-UPDOWN: Interface GigabitEthernet0/3, changed state to down",
      ),
    ).toEqual({
      type: "port_down",
      port: "Gi0/3",
      admin: false,
    });
    expect(
      factOf(
        "<189>13: 000013: *Mar 13 02:30:01 Tehran: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/3, changed state to down",
      ),
    ).toBeNull();
  });
});

/*===== Grouping and Gaps =====*/
describe("config sessions", () => {
  it("gives the captured session's commands to its CONFIG_I", () => {
    const sessions = createConfigSessions();
    const at = new Date();
    const closed: string[][] = [];
    for (const fact of facts) {
      if (fact?.type === "config_command") sessions.add({ source: "s", user: fact.user, command: fact.command, at });
      if (fact?.type === "config_changed") closed.push(sessions.close({ source: "s", user: fact.user }));
    }
    expect(closed).toEqual([
      ["notify syslog contenttype plaintext", "hidekeys"],
      ["interface GigabitEthernet0/22", "shutdown", "no shutdown"],
      ["interface GigabitEthernet0/20", "shutdown", "no shutdown"],
    ]);
  });
});

describe("sequence tracker", () => {
  it("reports a gap only once it stays missing, and not one a late message filled", () => {
    const tracker = createSequenceTracker();
    const t0 = new Date(0);
    for (const seq of [10, 11, 13, 16]) tracker.see({ source: "s", seq, at: t0 });
    // 12 arrives late; 14 and 15 never do.
    tracker.see({ source: "s", seq: 12, at: t0 });
    expect(tracker.due(new Date(GAP_SETTLE_MS - 1))).toEqual([]);
    expect(tracker.due(new Date(GAP_SETTLE_MS))).toEqual([{ source: "s", from: 14, to: 15 }]);
    expect(tracker.due(new Date(GAP_SETTLE_MS * 2))).toEqual([]);
  });

  it("starts over after a reload instead of reporting the drop", () => {
    const tracker = createSequenceTracker();
    const t0 = new Date(0);
    for (const seq of [5000, 5001, 1, 2]) tracker.see({ source: "s", seq, at: t0 });
    expect(tracker.due(new Date(GAP_SETTLE_MS))).toEqual([]);
  });
});
