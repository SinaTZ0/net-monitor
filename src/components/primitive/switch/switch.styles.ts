import { cva } from "class-variance-authority";

import { composeStyles, defineStyles, joinStyles } from "../styles";

/*===== Switch Styles =====*/
// An on/off control: a pill track with a round thumb, primary when on. The thumb moves toward the end side, so it
// follows the reading direction (`rtl:` flips the travel).

const twRootStyles = defineStyles({
  layout: "peer group/switch relative inline-flex shrink-0 items-center",
  // The track keeps the control edge's 1.5px border, like the inputs; a larger hit area sits around it.
  geometry: "rounded-full border-[1.5px] after:absolute after:-inset-x-3 after:-inset-y-2",
  appearance: "data-checked:border-primary data-checked:bg-primary data-unchecked:border-input data-unchecked:bg-muted",
  interaction: "transition-colors duration-150 outline-none motion-reduce:transition-none",
  focus:
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
  disabled: "data-disabled:cursor-not-allowed data-disabled:opacity-45",
  invalid: "aria-invalid:border-destructive",
});

const twSize = defineStyles({
  default: { geometry: "h-6 w-10.5" },
  sm: { geometry: "h-5 w-8.5" },
});

const switchRootVariants = cva(joinStyles(twRootStyles), {
  variants: { size: composeStyles(twSize) },
  defaultVariants: { size: "default" },
});

const twThumbStyles = defineStyles({
  layout: "pointer-events-none block",
  geometry:
    "rounded-full group-data-[size=default]/switch:size-4.5 group-data-[size=sm]/switch:size-3.5 data-checked:translate-x-[calc(100%+1px)] rtl:data-checked:-translate-x-[calc(100%+1px)] data-unchecked:translate-x-0.5 rtl:data-unchecked:-translate-x-0.5",
  appearance: "bg-background shadow-sm data-unchecked:bg-muted-foreground",
  interaction: "transition-transform duration-150 motion-reduce:transition-none",
});

const switchThumbClasses = joinStyles(twThumbStyles);

export { switchRootVariants, switchThumbClasses, twSize };
