import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { fn } from "storybook/test";

import { DeviceMenu } from "#/components/shared/device-menu/device-menu";
import type { DeviceMenuDevice } from "#/components/shared/device-menu/device-menu";

/*===== Sample Switch =====*/

const SWITCH: DeviceMenuDevice = {
  id: 1,
  name: "s_012_2960g",
  kind: "switch",
  mgmtIp: "192.168.0.22",
  model: "WS-C2960G-24TC-L",
  state: "up",
};

/** The menu, open from the start: the stories show what it holds, not the button. */
function OpenMenu({ device }: { device: DeviceMenuDevice }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="flex h-96 items-start justify-end p-4">
      <DeviceMenu device={device} state={{ open, anchor: null, onOpenChange: setOpen, onContextMenu: fn() }} />
    </div>
  );
}

/*===== Meta =====*/
const meta = {
  title: "Shared/DeviceMenu",
  component: OpenMenu,
  args: { device: SWITCH },
} satisfies Meta<typeof OpenMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
/** Headed by the switch as a card; each action says in a line what it opens. */
export const Up: Story = {};

/** A switch that isn't answering: the header warns that SSH may not connect, and the actions stay. */
export const Down: Story = { args: { device: { ...SWITCH, state: "down" } } };

/** Cut off behind another switch, with no model known yet. */
export const Unreachable: Story = {
  args: { device: { ...SWITCH, name: "core_512-3_3750stack", kind: "core", state: "unreachable", model: null } },
};
