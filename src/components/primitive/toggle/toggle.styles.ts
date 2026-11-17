import { cva } from "class-variance-authority";
import { composeStyles, defineStyles, joinStyles } from "../styles";

/*===== Toggle Styles =====*/

// A button that stays pressed: bare until hovered, filled while pressed (`aria-pressed`, which Base UI sets).
const twToggleStyles = defineStyles({
  layout: "group/toggle inline-flex items-center justify-center gap-1.5",
  geometry: "rounded-md",
  typography: "text-body-sm font-medium whitespace-nowrap",
  appearance: "text-muted-foreground",
  interaction: "transition-colors duration-150 outline-none select-none",
  hover: "hover:bg-muted/60 hover:text-foreground",
  focus:
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
  disabled: "disabled:pointer-events-none disabled:opacity-45",
  invalid: "aria-invalid:border-destructive",
  state: "aria-pressed:bg-muted aria-pressed:text-foreground",
  icon: "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
});

/*===== Variants =====*/

const twVariant = defineStyles({
  default: {
    appearance: "bg-transparent",
  },
  outline: {
    geometry: "border",
    appearance: "border-input bg-transparent",
    state: "aria-pressed:border-primary aria-pressed:text-brand-text",
  },
});

const twSize = defineStyles({
  default: {
    geometry: "h-10 min-w-10 px-3 has-data-[icon=inline-end]:pe-2 has-data-[icon=inline-start]:ps-2",
  },
  sm: {
    geometry: "h-8 min-w-8 px-2 has-data-[icon=inline-end]:pe-1.5 has-data-[icon=inline-start]:ps-1.5",
  },
  lg: {
    geometry: "h-11 min-w-11 px-4 has-data-[icon=inline-end]:pe-3 has-data-[icon=inline-start]:ps-3",
  },
});

/*===== Class Composition =====*/

const toggleVariants = cva(joinStyles(twToggleStyles), {
  variants: {
    variant: composeStyles(twVariant),
    size: composeStyles(twSize),
  },
  defaultVariants: { variant: "default", size: "default" },
});

export { toggleVariants, twVariant, twSize };
