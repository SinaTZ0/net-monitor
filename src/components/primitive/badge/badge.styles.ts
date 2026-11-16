import { cva } from "class-variance-authority";
import { composeStyles, defineStyles, joinStyles } from "../styles";

/*===== Shared Styles =====*/

const twSharedStyles = defineStyles({
  layout: "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1",
  // A tag of three words at most, so it never wraps or grows.
  geometry: "h-6 overflow-hidden rounded-sm border border-transparent px-2 py-0.5",
  geometryIcon: "has-data-[icon=inline-end]:pe-2 has-data-[icon=inline-start]:ps-2",
  typography: "text-caption whitespace-nowrap",
  interaction: "transition-colors duration-150",
  focus:
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
  invalid: "aria-invalid:border-destructive",
  icon: "[&>svg]:pointer-events-none [&>svg]:size-3.5!",
});

/*===== Appearance =====*/

// `default` is the mint tag (the reference's "KEYBOARD" label); `secondary` and `outline` are quiet chips. Status tones
// are a tinted ground with an edge in the tone, and always pair with an icon.
const twVariant = defineStyles({
  default: {
    appearance: "border-primary/35 bg-primary/10 text-brand-text",
    hover: "[a]:hover:bg-primary/20",
  },
  secondary: {
    appearance: "border-border bg-muted text-muted-foreground",
    hover: "[a]:hover:bg-accent",
  },
  outline: {
    appearance: "border-border text-foreground",
    hover: "[a]:hover:bg-accent",
  },
  success: { appearance: "border-success/35 bg-success-surface text-success" },
  warning: { appearance: "border-warning/35 bg-warning-surface text-warning" },
  info: { appearance: "border-info/35 bg-info-surface text-info" },
  destructive: { appearance: "border-destructive/35 bg-destructive-surface text-destructive" },
});

/*===== Class Composition =====*/

const badgeVariants = cva(joinStyles(twSharedStyles), {
  variants: {
    variant: composeStyles(twVariant),
  },
  defaultVariants: {
    variant: "default",
  },
});

export { badgeVariants, twVariant };
