import type { ReactNode } from "react";

import { Kicker } from "#/components/shared/page-header/page-header";
import { cn } from "#/lib/utils";

/*===== Readout Strip =====*/

type Layout = "row" | "grid";

// `row`: one row from `md` up, like the reference's transport bar (BAR · BEAT, TEMPO, KEY), two columns on phones.
// `grid`: up to four columns, for a longer list of facts.
const LAYOUTS: Record<Layout, string> = {
  row: "grid-cols-2 md:auto-cols-fr md:grid-flow-col md:grid-cols-none",
  grid: "grid-cols-2 lg:grid-cols-4",
};

/**
 * A recessed strip of readouts, each cell a small label over a live value. The dividers are each cell's 1px outline
 * drawn into the 1px gap, so they follow however the cells wrap, an unfilled last row stays plain well, and the strip's
 * clipped edge hides the outer ones.
 */
export function ReadoutStrip({
  children,
  label,
  layout = "row",
}: {
  children: ReactNode;
  label?: string;
  layout?: Layout;
}) {
  return (
    <dl
      aria-label={label}
      className={cn("grid gap-px overflow-hidden rounded-lg bg-muted shadow-sm ring-1 ring-border", LAYOUTS[layout])}
    >
      {children}
    </dl>
  );
}

/*===== Readout =====*/

type Tone = "default" | "live" | "success" | "warning" | "destructive";

// `live` is the reference's mint readout, for the value the strip is about; status tones always travel with a word
// in `detail` or in the value itself.
const TONES: Record<Tone, string> = {
  default: "text-foreground",
  live: "text-brand-text",
  success: "text-success",
  warning: "text-warning",
  destructive: "text-destructive",
};

type ReadoutProps = {
  label: string;
  value: ReactNode;
  /** A short second line under the value («of 24», «20:29»). */
  detail?: ReactNode;
  tone?: Tone;
  /** An icon before the value, for a status that must not rest on colour alone. */
  icon?: ReactNode;
  /** `compact` for text values (a model, a version) that must wrap rather than be cut. */
  size?: "default" | "compact";
};

/** One cell of a `ReadoutStrip`. */
export function Readout({ label, value, detail, tone = "default", icon, size = "default" }: ReadoutProps) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 px-4 py-3 outline outline-border">
      <dt>
        <Kicker>{label}</Kicker>
      </dt>
      <dd
        className={cn(
          "flex items-center gap-1.5 tabular-nums",
          size === "default" ? "text-readout" : "text-body-sm font-medium",
          TONES[tone],
        )}
      >
        {icon}
        <span className={size === "default" ? "truncate" : "min-w-0 break-words"}>{value}</span>
      </dd>
      {detail && <dd className="truncate text-caption text-muted-foreground">{detail}</dd>}
    </div>
  );
}
