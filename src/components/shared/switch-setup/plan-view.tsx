import { Link } from "@tanstack/react-router";
import { CheckIcon, PlayIcon } from "lucide-react";
import { useId } from "react";

import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Field, FieldContent, FieldDescription, FieldLabel } from "#/components/primitive/field/field";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { Switch } from "#/components/primitive/switch/switch";
import { SetupPlanLines, SetupPlanNotes, planLineCount } from "#/components/shared/setup-plan/setup-plan";
import { formatNumber } from "#/lib/locale";
import type { SetupPrepared } from "#/orpc/setup/contract";
import { m } from "#/paraglide/messages";

/*===== Plan =====*/
// Step 1: what the switch is, the backup just taken, and the lines the setup would type (`SetupPlanLines`).
// Turning the clock option over reads the switch again: the plan applying checks against is the one shown.

export function PlanView({
  deviceId,
  prepared,
  ntpServer,
  clock,
  disabled,
  applying,
  onClockChange,
  onApply,
}: {
  deviceId: number;
  prepared: SetupPrepared;
  ntpServer: string;
  clock: boolean;
  disabled: boolean;
  applying: boolean;
  onClockChange: (clock: boolean) => void;
  onApply: () => void;
}) {
  const id = useId();
  const { facts, plan, backup, hostKey } = prepared;
  const lineCount = planLineCount(plan);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.setup_step_plan()}</CardTitle>
        <CardDescription>
          {lineCount > 0 ? m.setup_plan_intro({ count: formatNumber(lineCount) }) : m.setup_plan_nothing()}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-5">
          {/*------ The Switch ------*/}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-body-sm md:grid-cols-4">
            {[
              { term: m.setup_fact_hostname(), value: facts.hostname },
              { term: m.device_field_model(), value: facts.model },
              { term: m.setup_fact_os(), value: facts.osVersion },
              { term: m.setup_fact_serial(), value: facts.serial },
            ].map((entry) => (
              <div key={entry.term} className="flex flex-col gap-0.5">
                <dt className="text-caption text-muted-foreground">{entry.term}</dt>
                <dd>
                  <bdi dir="ltr" className="font-mono">
                    {entry.value ?? "—"}
                  </bdi>
                </dd>
              </div>
            ))}
          </dl>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm">
            <CheckIcon aria-hidden className="size-4 shrink-0 text-success" />
            {backup.stored ? m.setup_backup_stored() : m.setup_backup_unchanged()}
            <Link
              to="/configs/$deviceId"
              params={{ deviceId: String(deviceId) }}
              search={{ to: backup.versionId }}
              className="rounded-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
            >
              {m.setup_backup_open()}
            </Link>
          </p>
          {hostKey && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body-sm text-muted-foreground">
              {m.configs_host_key_label()}
              <bdi dir="ltr" className="font-mono text-caption break-all">
                {hostKey}
              </bdi>
            </p>
          )}

          <SetupPlanNotes notes={plan.notes} />
          <SetupPlanLines plan={plan} />

          <Field orientation="horizontal">
            <Switch
              id={`${id}-clock`}
              checked={clock}
              disabled={disabled}
              onCheckedChange={onClockChange}
              aria-describedby={`${id}-clock-hint`}
            />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-clock`}>{m.setup_clock()}</FieldLabel>
              <FieldDescription id={`${id}-clock-hint`}>
                {m.setup_clock_hint({ server: ntpServer || "—" })}
              </FieldDescription>
            </FieldContent>
          </Field>

          <div>
            <Button variant="highlight" disabled={disabled} onClick={onApply}>
              {applying ? <Spinner data-icon="inline-start" /> : <PlayIcon data-icon="inline-start" />}
              {lineCount > 0 ? m.setup_apply({ count: formatNumber(lineCount) }) : m.setup_apply_nothing()}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
