import { cva } from "class-variance-authority";

import { composeStyles, defineStyles, joinStyles } from "../styles";

/*===== Overlay =====*/

// The same dim as the sheet's, so a dialog over a sheet reads as one more layer.
const twOverlayStyles = defineStyles({
  layout: "fixed inset-0 isolate z-50",
  appearance: "bg-overlay",
  interaction: "transition-opacity duration-150",
  state: "data-ending-style:opacity-0 data-starting-style:opacity-0",
  motion: "motion-reduce:transition-none",
});

/*===== Content =====*/

// Centred on the screen. The horizontal centring uses a physical `left` and translate, which are the same in both
// directions, so it needs no `rtl:` pair.
const twContentStyles = defineStyles({
  layout: "group/alert-dialog-content fixed top-1/2 left-1/2 z-50 grid -translate-x-1/2 -translate-y-1/2 gap-6",
  geometry: "w-[calc(100%-2rem)] rounded-lg p-6",
  appearance: "bg-card text-popover-foreground shadow-md ring-1 ring-border outline-none",
  typography: "text-body-sm",
  interaction: "transition duration-150",
  state:
    "data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0",
  motion: "motion-reduce:transition-none",
});

// `sm` keeps two side-by-side buttons; `default` has room for a paragraph and a reason under it.
const twSize = defineStyles({
  default: { geometry: "max-w-md" },
  sm: { geometry: "max-w-xs" },
});

/*===== Parts =====*/

const twHeaderStyles = defineStyles({
  layout:
    "grid grid-rows-[auto_1fr] gap-2 has-data-[slot=alert-dialog-media]:grid-rows-[auto_auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-4 sm:group-data-[size=default]/alert-dialog-content:has-data-[slot=alert-dialog-media]:grid-cols-[auto_1fr]",
  typography: "text-start",
});
const twFooterStyles = defineStyles({
  layout:
    "flex flex-col-reverse gap-2 group-data-[size=sm]/alert-dialog-content:grid group-data-[size=sm]/alert-dialog-content:grid-cols-2 sm:flex-row sm:justify-end",
});
const twMediaStyles = defineStyles({
  layout: "inline-flex items-center justify-center sm:group-data-[size=default]/alert-dialog-content:row-span-2",
  geometry: "size-10 rounded-md",
  appearance: "bg-muted text-foreground",
  icon: "*:[svg:not([class*='size-'])]:size-5",
});
const twTitleStyles = defineStyles({
  typography: "font-heading text-h4",
  appearance: "text-foreground",
});
const twDescriptionStyles = defineStyles({
  typography: "text-body-sm text-pretty",
  appearance: "text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
});

export const alertDialogOverlayClasses = joinStyles(twOverlayStyles);
export const alertDialogContentVariants = cva(joinStyles(twContentStyles), {
  variants: { size: composeStyles(twSize) },
  defaultVariants: { size: "default" },
});
export const alertDialogHeaderClasses = joinStyles(twHeaderStyles);
export const alertDialogFooterClasses = joinStyles(twFooterStyles);
export const alertDialogMediaClasses = joinStyles(twMediaStyles);
export const alertDialogTitleClasses = joinStyles(twTitleStyles);
export const alertDialogDescriptionClasses = joinStyles(twDescriptionStyles);
export { twSize };
