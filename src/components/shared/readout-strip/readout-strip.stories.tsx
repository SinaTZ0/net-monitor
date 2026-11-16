import type { Meta, StoryObj } from "@storybook/react-vite";
import { CircleCheckIcon, TriangleAlertIcon } from "lucide-react";

import { Readout, ReadoutStrip } from "#/components/shared/readout-strip/readout-strip";

/*===== Meta =====*/
const meta = {
  title: "Shared/ReadoutStrip",
  component: ReadoutStrip,
  args: { label: "وضعیت شبکه", children: null },
  render: (args) => (
    <ReadoutStrip label={args.label}>
      <Readout label="ساختمان‌ها" value="۲" />
      <Readout
        label="برقرار"
        value="۵۷"
        detail="از ۵۷ دستگاه"
        tone="success"
        icon={<CircleCheckIcon className="size-4" />}
      />
      <Readout label="مشکل‌دار" value="۰" tone="default" />
      <Readout label="آخرین بررسی" value="۲۰:۲۹" tone="live" />
    </ReadoutStrip>
  ),
} satisfies Meta<typeof ReadoutStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Default: Story = {};

// An odd count: on phones the last cell spans both columns.
export const WithProblem: Story = {
  render: (args) => (
    <ReadoutStrip label={args.label}>
      <Readout label="برقرار" value="۵۴" tone="success" icon={<CircleCheckIcon className="size-4" />} />
      <Readout
        label="مشکل‌دار"
        value="۳"
        detail="۲ قطع، ۱ بی‌پاسخ"
        tone="destructive"
        icon={<TriangleAlertIcon className="size-4" />}
      />
      <Readout label="آخرین بررسی" value="۲۰:۲۹" tone="live" />
    </ReadoutStrip>
  ),
};
