import { FoldVerticalIcon } from "lucide-react";
import { Fragment } from "react";

import { formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { ConfigDiffLine, ConfigDiffResult } from "#/orpc/config/contract";
import { m } from "#/paraglide/messages";

/*===== Diff =====*/
// Two versions of a config, line by line in the switch's own left-to-right text: removed lines on red, added on green,
// each with its number in the older and the newer version. Runs of unchanged lines between changes are folded into a
// marker, unless the whole file was asked for; the marker says how many, and names the block the next change is in
// when its header was folded (`interface GigabitEthernet0/5`), since an indented ` shutdown` alone says nothing.

const LINE_LOOK: Record<ConfigDiffLine["kind"], { row: string; sign: string; sr: () => string }> = {
  same: { row: "", sign: " ", sr: () => "" },
  added: { row: "bg-success-surface", sign: "+", sr: m.configs_line_added },
  removed: { row: "bg-destructive-surface", sign: "−", sr: m.configs_line_removed },
};

const SIGN_CLASSES: Record<ConfigDiffLine["kind"], string> = {
  same: "",
  added: "font-semibold text-success",
  removed: "font-semibold text-destructive",
};

/** The fold between hunks: how many lines it hides, and the block the next hunk changes. */
function Fold({ count, section }: { count: number; section?: string | null }) {
  return (
    <tr className="border-y bg-muted/60 text-muted-foreground">
      <td colSpan={3} className="px-2 py-1 text-center select-none">
        <FoldVerticalIcon aria-hidden className="inline size-3.5" />
      </td>
      <td className="py-1 pe-3">
        <span className="flex flex-wrap items-baseline gap-x-4">
          {/* The reader's words in the switch's left-to-right line. */}
          <bdi className="font-sans">{m.configs_lines_folded({ count })}</bdi>
          {section && <span className="font-medium whitespace-pre text-foreground">{section}</span>}
        </span>
      </td>
    </tr>
  );
}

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
              {hunk.skipped > 0 && <Fold count={hunk.skipped} section={hunk.section} />}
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
                    <td className={cn("w-px ps-1 pe-1.5 whitespace-nowrap select-none", SIGN_CLASSES[line.kind])}>
                      <span aria-hidden>{look.sign}</span>
                      {line.kind !== "same" && <span className="sr-only">{look.sr()}</span>}
                    </td>
                    <td className="pe-3 whitespace-pre">{line.text}</td>
                  </tr>
                );
              })}
            </Fragment>
          ))}
          {diff.trailing > 0 && <Fold count={diff.trailing} />}
        </tbody>
      </table>
    </div>
  );
}
