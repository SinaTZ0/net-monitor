import type { Meta, StoryObj } from "@storybook/react-vite";

import { Button } from "../button/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "./popover";

/*===== Meta =====*/
const meta = {
  title: "Primitive/Popover",
  component: PopoverContent,
  argTypes: {
    side: {
      control: "select",
      options: ["top", "bottom", "inline-start", "inline-end"],
    },
    align: {
      control: "select",
      options: ["start", "center", "end"],
    },
  },
  // `defaultOpen` keeps the popover visible.
  render: (args) => (
    <div className="flex justify-center p-16">
      <Popover defaultOpen>
        <PopoverTrigger render={<Button variant="outline" />}>تاریخ</PopoverTrigger>
        <PopoverContent {...args}>
          <PopoverTitle>آبان ۱۴۰۵</PopoverTitle>
          <p className="text-muted-foreground">رویدادهای این ماه از ۲۶ آبان به بعد ثبت شده‌اند.</p>
        </PopoverContent>
      </Popover>
    </div>
  ),
} satisfies Meta<typeof PopoverContent>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = {};

export const AlignStart: Story = {
  args: { align: "start" },
};
