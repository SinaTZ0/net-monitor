import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";

import type { VariantProps } from "class-variance-authority";

import { cn } from "#/lib/utils";

import { radioGroupIndicatorClasses, radioGroupItemClasses, radioGroupVariants } from "./radio-group.styles";

/*===== Radio Group =====*/

type RadioGroupProps = RadioGroupPrimitive.Props & VariantProps<typeof radioGroupVariants>;

function RadioGroup({ className, layout, ...props }: RadioGroupProps) {
  return (
    <RadioGroupPrimitive
      data-slot="radio-group"
      data-layout={layout ?? "list"}
      className={cn(radioGroupVariants({ layout }), className)}
      {...props}
    />
  );
}

function RadioGroupItem({ className, ...props }: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root data-slot="radio-group-item" className={cn(radioGroupItemClasses, className)} {...props}>
      <RadioPrimitive.Indicator data-slot="radio-group-indicator" className={radioGroupIndicatorClasses} />
    </RadioPrimitive.Root>
  );
}

export { RadioGroup, RadioGroupItem };
