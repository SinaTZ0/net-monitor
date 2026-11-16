import type { Meta, StoryObj } from "@storybook/react-vite";

import { DeviceStateBadge, DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { DEVICE_STATES } from "#/lib/network-constants";

/*===== Meta =====*/
const meta = {
  title: "Shared/DeviceState",
  component: DeviceStateBadge,
  args: { state: "up" },
} satisfies Meta<typeof DeviceStateBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Badge: Story = {};

/** Every state, as the badge and as the icon the map and the campus counts use. */
export const AllStates: Story = {
  render: () => (
    <ul className="flex flex-col gap-3">
      {DEVICE_STATES.map((state) => (
        <li key={state} className="flex items-center gap-4">
          <DeviceStateIcon state={state} />
          <DeviceStateBadge state={state} />
        </li>
      ))}
    </ul>
  ),
};
