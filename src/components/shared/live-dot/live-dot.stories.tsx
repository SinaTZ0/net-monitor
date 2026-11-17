import type { Meta, StoryObj } from "@storybook/react-vite";

import { LiveDot } from "#/components/shared/live-dot/live-dot";

/*===== Meta =====*/
const meta = {
  title: "Shared/LiveDot",
  component: LiveDot,
  render: (args) => (
    <p className="flex items-center gap-2 text-body-sm">
      <LiveDot {...args} />۳ از ۱۲ سوییچ بررسی شد
    </p>
  ),
} satisfies Meta<typeof LiveDot>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Default: Story = {};
