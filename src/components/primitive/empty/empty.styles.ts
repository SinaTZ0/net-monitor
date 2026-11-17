import { cva } from "class-variance-authority";
import { composeStyles, defineStyles, joinStyles } from "../styles";

/*===== Empty Styles =====*/
// A panel with nothing in it yet: graph paper (`bg-grid`, the app's drawing surface) behind a lit icon tile, a title,
// what's missing and the way on. `page` fills the place of a page's whole list; `inline` is the smaller one inside a
// section, such as no matches for the filters.

const twEmptyStyles = defineStyles({
  layout: "flex w-full min-w-0 flex-col items-center justify-center text-center text-balance",
  geometry: "rounded-xl border border-dashed",
  appearance: "bg-grid [--tone:var(--brand-text)]",
});

const twSize = defineStyles({
  page: { geometry: "gap-5 px-6 py-16 sm:py-20" },
  inline: { geometry: "gap-3 px-6 py-10" },
});

// `success` is the all-clear (nothing went wrong this month): the same panel, its tile and title in green.
const twTone = defineStyles({
  default: {},
  success: { geometry: "border-solid", appearance: "border-success/40 bg-success-surface [--tone:var(--success)]" },
});

/*===== Compound Part Styles =====*/

const twHeaderStyles = defineStyles({
  layout: "flex max-w-md flex-col items-center gap-1.5",
});

// The tile matches the brand mark's shape: a raised square with the icon in the tone colour.
const twMediaStyles = defineStyles({
  layout: "mb-2 flex size-12 shrink-0 items-center justify-center",
  geometry: "rounded-lg",
  appearance: "bg-card text-(--tone) shadow-sm ring-1 ring-border",
  icon: "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-6",
});

const twTitleStyles = defineStyles({
  typography: "text-h3",
});

const twDescriptionStyles = defineStyles({
  typography: "text-body-sm text-muted-foreground [&>a]:underline [&>a]:underline-offset-4",
  hover: "[&>a:hover]:text-foreground",
});

const twContentStyles = defineStyles({
  layout: "flex flex-wrap items-center justify-center gap-2",
});

/*===== Class Composition =====*/

const emptyVariants = cva(joinStyles(twEmptyStyles), {
  variants: { size: composeStyles(twSize), tone: composeStyles(twTone) },
  defaultVariants: { size: "page", tone: "default" },
});

const emptyHeaderClasses = joinStyles(twHeaderStyles);
const emptyMediaClasses = joinStyles(twMediaStyles);
const emptyTitleClasses = joinStyles(twTitleStyles);
const emptyDescriptionClasses = joinStyles(twDescriptionStyles);
const emptyContentClasses = joinStyles(twContentStyles);

export {
  emptyVariants,
  emptyHeaderClasses,
  emptyMediaClasses,
  emptyTitleClasses,
  emptyDescriptionClasses,
  emptyContentClasses,
};
