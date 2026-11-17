import { InfoIcon, TriangleAlertIcon } from "lucide-react";
import { useId } from "react";

import { Alert, AlertDescription } from "#/components/primitive/alert/alert";
import { SETUP_SECTION_LABEL as SECTION_LABEL } from "#/lib/device-labels";
import { formatNumber } from "#/lib/locale";
import type { SetupPlanView } from "#/orpc/setup/contract";
import { SETUP_SECTIONS } from "#/orpc/setup/plan";
import { m } from "#/paraglide/messages";

/*===== Setup Plan =====*/
// What a switch's setup would type (`setup.prepare`), by section, as the switch will show it (secrets hidden), with the
// notes about it and, folded away, what the switch already has, so the admin sees it was checked.

/** How many lines the plan types. */
export const planLineCount = (plan: SetupPlanView) =>
  plan.changes.reduce((total, change) => total + change.shown.length, 0);

/** The plan's warnings and infos, each kind in its own alert. */
export function SetupPlanNotes({ notes }: { notes: SetupPlanView["notes"] }) {
  const warnings = notes.filter((note) => note.level === "warning");
  const infos = notes.filter((note) => note.level === "info");

  return (
    <>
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
    </>
  );
}

/** The lines to add, by section, then those already there. */
export function SetupPlanLines({ plan }: { plan: SetupPlanView }) {
  const id = useId();

  return (
    <>
      {/*------ Lines to Add ------*/}
      {SETUP_SECTIONS.map((section) => {
        const changes = plan.changes.filter((change) => change.section === section);
        if (changes.length === 0) return null;
        return (
          <section key={section} aria-labelledby={`${id}-${section}`} className="flex flex-col gap-2">
            <h3 id={`${id}-${section}`} className="text-h4">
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
          <summary className="w-fit cursor-pointer rounded-sm text-body-sm text-muted-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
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
    </>
  );
}
