import { defineStyles, joinStyles } from "../styles";

/*===== Checkbox Styles =====*/
// A square box with the control edge's 1.5px border, like the inputs and the switch's track; primary when checked or
// indeterminate (a "select all" with some selected). A larger hit area sits around it, as on the switch.

const twRootStyles = defineStyles({
  layout: "peer relative flex shrink-0 items-center justify-center",
  geometry: "size-4.5 rounded-sm border-[1.5px] after:absolute after:-inset-x-3 after:-inset-y-2",
  appearance:
    "border-input bg-background data-indeterminate:border-primary data-indeterminate:bg-primary data-indeterminate:text-primary-foreground data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground",
  interaction: "transition-colors duration-150 outline-none motion-reduce:transition-none",
  focus:
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
  disabled: "group-has-disabled/field:opacity-45 data-disabled:cursor-not-allowed data-disabled:opacity-45",
  invalid: "aria-invalid:border-destructive",
});

const twIndicatorStyles = defineStyles({
  layout: "grid place-content-center",
  appearance: "text-current",
  icon: "[&>svg]:size-3.5 [&>svg]:stroke-3",
});

const checkboxRootClasses = joinStyles(twRootStyles);
const checkboxIndicatorClasses = joinStyles(twIndicatorStyles);

export { checkboxIndicatorClasses, checkboxRootClasses };
