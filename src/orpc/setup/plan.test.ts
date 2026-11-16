import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { normalizeConfig } from "#/orpc/config/config-text";
import { planSetup, unmetExpectations } from "#/orpc/setup/plan";
import type { SetupSettings, SwitchState } from "#/orpc/setup/plan";
import { parseAccessList, parseSnmpUsers } from "#/orpc/setup/switch-text";
import { SimConfigSession, emptyExtras, showAccessLists, showSnmpUsers } from "#/sim/ios-config";

/*===== Setup Plan =====*/
// On the real (redacted) s_013 config: the monitor's access-list lines go where they'd be matched, every line has an
// undo that puts the switch back, and a switch that got the plan needs nothing more.

const config = normalizeConfig(readFileSync("field-data/configs/s_013_2960g-confg.redacted.txt", "utf8"));
const MONITOR = "192.168.94.253";
const SELF = "192.168.0.21";

const settings: SetupSettings = {
  monitor: MONITOR,
  self: SELF,
  ntpServer: MONITOR,
  clock: true,
  snmp: { user: "nmon", authKey: "auth-key-123", privKey: "priv-key-456" },
  account: { user: "nmon", password: "Secret-pass1" },
};

/** The switch as the setup page reads it, from a config and what lies beside it. */
function stateOf({ text, extras = emptyExtras() }: { text: string; extras?: ReturnType<typeof emptyExtras> }) {
  const name = "ip_policy_access01";
  return {
    config: text,
    accessList: parseAccessList({ output: showAccessLists({ config: text, extras, name }), name }),
    snmpUsers: parseSnmpUsers(showSnmpUsers(extras)),
  } satisfies SwitchState;
}

/** Types commands the way the setup page does, into a simulated switch. */
function typeInto({
  text,
  extras,
  commands,
}: {
  text: string;
  extras: ReturnType<typeof emptyExtras>;
  commands: string[];
}) {
  const session = new SimConfigSession(text, extras);
  const refused = commands
    .map((command) => session.type(command))
    .filter((result) => result !== "end" && /^%/m.test(result.output));
  expect(refused).toEqual([]);
  return session.config;
}

describe("planSetup", () => {
  it("numbers the monitor's lines above the list's first line, and undoes them by number", () => {
    const plan = planSetup({ state: stateOf({ text: config }), settings });
    const access = plan.changes.filter((change) => change.section === "access");

    // SSH, ping, SNMP and NTP: the list's own NTP line only holds inside a time-range.
    expect(access.map((change) => change.shown[0])).toEqual([
      `1 permit tcp host ${MONITOR} host ${SELF} eq 22`,
      `2 permit icmp host ${MONITOR} host ${SELF} echo`,
      `3 permit udp host ${MONITOR} host ${SELF} eq snmp`,
      `4 permit udp host ${MONITOR} host ${SELF} eq ntp`,
    ]);
    expect(access[0].undo).toEqual(["ip access-list extended ip_policy_access01", "no 1", "exit"]);
  });

  it("leaves out what an admin host's lines already let in at every hour", () => {
    // 192.168.94.254 is an admin host: its UDP and ping lines have no time-range, its SSH line does.
    const admin = "192.168.94.254";
    const plan = planSetup({
      state: stateOf({ text: config }),
      settings: { ...settings, monitor: admin, ntpServer: admin },
    });
    const access = plan.changes.filter((change) => change.section === "access");

    expect(access.map((change) => change.shown[0])).toEqual([`1 permit tcp host ${admin} host ${SELF} eq 22`]);
  });

  it("goes before the first line that would deny the monitor when the top has no room", () => {
    const text = config.replace(
      /^ip access-list extended ip_policy_access01\n(?: .*\n)+/m,
      "ip access-list extended ip_policy_access01\n permit tcp host 192.168.0.101 any\n deny   ip any any\n",
    );
    const extras = emptyExtras();
    extras.aclSeqs = {
      "ip_policy_access01\npermit tcp host 192.168.0.101 any": 1,
      "ip_policy_access01\ndeny ip any any": 20,
    };
    const listed = stateOf({ text: text.replace("deny   ip any any", "deny ip any any"), extras });
    const plan = planSetup({ state: listed, settings: { ...settings, clock: false } });

    expect(plan.changes.filter((change) => change.section === "access").map((change) => change.shown[0])).toEqual([
      `2 permit tcp host ${MONITOR} host ${SELF} eq 22`,
      `3 permit icmp host ${MONITOR} host ${SELF} echo`,
      `4 permit udp host ${MONITOR} host ${SELF} eq snmp`,
    ]);
  });

  it("needs nothing more once applied, and its undo puts every line back", () => {
    const extras = emptyExtras();
    const plan = planSetup({ state: stateOf({ text: config }), settings });
    const applied = typeInto({ text: config, extras, commands: plan.changes.flatMap((change) => change.commands) });

    // Every line is where the check looks for it, and a second read plans nothing.
    const after = stateOf({ text: applied, extras });
    for (const change of plan.changes) {
      expect(unmetExpectations({ expect: change.expect, config: applied, snmpUsers: after.snmpUsers })).toEqual([]);
    }
    expect(planSetup({ state: after, settings }).changes).toEqual([]);

    // Undone newest first: the same lines as before (summer time comes back, in another place).
    const undone = typeInto({
      text: applied,
      extras,
      commands: plan.changes.toReversed().flatMap((change) => change.undo),
    });
    expect(undone.split("\n").toSorted()).toEqual(config.split("\n").toSorted());
    expect(extras.snmpUsers).toEqual([]);
  });

  it("never shows a secret", () => {
    const plan = planSetup({ state: stateOf({ text: config }), settings });
    const shown = JSON.stringify(plan.changes.map((change) => [change.shown, change.undo]));

    expect(shown).not.toContain("auth-key-123");
    expect(shown).not.toContain("priv-key-456");
    expect(shown).not.toContain("Secret-pass1");
  });
});
