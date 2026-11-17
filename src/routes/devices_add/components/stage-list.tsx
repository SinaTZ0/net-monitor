import { CheckIcon } from "lucide-react";

import { formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import { m } from "#/paraglide/messages";

/*===== Stage List =====*/
// The switch flow's four stages, the current one marked: where the admin is, and that an unfinished switch picks up at
// the stage it stopped at.

export const SWITCH_STAGES = ["address", "kind", "setup", "check"] as const;
export type SwitchStage = (typeof SWITCH_STAGES)[number];

const STAGE_LABEL: Record<SwitchStage, () => string> = {
  address: m.add_stage_address,
  kind: m.add_stage_kind,
  setup: m.add_stage_setup,
  check: m.add_stage_check,
};

export function StageList({ current }: { current: SwitchStage }) {
  const at = SWITCH_STAGES.indexOf(current);
  return (
    <ol aria-label={m.add_stages_label()} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {SWITCH_STAGES.map((stage, index) => {
        const done = index < at;
        const now = index === at;
        return (
          <li
            key={stage}
            aria-current={now ? "step" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-md border px-3 py-2 text-body-sm",
              now ? "border-primary bg-accent text-foreground" : "border-border text-muted-foreground",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full text-caption tabular-nums",
                done ? "bg-success-surface text-success" : now ? "bg-primary text-primary-foreground" : "bg-muted",
              )}
            >
              {done ? <CheckIcon className="size-3.5" /> : formatNumber(index + 1)}
            </span>
            <span>{STAGE_LABEL[stage]()}</span>
            {done && <span className="sr-only">{m.add_stage_done()}</span>}
          </li>
        );
      })}
    </ol>
  );
}
