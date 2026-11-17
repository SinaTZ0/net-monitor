import type { Meta, StoryObj } from "@storybook/react-vite";

import { Kbd, KbdGroup } from "./kbd";

/*===== Meta =====*/
const meta = {
  title: "Primitive/Kbd",
  component: Kbd,
  args: { children: "Shift" },
} satisfies Meta<typeof Kbd>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = {};

/** Keys pressed together, on the recessed well a hint usually sits in. */
export const Group: Story = {
  render: () => (
    <p className="flex items-center gap-1.5 rounded-md bg-muted px-4 py-2 text-caption text-muted-foreground">
      <KbdGroup>
        <Kbd>Shift</Kbd>+<Kbd>کلیک راست</Kbd>
      </KbdGroup>
      منوی مرورگر
    </p>
  ),
};
