import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  CableIcon,
  CheckIcon,
  CircleCheckIcon,
  EyeOffIcon,
  HelpCircleIcon,
  NetworkIcon,
  PlusIcon,
  RotateCcwIcon,
  UnplugIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "#/components/primitive/empty/empty";
import { toast } from "#/components/primitive/toast/toast";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { describeApiFailure } from "#/lib/api-error";
import { formatDate, formatNumber } from "#/lib/locale";
import { cdpHostname } from "#/lib/port-names";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { TopologyFinding } from "#/orpc/topology/contract";
import { m } from "#/paraglide/messages";
import { FindingCables } from "#/routes/settings_topology/components/finding-cables";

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
  bundle: { icon: CableIcon, title: m.topology_kind_bundle },
};

/** One sentence on what CDP says and what the database says: the summary an ignored one is listed by. */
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
    case "bundle":
      return m.topology_describe_bundle({
        device: finding.device.name,
        peer: finding.peer?.name ?? "?",
        count: formatNumber(finding.bundle?.cables.length ?? 0),
      });
  }
}

function acceptLabel(finding: TopologyFinding): string | null {
  if (finding.change?.kind === "move_port") return m.topology_accept_port({ port: finding.change.to });
  if (finding.change?.kind === "add_link") return m.topology_accept_link();
  if (finding.change?.kind === "make_bundle") {
    // A left-to-right isolate: in a Persian sentence `Po1 ↔ Po11` would otherwise read in the other order.
    return m.topology_accept_bundle({ channels: `⁦${finding.change.aPort} ↔ ${finding.change.bPort}⁩` });
  }
  return null;
}

/**
 * The add page's start for an unknown neighbour: its address, and for an access point (its model starts with `AIR-`)
 * the Wi-Fi icon and the name the topology check matches devices by, so the new one settles this difference. A
 * switch's name is its own.
 */
function newDeviceFrom(finding: TopologyFinding) {
  const neighbor = finding.neighbor;
  const platform = neighbor?.platform?.replace(/^cisco\s+/i, "") ?? "";
  const address = neighbor?.ip ?? undefined;
  return /^AIR-/i.test(platform)
    ? {
        type: "other" as const,
        icon: "wifi" as const,
        address,
        name: neighbor ? cdpHostname(neighbor.name) : undefined,
      }
    : { type: "switch" as const, address };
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
        // Before the first read there is nothing to agree or disagree: "they agree" would be a guess.
        data.readAt ? (
          <Empty size="inline" tone="success">
            <EmptyHeader>
              <EmptyMedia>
                <CircleCheckIcon />
              </EmptyMedia>
              <EmptyTitle>{m.topology_all_agree()}</EmptyTitle>
              <EmptyDescription>{m.topology_all_agree_details()}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia>
                <NetworkIcon />
              </EmptyMedia>
              <EmptyTitle>{m.topology_empty_title()}</EmptyTitle>
              <EmptyDescription>{m.topology_empty_details()}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )
      ) : (
        <ul
          className="flex flex-col gap-3"
          aria-label={m.topology_findings({ count: formatNumber(data.findings.length) })}
        >
          {data.findings.map((finding) => {
            const { icon: Icon, title } = KIND[finding.kind];
            const label = acceptLabel(finding);
            return (
              <li
                key={finding.key}
                className="flex flex-col gap-4 rounded-lg bg-card p-4 shadow-sm ring-1 ring-border sm:p-5"
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <h2 className="min-w-0 flex-1 text-h4">{title()}</h2>
                  {/* On a phone the buttons take their own row: beside them a title wraps a word a line. */}
                  <div className="flex flex-wrap gap-2 max-sm:basis-full">
                    {label && (
                      <Button size="sm" disabled={busy} onClick={() => accept.mutate({ key: finding.key })}>
                        <CheckIcon data-icon="inline-start" />
                        {label}
                      </Button>
                    )}
                    {/* Once it is a device, this difference turns into its link, to accept. */}
                    {finding.kind === "unknown" && (
                      <Link
                        to="/devices/add"
                        search={newDeviceFrom(finding)}
                        className={buttonVariants({ size: "sm" })}
                      >
                        <PlusIcon data-icon="inline-start" />
                        {m.topology_add_device()}
                      </Link>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => ignore.mutate({ key: finding.key, summary: describe(finding) })}
                    >
                      <EyeOffIcon data-icon="inline-start" />
                      {m.topology_ignore()}
                    </Button>
                  </div>
                </div>
                <FindingCables finding={finding} />
              </li>
            );
          })}
        </ul>
      )}

      {/*===== Ignored =====*/}
      {data.ignored.length > 0 && (
        <details className="flex flex-col gap-3">
          <summary className="w-fit cursor-pointer rounded-sm text-body-sm text-muted-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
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
    </section>
  );
}
