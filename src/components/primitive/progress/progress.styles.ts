import { defineStyles, joinStyles } from "../styles";

/*===== Progress Styles =====*/
// How far a long job is: a label and its value on one line, a rounded track under them, filled in primary from the
// start side (the indicator's width and inline start come from Base UI, so it follows the reading direction).

const twRootStyles = defineStyles({
  layout: "flex flex-wrap items-center gap-x-3 gap-y-2",
});

const twTrackStyles = defineStyles({
  layout: "relative flex w-full items-center overflow-hidden",
  geometry: "h-2 rounded-full",
  appearance: "bg-muted",
});

const twIndicatorStyles = defineStyles({
  geometry: "h-full rounded-full",
  appearance: "bg-primary",
  interaction: "transition-[width] duration-300 motion-reduce:transition-none",
});

const twLabelStyles = defineStyles({
  layout: "flex items-center gap-2",
  typography: "text-body-sm text-foreground",
});

const twValueStyles = defineStyles({
  layout: "ms-auto",
  typography: "text-body-sm text-muted-foreground tabular-nums",
});

/*===== Class Composition =====*/

const progressClasses = joinStyles(twRootStyles);
const progressTrackClasses = joinStyles(twTrackStyles);
const progressIndicatorClasses = joinStyles(twIndicatorStyles);
const progressLabelClasses = joinStyles(twLabelStyles);
const progressValueClasses = joinStyles(twValueStyles);

export { progressClasses, progressTrackClasses, progressIndicatorClasses, progressLabelClasses, progressValueClasses };
