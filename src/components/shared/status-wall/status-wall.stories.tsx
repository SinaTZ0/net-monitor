import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";

import { StatusWall } from "#/components/shared/status-wall/status-wall";
import type { MapDevice, MapLink, MapSnapshot } from "#/orpc/map/contract";

/*===== Sample Building =====*/
// Two floors of switches and access points, with one of each problem the wall shows.

const NOW = new Date("2026-11-17T10:30:00Z").getTime();
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000);

function device(id: number, name: string, extra: Partial<MapDevice> = {}): MapDevice {
  return {
    id,
    name,
    kind: "switch",
    mgmtIp: `10.0.0.${id}`,
    icon: null,
    buildingId: 1,
    areaId: id < 10 ? 2 : 1,
    side: null,
    parentDeviceId: 1,
    model: null,
    osVersion: null,
    position: null,
    state: "up",
    since: minutesAgo(3000),
    rttMs: 1,
    lastPingAt: minutesAgo(0),
    activity: { logins: 0, failedLogins: 0, changes: 0 },
    ...extra,
  };
}

function link(id: number, a: number, b: number, extra: Partial<MapLink> = {}): MapLink {
  return {
    id,
    aDeviceId: a,
    aPort: "Gi1/0/48",
    bDeviceId: b,
    bLabel: null,
    bPort: "Gi1/0/1",
    kind: "uplink",
    members: null,
    traffic: { downBps: 1e8, upBps: 2e7, speedMbps: 1000, at: minutesAgo(0) },
    state: "up",
    downSince: null,
    ...extra,
  };
}

const snapshot: MapSnapshot = {
  building: { id: 1, name: "ساختمان مرکزی" },
  buildings: [{ id: 1, name: "ساختمان مرکزی" }],
  areas: [
    { id: 1, name: "طبقه ۱", kind: "floor", sort: 1, box: null },
    { id: 2, name: "طبقه ۲", kind: "floor", sort: 2, box: null },
  ],
  devices: [
    device(1, "core-1", { kind: "core", areaId: 1, parentDeviceId: null }),
    device(2, "s_211", { state: "down", since: minutesAgo(7) }),
    device(3, "s_212", { state: "unreachable", since: minutesAgo(7), parentDeviceId: 2 }),
    device(4, "s_213", { state: "degraded", since: minutesAgo(42) }),
    device(5, "s_214", { activity: { logins: 1, failedLogins: 4, changes: 0 } }),
    device(6, "s_215"),
    device(7, "ap-21", { kind: "other", icon: "wifi", parentDeviceId: 6 }),
    device(8, "ap-22", { kind: "other", icon: "wifi", parentDeviceId: 6, state: "unknown", since: null }),
    device(11, "s_111"),
    device(12, "s_112"),
    device(13, "s_113"),
    device(14, "ap-11", { kind: "other", icon: "wifi", parentDeviceId: 11 }),
  ],
  links: [
    link(1, 1, 11, { state: "down", downSince: minutesAgo(12) }),
    link(2, 1, 12, { traffic: { downBps: 8.6e8, upBps: 2e8, speedMbps: 1000, at: minutesAgo(0) } }),
    link(3, 1, 13),
  ],
};

/*===== Meta =====*/
const meta = {
  title: "Shared/StatusWall",
  component: StatusWall,
  args: { snapshots: [snapshot], now: NOW, onOpenDevice: fn(), onOpenLink: fn() },
  render: (args) => (
    <div className="flex h-160 flex-col">
      <StatusWall {...args} />
    </div>
  ),
} satisfies Meta<typeof StatusWall>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
/** The map page's compact view: cells keep a height and click through to the device or link. */
export const Page: Story = {};

/** The wall screen: larger type, the rows share the height, nothing to click. */
export const Wall: Story = {
  args: { size: "wall" },
  render: (args) => (
    <div className="dark flex h-160 flex-col bg-background p-3 text-foreground">
      <StatusWall {...args} />
    </div>
  ),
};

/** Everything up: the count says so on its own. */
export const AllUp: Story = {
  args: {
    snapshots: [
      {
        ...snapshot,
        devices: snapshot.devices.map((each) => ({
          ...each,
          state: "up" as const,
          activity: { logins: 0, failedLogins: 0, changes: 0 },
        })),
        links: snapshot.links.map((each) => link(each.id, each.aDeviceId, each.bDeviceId!)),
      },
    ],
  },
};
