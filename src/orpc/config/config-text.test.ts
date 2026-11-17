import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { diffConfigs, looksLikeConfig, maskSecrets, normalizeConfig } from "#/orpc/config/config-text";

/*===== Config Text =====*/
// On a real (redacted) switch config: two reads of an unchanged config compare equal, secrets never reach the page,
// and a diff counts what changed.

const saved = readFileSync("field-data/configs/s_013_2960g-confg.redacted.txt", "utf8");

/** The config as `show running-config` prints it over SSH: CRLF, the size header and the stamps that move. */
function asShowRun({ config, bytes, clockPeriod }: { config: string; bytes: number; clockPeriod: number }): string {
  const body = config
    .replace(/\n! NVRAM config last updated at [^\n]*/, "")
    .replace("\nntp server", `\nntp clock-period ${clockPeriod}\nntp server`);
  return `\r\nBuilding configuration...\r\n\r\nCurrent configuration : ${bytes} bytes\r\n${body.replaceAll("\n", "\r\n")}`;
}

/** Stands in for the keyed hash: the value's last two characters, so a test can see which value a mask hides. */
const fingerprint = (value: string) => value.slice(-2);

describe("normalizeConfig", () => {
  it("reads two fetches of an unchanged config as the same text", () => {
    const first = normalizeConfig(asShowRun({ config: saved, bytes: 12_001, clockPeriod: 36_028_960 }));
    const second = normalizeConfig(
      asShowRun({
        config: saved.replace("at 14:24:31 Tehran Tue Nov 22 2022", "at 09:10:00 Tehran Sun Nov 16 2026"),
        bytes: 12_002,
        clockPeriod: 36_029_001,
      }),
    );
    expect(second).toBe(first);
    expect(first.startsWith("version 15.0\n")).toBe(true);
    expect(first.endsWith("\nend")).toBe(true);
    expect(looksLikeConfig(first)).toBe(true);
  });

  it("doesn't take a partial or refused read for a config", () => {
    expect(looksLikeConfig(normalizeConfig("% Invalid input detected at '^' marker.\r\n"))).toBe(false);
    expect(looksLikeConfig(normalizeConfig(saved.slice(0, 2000)))).toBe(false);
  });
});

describe("maskSecrets", () => {
  it("hides passwords and the community, keeps a changed one visible as a change", () => {
    const config = [
      "enable secret 5 $1$abcd$Q0vZ1x2y3z",
      "username admin privilege 15 password 7 0822455D0A16",
      "snmp-server community Publ1cRW RW",
      " description key server room",
      "hostname s_013_2960g",
    ].join("\n");
    const masked = maskSecrets({ text: config, fingerprint });
    expect(masked).not.toMatch(/Q0vZ1x2y3z|0822455D0A16|Publ1cRW/);
    expect(masked).toContain("username admin privilege 15 password 7 <hidden:16>");
    expect(masked).toContain("snmp-server community <hidden:RW> RW");
    expect(masked).toContain(" description key server room");

    const changed = maskSecrets({ text: config.replace("0822455D0A16", "0822455D0A99"), fingerprint });
    expect(diffConfigs({ older: masked, newer: changed })).toMatchObject({ added: 1, removed: 1 });
  });
});

describe("diffConfigs", () => {
  it("names the block a change is in when its header is folded away", () => {
    const older = [
      "hostname a",
      "!",
      "ip access-list extended web",
      ...Array.from({ length: 6 }, (_, i) => ` permit tcp any host 10.0.0.${i} eq 443`),
      "!",
      "end",
    ].join("\n");
    const newer = older.replace(" permit tcp any host 10.0.0.5 eq 443", " deny ip any any");
    const diff = diffConfigs({ older, newer });
    expect(diff.hunks).toEqual([expect.objectContaining({ skipped: 5, section: "ip access-list extended web" })]);
    expect(diff.trailing).toBe(0);
  });

  it("counts the lines a change added and removed, with context around it", () => {
    const older = normalizeConfig(saved);
    const newer = older
      .replace(" description Magazine\n", " description Room-205\n")
      .replace("interface GigabitEthernet0/2\n", "interface GigabitEthernet0/2\n shutdown\n");
    const diff = diffConfigs({ older, newer });
    expect(diff).toMatchObject({ added: 2, removed: 1 });
    // The two edits are eight lines apart: two hunks of three lines' context each.
    expect(diff.hunks).toHaveLength(2);
    const texts = diff.hunks.flatMap((hunk) => hunk.lines.map((line) => `${line.kind} ${line.text}`));
    expect(texts).toContain("removed  description Magazine");
    expect(texts).toContain("added  description Room-205");
    expect(texts).toContain("added  shutdown");
    // Each change sits under an interface the hunk shows: no block to name.
    expect(diff.hunks.map((hunk) => hunk.section)).toEqual([null, null]);
    expect(diffConfigs({ older, newer: older }).hunks).toEqual([]);
  });
});
