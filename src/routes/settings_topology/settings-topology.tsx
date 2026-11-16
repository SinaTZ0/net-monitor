import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CableIcon, CheckIcon, EyeOffIcon, HelpCircleIcon, PlusIcon, RotateCcwIcon, UnplugIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { toast } from "#/components/primitive/toast/toast";
import { AddDeviceSheet } from "#/components/shared/device-form/device-form";
import type { DeviceFormInitial } from "#/components/shared/device-form/device-form";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { describeApiFailure } from "#/lib/api-error";
import { formatDate, formatNumber } from "#/lib/locale";
import { cdpHostname } from "#/lib/port-names";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { TopologyFinding } from "#/orpc/topology/contract";
import { m } from "#/paraglide/messages";

/*===== Route =====*/
// The topology check (PLAN.md 3.9): where the switches' CDP disagrees with the links in the database. Nothing on the
// map changes until an admin accepts a difference here; one that is fine as it is (an IP phone) is ignored for good.

const driftQuery = () => orpc.topology.drift.queryOptions();

export const Route = createFileRoute("/_site-layout/_app-layout/_admin-layout/settings/topology")({
  loader: ({ context }) => context.queryClient.ensureQueryData(driftQuery()),
  head: (args) => pageMeta({ args, title: m.topology_title(), index: false }),
  component: TopologyPage,
});

/*===== Wording =====*/
const KIND: Record<TopologyFinding["kind"], { icon: LucideIcon; title: () => string }> = {
  port: { icon: CableIcon, title: m.topology_kind_port },
  missing_link: { icon: CableIcon, title: m.topology_kind_missing_link },
  unknown: { icon: HelpCircleIcon, title: m.topology_kind_unknown },
  silent: { icon: UnplugIcon, title: m.topology_kind_silent },
};

/** One sentence on what CDP says and what the database says. Also stored as the summary of an ignored one. */
function describe(finding: TopologyFinding): string {
  const device = `${finding.device.name} ${finding.localPort ?? ""}`.trim();
  const neighbor = finding.neighbor;
  switch (finding.kind) {
    case "port": {
      const change = finding.change?.kind === "move_port" ? finding.change : null;
      return m.topology_describe_port({
        device,
        peer: finding.peer?.name ?? "?",
        port: neighbor?.port ?? "?",
        owner: change?.device.name ?? finding.peer?.name ?? "?",
        from: change?.from ?? "?",
      });
    }
    case "missing_link":
      return m.topology_describe_missing_link({ device, peer: finding.peer?.name ?? "?", port: neighbor?.port ?? "?" });
    case "unknown":
      return m.topology_describe_unknown({
        device,
        neighbor: neighbor?.name ?? "?",
        details: [neighbor?.ip, neighbor?.platform, neighbor?.port].filter(Boolean).join(" · "),
      });
    case "silent":
      return m.topology_describe_silent({ device, peer: finding.peer?.name ?? "?" });
  }
}

function acceptLabel(finding: TopologyFinding): string | null {
  if (finding.change?.kind === "move_port") return m.topology_accept_port({ port: finding.change.to });
  if (finding.change?.kind === "add_link") return m.topology_accept_link();
  return null;
}

/**
 * The add form's start for an unknown neighbour: what CDP told about it, below the switch that sees it. CDP names a
 * model with its maker (`cisco WS-C2960-24TT-L`), and an access point's model starts with `AIR-`.
 */
function newDeviceFrom(finding: TopologyFinding): DeviceFormInitial {
  const neighbor = finding.neighbor;
  const platform = neighbor?.platform?.replace(/^cisco\s+/i, "") ?? "";
  return {
    // The name the topology check matches devices by, so the new one settles this difference.
    name: neighbor ? cdpHostname(neighbor.name) : "",
    mgmtIp: neighbor?.ip ?? "",
    model: platform,
    kind: /^AIR-/i.test(platform) ? "ap" : "switch",
    parentDeviceId: String(finding.device.id),
  };
}

/*===== Page =====*/
const failed = (error: unknown) =>
  toast.add({
    title: describeApiFailure({ error, fallback: m.topology_failed() }).message ?? m.topology_failed(),
    type: "error",
  });

function TopologyPage() {
  const { data } = useSuspenseQuery(driftQuery());
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.topology.key() });
  const accept = useMutation(
    orpc.topology.accept.mutationOptions({
      onSuccess: async () => {
        // The map draws the links: it changes too.
        await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: orpc.map.key() })]);
        toast.add({ title: m.topology_accepted(), type: "success" });
      },
      onError: failed,
    }),
  );
  const ignore = useMutation(orpc.topology.ignore.mutationOptions({ onSuccess: refresh, onError: failed }));
  const restore = useMutation(orpc.topology.restore.mutationOptions({ onSuccess: refresh, onError: failed }));
  const busy = accept.isPending || ignore.isPending || restore.isPending;
  const [adding, setAdding] = useState<DeviceFormInitial | null>(null);

  return (
    <section className="mx-auto flex max-w-site flex-col gap-6 px-4 py-10 sm:px-6">
      <PageHeader kicker={m.section_admin()} title={m.topology_title()} intro={m.topology_intro()}>
        <p className="text-caption text-muted-foreground">
          {data.readAt
            ? m.topology_read_at({ time: formatDate(data.readAt, { dateStyle: "medium", timeStyle: "short" }) })
            : m.topology_never_read()}
        </p>
      </PageHeader>

      {/*===== Differences =====*/}
      {data.findings.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-grid p-6 text-body text-muted-foreground">
          {m.topology_all_agree()}
        </p>
      ) : (
        <ul
          className="flex flex-col gap-3"
          aria-label={m.topology_findings({ count: formatNumber(data.findings.length) })}
        >
          {data.findings.map((finding) => {
            const { icon: Icon, title } = KIND[finding.kind];
            const label = acceptLabel(finding);
            const summary = describe(finding);
            return (
              <li
                key={finding.key}
                className="flex flex-wrap items-start gap-4 rounded-lg bg-card p-4 shadow-sm ring-1 ring-border"
              >
                <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h2 className="text-h4">{title()}</h2>
                  <p className="text-body-sm text-muted-foreground">{summary}</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {label && (
                    <Button size="sm" disabled={busy} onClick={() => accept.mutate({ key: finding.key })}>
                      <CheckIcon data-icon="inline-start" />
                      {label}
                    </Button>
                  )}
                  {/* Once it is a device, this difference turns into its link, to accept. */}
                  {finding.kind === "unknown" && (
                    <Button size="sm" disabled={busy} onClick={() => setAdding(newDeviceFrom(finding))}>
                      <PlusIcon data-icon="inline-start" />
                      {m.topology_add_device()}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => ignore.mutate({ key: finding.key, summary })}
                  >
                    <EyeOffIcon data-icon="inline-start" />
                    {m.topology_ignore()}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/*===== Ignored =====*/}
      {data.ignored.length > 0 && (
        <details className="flex flex-col gap-3">
          <summary className="w-fit cursor-pointer rounded-sm text-body-sm text-muted-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring">
            {m.topology_ignored({ count: formatNumber(data.ignored.length) })}
          </summary>
          <ul className="mt-3 flex flex-col overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-border">
            {data.ignored.map((row) => (
              <li key={row.key} className="flex flex-wrap items-center gap-3 border-b px-4 py-3 last:border-b-0">
                <p className="min-w-0 flex-1 text-body-sm text-muted-foreground">{row.summary}</p>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => restore.mutate({ key: row.key })}>
                  <RotateCcwIcon data-icon="inline-start" />
                  {m.topology_restore()}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <AddDeviceSheet
        open={adding !== null}
        onOpenChange={(open) => !open && setAdding(null)}
        initial={adding ?? undefined}
      />
    </section>
  );
}
