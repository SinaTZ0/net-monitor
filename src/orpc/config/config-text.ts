import { diffArrays } from "diff";

/*===== Config Text =====*/
// What the archive does to a fetched running-config before it compares, stores and shows it (PLAN.md 3.5): drop the
// lines that change without anyone changing the config, hide the secrets for display, and diff two versions line by
// line. Pure, so it is tested on the real configs in `field-data/configs/`.

/*===== Normalization =====*/
/**
 * Lines IOS writes that differ between two reads of the same config: the size headers, the change and save stamps
 * (a `write memory` alone would make a new version), and the NTP drift correction, which moves on its own.
 */
const VOLATILE_LINES = [
  /^Building configuration\.\.\.$/,
  /^Current configuration ?: \d+ bytes$/,
  /^! Last configuration change at /,
  /^! NVRAM config last updated at /,
  /^! No configuration change since last restart/,
  /^ntp clock-period \d+$/,
  // `show startup-config`'s own header, so a saved config reads the same as the running one.
  /^Using \d+ out of \d+ bytes/,
];

/**
 * The config as stored and hashed: Unix line ends, no trailing spaces, the volatile lines dropped, and nothing before
 * the first line or after `end`.
 */
export function normalizeConfig(raw: string): string {
  const lines = raw
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => !VOLATILE_LINES.some((pattern) => pattern.test(line)));
  const last = lines.lastIndexOf("end");
  const kept = last === -1 ? lines : lines.slice(0, last + 1);
  while (kept.length > 0 && (kept[0] === "" || kept[0] === "!")) kept.shift();
  return kept.join("\n");
}

/**
 * Whether a command's output is a whole running-config: a user below level 15 gets only part of it (or an error)
 * from `show running-config`, which must not be stored as a change that removed most of the config.
 */
export function looksLikeConfig(normalized: string): boolean {
  const lines = normalized.split("\n");
  return lines.at(-1) === "end" && lines.some((line) => line.startsWith("hostname ") || line.startsWith("version "));
}

/*===== Secrets =====*/
// The switches keep reversible type-7 passwords and a plain SNMP community, so every archived config holds them
// (PLAN.md 8). Shown and downloaded, each value is replaced by a short fingerprint: a changed password still shows as a
// changed line, without the value. The fingerprint is keyed with a server secret, so it can't be checked against a
// guessed community offline.

/** A keyword whose next word (after an optional encryption type digit) is a secret. */
const SECRET_VALUE = /(?<=^|\s)(password|secret|key-string|key|community|md5)((?:\s+[0-9])?\s+)(\S+)/g;

/** Hides every secret value in the config; `fingerprint` gives the few characters that stand in for one. */
export function maskSecrets({ text, fingerprint }: { text: string; fingerprint: (value: string) => string }): string {
  return text
    .split("\n")
    .map((line) =>
      // A description is free text: "key" in it is a word, not a keyword.
      /^\s*description\s/.test(line)
        ? line
        : line.replaceAll(SECRET_VALUE, (_, keyword: string, gap: string, value: string) =>
            value === "<redacted>" ? `${keyword}${gap}${value}` : `${keyword}${gap}<hidden:${fingerprint(value)}>`,
          ),
    )
    .join("\n");
}

/*===== Diff =====*/
export type DiffLine = {
  kind: "same" | "added" | "removed";
  text: string;
  /** The line's number in the older version (null for an added line) and the newer one (null for a removed one). */
  oldNo: number | null;
  newNo: number | null;
};

/** A run of changed lines with the unchanged ones around them; consecutive runs that touch are one hunk. */
export type DiffHunk = { lines: DiffLine[] };

export type ConfigDiff = { added: number; removed: number; hunks: DiffHunk[] };

/** How many unchanged lines are kept around a change. */
export const DIFF_CONTEXT = 3;

/**
 * Lines added and removed from `older` to `newer`, as hunks with `context` unchanged lines around each change.
 * `context: Infinity` gives one hunk with the whole file. Identical texts give no hunks.
 */
export function diffConfigs({
  older,
  newer,
  context = DIFF_CONTEXT,
}: {
  older: string;
  newer: string;
  context?: number;
}): ConfigDiff {
  const all: DiffLine[] = [];
  let oldNo = 0;
  let newNo = 0;
  let added = 0;
  let removed = 0;
  for (const change of diffArrays(older.split("\n"), newer.split("\n"))) {
    for (const text of change.value) {
      if (change.added) {
        added += 1;
        all.push({ kind: "added", text, oldNo: null, newNo: ++newNo });
      } else if (change.removed) {
        removed += 1;
        all.push({ kind: "removed", text, oldNo: ++oldNo, newNo: null });
      } else {
        all.push({ kind: "same", text, oldNo: ++oldNo, newNo: ++newNo });
      }
    }
  }
  if (added + removed === 0 && context !== Infinity) return { added, removed, hunks: [] };
  if (context === Infinity) return { added, removed, hunks: [{ lines: all }] };

  /*------ Keep the Lines Near a Change ------*/
  const keep = all.map(() => false);
  all.forEach((line, index) => {
    if (line.kind === "same") return;
    for (let k = Math.max(0, index - context); k <= Math.min(all.length - 1, index + context); k++) keep[k] = true;
  });
  const hunks: DiffHunk[] = [];
  let current: DiffLine[] | null = null;
  all.forEach((line, index) => {
    if (!keep[index]) {
      current = null;
      return;
    }
    if (!current) {
      current = [];
      hunks.push({ lines: current });
    }
    current.push(line);
  });
  return { added, removed, hunks };
}

/** Lines added and removed, without the hunks (the version list's `+5 −2`). */
export function diffCounts({ older, newer }: { older: string; newer: string }): { added: number; removed: number } {
  const { added, removed } = diffConfigs({ older, newer, context: 0 });
  return { added, removed };
}
