import { CheckIcon, MinusIcon } from "lucide-react";

import { m } from "#/paraglide/messages";

/*===== Setup Settings =====*/
// What the server's environment gives the setup page (PLAN.md 3.10): the address the switches are told to let in and
// send syslog to, the time source, and whether the monitor's SNMP user and switch account can be given. On the list of
// waiting devices and on each device's setup.

type Settings = { monitor: string; ntpServer: string; snmp: boolean; account: boolean };

/** Whether a setting is there, with a mark beside the word. */
const ready = (on: boolean) =>
  on ? (
    <span className="inline-flex items-center gap-1 text-success">
      <CheckIcon aria-hidden className="size-4" />
      {m.setup_settings_ready()}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <MinusIcon aria-hidden className="size-4" />
      {m.setup_settings_missing()}
    </span>
  );

export function SetupSettingsSummary({ settings }: { settings: Settings }) {
  const address = (value: string) =>
    value ? (
      <bdi dir="ltr" className="font-mono tabular-nums">
        {value}
      </bdi>
    ) : (
      ready(false)
    );

  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg bg-card p-4 text-body-sm shadow-sm ring-1 ring-border md:grid-cols-4">
      {[
        { term: m.setup_settings_monitor(), value: address(settings.monitor) },
        { term: m.setup_settings_ntp(), value: address(settings.ntpServer) },
        { term: m.setup_settings_snmp(), value: ready(settings.snmp) },
        { term: m.setup_settings_account(), value: ready(settings.account) },
      ].map((entry) => (
        <div key={entry.term} className="flex flex-col gap-0.5">
          <dt className="text-caption text-muted-foreground">{entry.term}</dt>
          <dd className="text-foreground">{entry.value}</dd>
        </div>
      ))}
    </dl>
  );
}
