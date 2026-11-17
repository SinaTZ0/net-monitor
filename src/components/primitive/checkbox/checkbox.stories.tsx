import type { Meta, StoryObj } from "@storybook/react-vite";

import { Label } from "../label/label";
import { Checkbox } from "./checkbox";

/*===== Meta =====*/
const meta = {
  title: "Primitive/Checkbox",
  component: Checkbox,
  argTypes: {
    disabled: { control: "boolean" },
    indeterminate: { control: "boolean" },
  },
  args: { defaultChecked: true, "aria-label": "انتخاب s_111" },
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = {};

export const Unchecked: Story = { args: { defaultChecked: false } };

/** A "select all" box when only some rows are selected. */
export const Indeterminate: Story = { args: { indeterminate: true } };

export const Disabled: Story = { args: { disabled: true } };

/** With a visible label: the label's `htmlFor` names the box for screen readers. */
export const WithLabel: Story = {
  render: (args) => (
    <div className="flex items-center gap-3">
      <Checkbox {...args} id="select-all" aria-label={undefined} />
      <Label htmlFor="select-all">انتخاب همه</Label>
    </div>
  ),
};
