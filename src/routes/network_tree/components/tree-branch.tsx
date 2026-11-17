import { Link } from "@tanstack/react-router";
import { ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { DeviceGlyph } from "#/components/shared/device-icon/device-icon";
import { DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { cn } from "#/lib/utils";
import type { TreeNode } from "#/orpc/topology/contract";
import { m } from "#/paraglide/messages";

/*===== Tree Branch =====*/
// One device and, indented under it, the devices that hang from it in the network tree: switches first, then access
// points and other devices, each by name. A branch with devices under it folds.

export type TreeIndex = {
  byId: ReadonlyMap<number, TreeNode>;
  /** The devices under each one, already in order. */
  children: ReadonlyMap<number, TreeNode[]>;
};

const KIND_ORDER = { core: 0, switch: 1, ap: 2, other: 3 } as const;

/** Each device's children by the tree's upstream device, in the order a branch lists them. */
export function indexTree(nodes: TreeNode[]): TreeIndex {
  const children = new Map<number, TreeNode[]>();
  for (const node of nodes) {
    if (node.treeParentId === null) continue;
    children.set(node.treeParentId, [...(children.get(node.treeParentId) ?? []), node]);
  }
  for (const list of children.values()) {
    list.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name));
  }
  return { byId: new Map(nodes.map((node) => [node.id, node])), children };
}

export function TreeBranch({
  node,
  index,
  collapsed,
  onToggle,
}: {
  node: TreeNode;
  index: TreeIndex;
  collapsed: ReadonlySet<number>;
  onToggle: (id: number) => void;
}) {
  const below = index.children.get(node.id) ?? [];
  const open = !collapsed.has(node.id);
  const parent = node.treeParentId === null ? undefined : index.byId.get(node.treeParentId);
  const listId = `tree-${node.id}`;

  return (
    <li className="flex flex-col">
      <TreeRow
        node={node}
        parent={parent}
        current={node.parentDeviceId === null ? null : (index.byId.get(node.parentDeviceId) ?? null)}
        toggle={
          below.length > 0 ? (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-expanded={open}
              aria-controls={listId}
              aria-label={open ? m.tree_collapse({ name: node.name }) : m.tree_expand({ name: node.name })}
              onClick={() => onToggle(node.id)}
            >
              <ChevronDownIcon className={cn("transition-transform", !open && "ltr:-rotate-90 rtl:rotate-90")} />
            </Button>
          ) : (
            <span aria-hidden className="size-8 shrink-0" />
          )
        }
      />
      {below.length > 0 && open && (
        <ul id={listId} className="ms-4 flex flex-col border-s border-border ps-2">
          {below.map((child) => (
            <TreeBranch key={child.id} node={child} index={index} collapsed={collapsed} onToggle={onToggle} />
          ))}
        </ul>
      )}
    </li>
  );
}

/*===== Row =====*/

function TreeRow({
  node,
  parent,
  current,
  toggle,
}: {
  node: TreeNode;
  parent: TreeNode | undefined;
  /** The upstream device stored now, when it differs from the tree's. */
  current: TreeNode | null;
  toggle: ReactNode;
}) {
  // A switch with no route has nothing to change to; it is listed apart.
  const pending = !node.noRoute && node.parentDeviceId !== node.treeParentId;
  const ports = node.ports.map((pair) => [pair.local, pair.remote].filter(Boolean).join(" ↔ ")).join(", ");
  // The building only where it changes: on a root, or a device hanging from another building's.
  const showBuilding = !parent || parent.buildingName !== node.buildingName;

  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 py-0.5">
      {toggle}
      <DeviceGlyph device={node} aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="sr-only">{DEVICE_KIND_LABEL[node.kind]()}</span>
      <DeviceStateIcon state={node.state} />
      <Link
        to="/devices/$deviceId"
        params={{ deviceId: String(node.id) }}
        dir="ltr"
        className="rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
      >
        {node.name}
      </Link>
      {ports && (
        <span dir="ltr" className="text-caption text-muted-foreground">
          {ports}
        </span>
      )}
      {showBuilding && (
        <span className="text-caption text-muted-foreground">{node.buildingName ?? m.device_no_building()}</span>
      )}
      {node.twoPaths && <Badge variant="warning">{m.tree_two_paths()}</Badge>}
      {pending && (
        <Badge variant="info">{current ? m.tree_now_under({ name: current.name }) : m.tree_now_under_none()}</Badge>
      )}
    </div>
  );
}
