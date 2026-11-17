import { cva } from "class-variance-authority";

import { defineStyles, joinStyles } from "../styles";

/*===== Radio Group Styles =====*/
// A round box with the control edge's 1.5px border, like the checkbox; a primary dot when checked. A larger hit area
// sits around it. Wrapped in a `FieldLabel` around a `Field`, each choice becomes a card (`field.styles.ts`).

const twGroupStyles = defineStyles({
  layout: "grid w-full",
});

// `list`: one choice per row. `tiles`: small square choices side by side, an icon over a word (an icon picker).
// `inline`: a few short choices on one line, each a radio and its word (a choice in a table's row).
const twLayout = defineStyles({
  list: { layout: "gap-3" },
  tiles: { layout: "grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5" },
  inline: { layout: "grid-flow-col justify-start gap-x-5 gap-y-2" },
});

const twItemStyles = defineStyles({
  layout: "peer relative flex shrink-0 items-center justify-center",
  geometry: "aspect-square size-4.5 rounded-full border-[1.5px] after:absolute after:-inset-x-3 after:-inset-y-2",
  appearance: "border-input bg-background data-checked:border-primary",
  interaction: "transition-colors duration-150 outline-none motion-reduce:transition-none",
  focus:
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
  disabled: "group-has-disabled/field:opacity-45 data-disabled:cursor-not-allowed data-disabled:opacity-45",
  invalid: "aria-invalid:border-destructive",
});

const twIndicatorStyles = defineStyles({
  layout: "flex size-full items-center justify-center",
  appearance: "after:size-2 after:rounded-full after:bg-primary after:content-['']",
});

const radioGroupVariants = cva(joinStyles(twGroupStyles), {
  variants: {
    layout: {
      list: joinStyles(twLayout.list),
      tiles: joinStyles(twLayout.tiles),
      inline: joinStyles(twLayout.inline),
    },
  },
  defaultVariants: { layout: "list" },
});
const radioGroupItemClasses = joinStyles(twItemStyles);
const radioGroupIndicatorClasses = joinStyles(twIndicatorStyles);

export { radioGroupIndicatorClasses, radioGroupItemClasses, radioGroupVariants };
