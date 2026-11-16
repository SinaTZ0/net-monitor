import { Link } from "@tanstack/react-router";
import { CheckIcon, InfoIcon, PlayIcon, TriangleAlertIcon } from "lucide-react";

import { Alert, AlertDescription } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { formatNumber } from "#/lib/locale";
import { SETUP_SECTIONS } from "#/orpc/setup/plan";
import type { SetupSection } from "#/orpc/setup/plan";
import type { SetupPrepared } from "#/orpc/setup/contract";
import { m } from "#/paraglide/messages";

/*===== Plan =====*/
// Step 2: what the switch is, the backup just taken, and the lines the setup would type, by section, as the switch
// will show them (secrets hidden). What the switch already has is listed too, so the admin sees it was checked.

const SECTION_LABEL: Record<SetupSection, () => string> = {
  access: m.setup_section_access,
  time: m.setup_section_time,
  logging: m.setup_section_logging,
  logins: m.setup_section_logins,
  archive: m.setup_section_archive,
  snmp: m.setup_section_snmp,
  account: m.setup_section_account,
};

export function PlanView({
  deviceId,
  prepared,
  disabled,
  applying,
  onApply,
}: {
  deviceId: number;
  prepared: SetupPrepared;
  disabled: boolean;
  applying: boolean;
  onApply: () => void;
}) {
  const { facts, plan, backup, hostKey } = prepared;
  const lineCount = plan.changes.reduce((total, change) => total + change.shown.length, 0);
  const warnings = plan.notes.filter((note) => note.level === "warning");
  const infos = plan.notes.filter((note) => note.level === "info");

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
              className="rounded-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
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

          {/*------ Notes ------*/}
          {warnings.length > 0 && (
            <Alert variant="warning">
              <TriangleAlertIcon />
              <AlertDescription>
                <ul className="flex list-disc flex-col gap-1 ps-4">
                  {warnings.map((note) => (
                    <li key={note.text}>{note.text}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
          {infos.length > 0 && (
            <Alert variant="info">
              <InfoIcon />
              <AlertDescription>
                <ul className="flex list-disc flex-col gap-1 ps-4">
                  {infos.map((note) => (
                    <li key={note.text}>{note.text}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          {/*------ Lines to Add ------*/}
          {SETUP_SECTIONS.map((section) => {
            const changes = plan.changes.filter((change) => change.section === section);
            if (changes.length === 0) return null;
            return (
              <section key={section} aria-labelledby={`setup-section-${section}`} className="flex flex-col gap-2">
                <h3 id={`setup-section-${section}`} className="text-h4">
                  {SECTION_LABEL[section]()}
                </h3>
                <pre
                  dir="ltr"
                  className="overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-caption leading-relaxed text-foreground"
                >
                  {changes.flatMap((change) => change.shown).join("\n")}
                </pre>
              </section>
            );
          })}

          {/*------ Already There ------*/}
          {plan.present.length > 0 && (
            <details>
              <summary className="w-fit cursor-pointer rounded-sm text-body-sm text-muted-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring">
                {m.setup_present({ count: formatNumber(plan.present.length) })}
              </summary>
              <ul className="mt-2 flex flex-col gap-1 text-body-sm">
                {plan.present.map((entry) => (
                  <li key={`${entry.section}:${entry.line}`} className="flex flex-wrap gap-x-2">
                    <span className="text-muted-foreground">{SECTION_LABEL[entry.section]()}</span>
                    <bdi dir="ltr" className="font-mono text-caption">
                      {entry.line}
                    </bdi>
                  </li>
                ))}
              </ul>
            </details>
          )}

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
