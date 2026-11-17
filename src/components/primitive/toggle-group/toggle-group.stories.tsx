import type { Meta, StoryObj } from "@storybook/react-vite";

import { twSize, twVariant } from "#/components/primitive/toggle/toggle.styles";
import { ToggleGroup, ToggleGroupItem } from "./toggle-group";

/*===== Meta =====*/
const meta = {
  title: "Primitive/ToggleGroup",
  component: ToggleGroup,
  args: { variant: "default", size: "default", spacing: 2, multiple: true },
  argTypes: {
    variant: { control: "select", options: Object.keys(twVariant) },
    size: { control: "select", options: Object.keys(twSize) },
    spacing: { control: { type: "number", min: 0, max: 4 } },
  },
  render: (args) => (
    <ToggleGroup {...args} defaultValue={["s_111"]} aria-label="سوئیچ‌ها">
      <ToggleGroupItem value="s_111">s_111</ToggleGroupItem>
      <ToggleGroupItem value="s_112">s_112</ToggleGroupItem>
      <ToggleGroupItem value="core">core</ToggleGroupItem>
    </ToggleGroup>
  ),
} satisfies Meta<typeof ToggleGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = {};

export const Joined: Story = { args: { variant: "outline", spacing: 0 } };

export const Single: Story = { args: { multiple: false } };
