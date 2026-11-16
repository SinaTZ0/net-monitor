import { Fragment } from "react";

import { formatNumber } from "#/lib/locale";
import type { ConfigDiffLine, ConfigDiffResult } from "#/orpc/config/contract";
import { m } from "#/paraglide/messages";

/*===== Diff =====*/
// Two versions of a config, line by line in the switch's own left-to-right text: removed lines on red, added on green,
// each with its number in the older and the newer version. Runs of unchanged lines between changes are folded into a
// marker, unless the whole file was asked for.

const LINE_LOOK: Record<ConfigDiffLine["kind"], { row: string; sign: string; sr: () => string }> = {
  same: { row: "", sign: " ", sr: () => "" },
  added: { row: "bg-success-surface", sign: "+", sr: m.configs_line_added },
  removed: { row: "bg-destructive-surface", sign: "−", sr: m.configs_line_removed },
};

export function DiffView({ diff }: { diff: ConfigDiffResult }) {
  if (diff.from && diff.hunks.length === 0) {
    return (
      <p className="rounded-lg border border-dashed bg-grid p-6 text-body-sm text-muted-foreground">
        {m.configs_same()}
      </p>
    );
  }
  return (
    <div dir="ltr" className="relative overflow-x-auto rounded-lg bg-card shadow-sm ring-1 ring-border">
      <table className="w-full font-mono text-caption">
        <caption className="sr-only">{m.configs_diff_caption()}</caption>
        <tbody>
          {diff.hunks.map((hunk, index) => (
            <Fragment key={hunk.lines[0]?.oldNo ?? hunk.lines[0]?.newNo ?? index}>
              {index > 0 && (
                <tr className="border-y bg-muted/50 text-muted-foreground">
                  <td colSpan={4} className="px-3 py-0.5 text-center">
                    <span aria-hidden>⋯</span>
                    <span className="sr-only">{m.configs_lines_folded()}</span>
                  </td>
                </tr>
              )}
              {hunk.lines.map((line) => {
                const look = LINE_LOOK[line.kind];
                return (
                  <tr key={`${line.oldNo ?? ""}-${line.newNo ?? ""}`} className={look.row}>
                    <td className="w-px px-2 text-end whitespace-nowrap text-muted-foreground select-none">
                      {line.oldNo === null ? "" : formatNumber(line.oldNo, { useGrouping: false })}
                    </td>
                    <td className="w-px px-2 text-end whitespace-nowrap text-muted-foreground select-none">
                      {line.newNo === null ? "" : formatNumber(line.newNo, { useGrouping: false })}
                    </td>
                    <td className="w-px ps-1 whitespace-nowrap select-none">
                      <span aria-hidden>{look.sign}</span>
                      {line.kind !== "same" && <span className="sr-only">{look.sr()}</span>}
                    </td>
                    <td className="pe-3 whitespace-pre">{line.text}</td>
                  </tr>
                );
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
