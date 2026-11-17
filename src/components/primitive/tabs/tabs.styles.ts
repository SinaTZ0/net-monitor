import { cva } from "class-variance-authority";
import { composeStyles, defineStyles, joinStyles } from "../styles";

/*===== Tabs Styles =====*/

const twTabsStyles = defineStyles({
  layout: "group/tabs flex gap-2 data-horizontal:flex-col",
  // A strip of tabs sits flush on the panels below it, its bar's border between them.
  layoutStrip: "has-data-[variant=strip]:gap-0",
});

/*===== List Styles =====*/

const twListStyles = defineStyles({
  layout: "group/tabs-list inline-flex w-fit items-center justify-center group-data-vertical/tabs:flex-col",
  geometry:
    "rounded-lg p-1 group-data-horizontal/tabs:h-12 group-data-vertical/tabs:h-fit data-[variant=line]:rounded-none",
  appearance: "text-muted-foreground",
});

// `data-variant` stays on the list as well, because TabsTrigger styles itself from it. `default` is the segmented
// tray: a recessed well whose current tab is a raised tile.
const twVariant = defineStyles({
  default: {
    appearance: "bg-muted ring-1 ring-border",
  },
  line: {
    layout: "gap-1",
    appearance: "bg-transparent",
  },
  // A row of many tabs in a toolbar (the terminal dock's): compact, scrolling sideways, the current one filled.
  strip: {
    layout: "justify-start gap-1 overflow-x-auto",
    geometry: "rounded-none p-0 group-data-horizontal/tabs:h-auto",
    appearance: "bg-transparent",
  },
});

/*===== Trigger Styles =====*/

const twTriggerStyles = defineStyles({
  layout:
    "relative inline-flex flex-1 items-center justify-center gap-1.5 group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start",
  geometry: "h-full rounded-sm border px-3 py-1",
  geometryIcon: "has-data-[icon=inline-end]:pe-2 has-data-[icon=inline-start]:ps-2",
  typography: "text-nav whitespace-nowrap",
  appearance: "border-transparent text-muted-foreground",
  interaction: "transition-colors duration-150",
  hover: "hover:text-foreground",
  focus:
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
  disabled:
    "disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45",
  state:
    "data-active:bg-accent data-active:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-sm",
  // The line variant drops the active fill and shows the current-nav marker instead: `brand-text` over a mint
  // underline (`after:`).
  stateLine:
    "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent group-data-[variant=line]/tabs-list:data-active:text-brand-text group-data-[variant=line]/tabs-list:data-active:shadow-none group-data-[variant=line]/tabs-list:data-active:after:opacity-100",
  stateStrip:
    "group-data-[variant=strip]/tabs-list:h-auto group-data-[variant=strip]/tabs-list:flex-none group-data-[variant=strip]/tabs-list:gap-2 group-data-[variant=strip]/tabs-list:px-2 group-data-[variant=strip]/tabs-list:py-1 group-data-[variant=strip]/tabs-list:text-body-sm group-data-[variant=strip]/tabs-list:data-active:bg-muted",
  stateIndicator:
    "after:absolute after:bg-primary after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:-bottom-1.25 group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-inset-e-1 group-data-vertical/tabs:after:w-0.5",
  icon: "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
});

/*===== Content Styles =====*/

const twContentStyles = defineStyles({
  layout: "flex-1",
  typography: "text-body-sm",
  focus: "outline-none",
});

/*===== Class Composition =====*/

const tabsClasses = joinStyles(twTabsStyles);

const tabsListVariants = cva(joinStyles(twListStyles), {
  variants: {
    variant: composeStyles(twVariant),
  },
  defaultVariants: { variant: "default" },
});

const tabsTriggerClasses = joinStyles(twTriggerStyles);
const tabsContentClasses = joinStyles(twContentStyles);

export { tabsClasses, tabsListVariants, tabsTriggerClasses, tabsContentClasses, twVariant };
