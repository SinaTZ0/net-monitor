import type { Meta, StoryObj } from "@storybook/react-vite";

import { Label } from "../label/label";
import { Switch } from "./switch";
import { twSize } from "./switch.styles";

const sizeOptions = Object.keys(twSize) as Array<keyof typeof twSize>;

/*===== Meta =====*/
const meta = {
  title: "Primitive/Switch",
  component: Switch,
  argTypes: {
    size: { control: "inline-radio", options: sizeOptions },
    disabled: { control: "boolean" },
  },
  args: { size: "default", defaultChecked: true, "aria-label": "اعلان ورود" },
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = {};

export const Off: Story = { args: { defaultChecked: false } };

export const Small: Story = { args: { size: "sm" } };

export const Disabled: Story = { args: { disabled: true } };

/** With a visible label: the label's `htmlFor` names the switch for screen readers. */
export const WithLabel: Story = {
  render: (args) => (
    <div className="flex items-center gap-3">
      <Switch {...args} id="notify-login" aria-label={undefined} />
      <Label htmlFor="notify-login">اعلان ورود موفق</Label>
    </div>
  ),
};
