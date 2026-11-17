import type { Meta, StoryObj } from "@storybook/react-vite";

import { Field, FieldContent, FieldDescription, FieldLabel, FieldTitle } from "../field/field";
import { RadioGroup, RadioGroupItem } from "./radio-group";

/*===== Meta =====*/
const meta = {
  title: "Primitive/RadioGroup",
  component: RadioGroup,
  args: { defaultValue: "switch", "aria-label": "نوع دستگاه" },
} satisfies Meta<typeof RadioGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = {
  render: (args) => (
    <RadioGroup {...args}>
      {["switch", "core"].map((value) => (
        <Field key={value} orientation="horizontal">
          <RadioGroupItem value={value} id={`kind-${value}`} />
          <FieldLabel htmlFor={`kind-${value}`}>{value === "switch" ? "سوئیچ" : "هسته"}</FieldLabel>
        </Field>
      ))}
    </RadioGroup>
  ),
};

/** A few short choices on one line: a choice inside a table's row. */
export const Inline: Story = {
  args: { layout: "inline", defaultValue: "switch" },
  render: Playground.render,
};

/** Small square choices: an icon over a word. */
export const Tiles: Story = {
  args: { layout: "tiles", defaultValue: "printer" },
  render: (args) => (
    <RadioGroup {...args}>
      {["printer", "camera", "server", "hub"].map((value) => (
        <FieldLabel key={value} htmlFor={`tile-${value}`}>
          <Field className="items-center text-center">
            <RadioGroupItem value={value} id={`tile-${value}`} className="sr-only" />
            <span>{value}</span>
          </Field>
        </FieldLabel>
      ))}
    </RadioGroup>
  ),
};

/** Each choice as a card: a `FieldLabel` around a whole `Field`. */
export const ChoiceCards: Story = {
  render: (args) => (
    <RadioGroup {...args}>
      {[
        { value: "switch", title: "سوئیچ", description: "پایش با SSH و SNMP" },
        { value: "core", title: "هسته", description: "ریشهٔ درخت شبکه" },
      ].map((choice) => (
        <FieldLabel key={choice.value} htmlFor={`card-${choice.value}`}>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle>{choice.title}</FieldTitle>
              <FieldDescription>{choice.description}</FieldDescription>
            </FieldContent>
            <RadioGroupItem value={choice.value} id={`card-${choice.value}`} />
          </Field>
        </FieldLabel>
      ))}
    </RadioGroup>
  ),
};
