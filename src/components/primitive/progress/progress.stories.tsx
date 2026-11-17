import type { Meta, StoryObj } from "@storybook/react-vite";

import { formatNumber } from "#/lib/locale";

import { Spinner } from "../spinner/spinner";
import { Progress, ProgressLabel, ProgressValue } from "./progress";

/*===== Meta =====*/
const meta = {
  title: "Primitive/Progress",
  component: Progress,
  args: { value: 118, max: 254 },
  argTypes: { value: { control: { type: "range", min: 0, max: 254 } } },
} satisfies Meta<typeof Progress>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = {
  render: (args) => (
    <Progress {...args} className="max-w-md">
      <ProgressLabel>
        <Spinner />
        {formatNumber(args.value ?? 0)} از {formatNumber(args.max ?? 100)} آدرس بررسی شد
      </ProgressLabel>
      <ProgressValue>{() => formatNumber((args.value ?? 0) / (args.max ?? 100), { style: "percent" })}</ProgressValue>
    </Progress>
  ),
};

export const TrackOnly: Story = {
  render: (args) => <Progress {...args} aria-label="پیشرفت" className="max-w-md" />,
};
