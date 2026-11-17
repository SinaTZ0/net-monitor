import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CircleCheckIcon, ListTreeIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { NoDevices } from "#/components/shared/no-devices/no-devices";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { formatDate } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import type { NetworkTreeView, TreeNode } from "#/orpc/topology/contract";
import { m } from "#/paraglide/messages";
import { indexTree, TreeBranch } from "#/routes/network_tree/components/tree-branch";
import type { TreeIndex } from "#/routes/network_tree/components/tree-branch";
import { networkTreeQuery } from "#/routes/network_tree/queries";

/*===== Route =====*/
// `/network-tree`: each device's upstream device as the switches' CDP shows it, every core a root. The tree sets the
// upstream devices only once it is complete; until then this page says what keeps it from being applied.

export const Route = createFileRoute("/_site-layout/_app-layout/network-tree")({
  loader: ({ context }) => context.queryClient.ensureQueryData(networkTreeQuery()),
  head: (args) => pageMeta({ args, title: m.tree_title(), index: false }),
  component: NetworkTreePage,
});

/*===== Page =====*/
function NetworkTreePage() {
  const { data } = useSuspenseQuery(networkTreeQuery());
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set());
  const index = indexTree(data.nodes);

  const cores = data.nodes.filter((node) => node.kind === "core");
  const lost = data.nodes.filter((node) => node.noRoute);
  const loose = data.nodes.filter(
    (node) => (node.kind === "ap" || node.kind === "other") && node.treeParentId === null,
  );
  const folds = data.nodes.filter((node) => index.children.has(node.id)).map((node) => node.id);

  const toggle = (id: number) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  // No devices at all: no blockers to list or core to hang a tree from, only what will be drawn here.
  if (data.nodes.length === 0) {
    return (
      <section className="mx-auto flex max-w-site flex-col gap-8 px-4 py-10 sm:px-6">
        <PageHeader kicker={m.section_monitor()} title={m.tree_title()} intro={m.tree_intro()} />
        <NoDevices
          icon={<ListTreeIcon />}
          title={m.tree_empty_title()}
          details={m.tree_empty_details()}
          isAdmin={isAdmin}
        />
      </section>
    );
  }

  return (
    <section className="mx-auto flex max-w-site flex-col gap-8 px-4 py-10 sm:px-6">
      <PageHeader kicker={m.section_monitor()} title={m.tree_title()} intro={m.tree_intro()} hint={m.tree_hint()}>
        <p className="text-body-sm text-muted-foreground">
          {data.readAt
            ? m.topology_read_at({ time: formatDate(data.readAt, { dateStyle: "medium", timeStyle: "short" }) })
            : m.topology_never_read()}
        </p>
      </PageHeader>

      <Gate tree={data} isAdmin={isAdmin} />

      {/*===== Tree =====*/}
      {folds.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setCollapsed(new Set())}>
            {m.tree_expand_all()}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCollapsed(new Set(folds))}>
            {m.tree_collapse_all()}
          </Button>
        </div>
      )}

      <TreeSection
        title={m.tree_section_cores()}
        empty={m.tree_no_cores()}
        roots={cores}
        {...{ index, collapsed, toggle }}
      />
      {lost.length > 0 && (
        <TreeSection
          title={m.tree_section_no_route()}
          hint={m.tree_section_no_route_hint()}
          roots={lost}
          {...{ index, collapsed, toggle }}
        />
      )}
      {loose.length > 0 && (
        <TreeSection
          title={m.tree_section_loose()}
          hint={m.tree_section_loose_hint()}
          roots={loose}
          {...{ index, collapsed, toggle }}
        />
      )}
    </section>
  );
}

/*===== Sections =====*/

function TreeSection({
  title,
  hint,
  empty,
  roots,
  index,
  collapsed,
  toggle,
}: {
  title: string;
  hint?: string;
  empty?: string;
  roots: TreeNode[];
  index: TreeIndex;
  collapsed: ReadonlySet<number>;
  toggle: (id: number) => void;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-h3">{title}</h2>
        {hint && <p className="text-body-sm text-muted-foreground">{hint}</p>}
      </div>
      {roots.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="flex flex-col rounded-lg border border-border px-3 py-2">
          {roots.map((node) => (
            <TreeBranch key={node.id} node={node} index={index} collapsed={collapsed} onToggle={toggle} />
          ))}
        </ul>
      )}
    </section>
  );
}

/*===== Gate =====*/

/** Whether the tree sets the upstream devices, and if not, each thing to add, fix or remove first. */
function Gate({ tree, isAdmin }: { tree: NetworkTreeView; isAdmin: boolean }) {
  if (tree.open) {
    return (
      <Alert variant="success">
        <CircleCheckIcon />
        <AlertTitle>{m.tree_open_title()}</AlertTitle>
        <AlertDescription>
          <p>{m.tree_open_body()}</p>
        </AlertDescription>
      </Alert>
    );
  }

  const items: ReactNode[] = [];
  if (tree.blockers.some((blocker) => blocker.kind === "no_core")) {
    items.push(<li key="no_core">{m.tree_blocker_no_core()}</li>);
  }
  const lost = tree.blockers.flatMap((blocker) => (blocker.kind === "no_route" ? [blocker.device] : []));
  if (lost.length > 0) {
    items.push(
      <li key="no_route">
        {m.tree_blocker_no_route({ count: lost.length })}
        {/* Names on their own left-to-right line: inside a Persian sentence their underscores and digits reorder. */}
        <span className="flex flex-wrap gap-x-3">
          {lost.map((device) => (
            <span key={device.id} dir="ltr">
              {device.name}
            </span>
          ))}
        </span>
      </li>,
    );
  }
  for (const blocker of tree.blockers) {
    if (blocker.kind !== "unknown_switch") continue;
    items.push(
      <li key={`${blocker.device.id}|${blocker.localPort}|${blocker.name}`}>
        <span className="block">
          <span dir="ltr">
            {blocker.device.name} · {blocker.localPort} → {blocker.name}
            {blocker.platform && ` (${blocker.platform})`}
          </span>
        </span>
        {m.tree_blocker_unknown()} {isAdmin && <Link to="/settings/topology">{m.tree_blocker_unknown_link()}</Link>}
      </li>,
    );
  }

  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>{m.tree_closed_title()}</AlertTitle>
      <AlertDescription>
        <p>{m.tree_closed_body()}</p>
        <ul className="flex list-disc flex-col gap-1 ps-5">{items}</ul>
      </AlertDescription>
    </Alert>
  );
}
