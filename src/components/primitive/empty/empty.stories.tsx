import type { Meta, StoryObj } from "@storybook/react-vite";
import { CircleCheckIcon, SearchXIcon, ServerIcon } from "lucide-react";

import { Button } from "../button/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./empty";

/*===== Meta =====*/
const meta = {
  title: "Primitive/Empty",
  component: Empty,
  argTypes: {
    size: { control: "inline-radio", options: ["page", "inline"] },
    tone: { control: "inline-radio", options: ["default", "success"] },
  },
  render: (args) => (
    <div className="p-8">
      <Empty {...args}>
        <EmptyHeader>
          <EmptyMedia>
            <ServerIcon />
          </EmptyMedia>
          <EmptyTitle>هنوز دستگاهی نیست</EmptyTitle>
          <EmptyDescription>
            هر سوئیچ و اکسس‌پوینتی که پایش می‌شود، با جایش و وضعیتش اینجا فهرست می‌شود.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="highlight">افزودن از بازهٔ آدرس</Button>
          <Button variant="outline">افزودن دستگاه</Button>
        </EmptyContent>
      </Empty>
    </div>
  ),
} satisfies Meta<typeof Empty>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Page: Story = {};

/** No matches for the filters: smaller, with the one way back. */
export const Inline: Story = {
  args: { size: "inline" },
  render: (args) => (
    <div className="p-8">
      <Empty {...args}>
        <EmptyHeader>
          <EmptyMedia>
            <SearchXIcon />
          </EmptyMedia>
          <EmptyTitle>هیچ دستگاهی با این فیلترها جور نیست.</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline">پاک کردن فیلترها</Button>
        </EmptyContent>
      </Empty>
    </div>
  ),
};

/** Nothing wrong: the all-clear, in green. */
export const Success: Story = {
  args: { tone: "success" },
  render: (args) => (
    <div className="p-8">
      <Empty {...args}>
        <EmptyHeader>
          <EmptyMedia>
            <CircleCheckIcon />
          </EmptyMedia>
          <EmptyTitle>CDP و نقشه با هم می‌خوانند.</EmptyTitle>
          <EmptyDescription>
            هر همسایه‌ای که سوئیچ‌ها گزارش می‌دهند لینکی روی نقشه است، روی همان پورت‌ها.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  ),
};
