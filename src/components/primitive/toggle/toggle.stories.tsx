import type { Meta, StoryObj } from "@storybook/react-vite";
import { BellIcon } from "lucide-react";

import { Toggle } from "./toggle";
import { twSize, twVariant } from "./toggle.styles";

/*===== Meta =====*/
const meta = {
  title: "Primitive/Toggle",
  component: Toggle,
  args: { variant: "default", size: "default" },
  argTypes: {
    variant: { control: "select", options: Object.keys(twVariant) },
    size: { control: "select", options: Object.keys(twSize) },
  },
  render: (args) => (
    <Toggle {...args} aria-label="اعلان‌ها">
      <BellIcon data-icon="inline-start" />
      اعلان‌ها
    </Toggle>
  ),
} satisfies Meta<typeof Toggle>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = {};

export const Pressed: Story = { args: { defaultPressed: true } };

export const Outline: Story = { args: { variant: "outline", defaultPressed: true } };
