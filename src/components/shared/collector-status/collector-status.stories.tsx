import type { Meta, StoryObj } from "@storybook/react-vite";

import { LastUpdated, StaleBanner } from "#/components/shared/collector-status/collector-status";

/*===== Meta =====*/
const meta = {
  title: "Shared/CollectorStatus",
  component: StaleBanner,
  args: { status: { lastHeartbeatAt: new Date("2026-11-16T10:25:41Z"), stale: true } },
  render: (args) => (
    <div className="flex max-w-xl flex-col gap-3">
      <StaleBanner {...args} />
      <LastUpdated {...args} />
    </div>
  ),
} satisfies Meta<typeof StaleBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Stale: Story = {};

/** The collector never ran against this database. */
export const NeverRan: Story = { args: { status: { lastHeartbeatAt: null, stale: true } } };

/** Running: no banner, only the time of the last round. */
export const Fresh: Story = { args: { status: { lastHeartbeatAt: new Date(), stale: false } } };
