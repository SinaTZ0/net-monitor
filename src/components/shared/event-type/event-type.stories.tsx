import type { Meta, StoryObj } from "@storybook/react-vite";

import { EventTypeLabel } from "#/components/shared/event-type/event-type";
import { EVENT_TYPES } from "#/lib/network-constants";

/*===== Meta =====*/
const meta = {
  title: "Shared/EventType",
  component: EventTypeLabel,
  args: { type: "config_changed" },
} satisfies Meta<typeof EventTypeLabel>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Label: Story = {};

/** Every type, as the audit log lists them. */
export const AllTypes: Story = {
  render: () => (
    <ul className="flex flex-col gap-3 text-body-sm">
      {EVENT_TYPES.map((type) => (
        <li key={type}>
          <EventTypeLabel type={type} />
        </li>
      ))}
    </ul>
  ),
};
