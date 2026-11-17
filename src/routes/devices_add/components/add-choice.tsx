import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";

import { DEVICE_KIND_ICON } from "#/components/shared/device-icon/device-icon";
import { m } from "#/paraglide/messages";
import type { AddType } from "#/routes/devices_add/search-params";

/*===== Choice =====*/
// What is being added: a switch goes through the staged flow, an access point or another device takes one short form.

const CHOICES: Array<{ type: AddType; title: () => string; description: () => string }> = [
  { type: "switch", title: m.add_choice_switch, description: m.add_choice_switch_hint },
  { type: "ap", title: m.add_choice_ap, description: m.add_choice_ap_hint },
  { type: "other", title: m.add_choice_other, description: m.add_choice_other_hint },
];

export function AddChoice() {
  return (
    <nav aria-label={m.add_choice_label()}>
      <ul className="flex flex-col gap-3">
        {CHOICES.map((choice) => {
          const Icon = DEVICE_KIND_ICON[choice.type];
          return (
            <li key={choice.type}>
              <Link
                from="/devices/add"
                to="/devices/add"
                search={(prev) => ({ ...prev, type: choice.type })}
                className="group flex items-center gap-4 rounded-lg border border-border bg-card px-4 py-4 outline-none hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
              >
                <Icon aria-hidden className="size-6 shrink-0 text-brand-text" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium text-foreground">{choice.title()}</span>
                  <span className="text-body-sm text-muted-foreground">{choice.description()}</span>
                </span>
                <ChevronLeftIcon aria-hidden className="size-5 shrink-0 text-muted-foreground ltr:rotate-180" />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
