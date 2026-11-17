import type { Meta, StoryObj } from "@storybook/react-vite";

import { Skeleton } from "./skeleton";

/*===== Meta =====*/
const meta = {
  title: "Primitive/Skeleton",
  component: Skeleton,
  // Sized by the caller: the shape of the text or panel that will take its place.
  render: (args) => (
    <div className="flex max-w-md flex-col gap-3 p-8">
      <Skeleton {...args} className="h-9 w-48" />
      <Skeleton {...args} className="h-4 w-full" />
      <Skeleton {...args} className="h-4 w-2/3" />
    </div>
  ),
} satisfies Meta<typeof Skeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Lines: Story = {};
