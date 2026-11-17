import { defineStyles, joinStyles } from "../styles";

/*===== Kbd =====*/

// A keycap: a raised panel tile with a thicker bottom edge, so it reads as a key on the recessed wells it usually sits
// in (a menu's footer, a hint).
const twKbdStyles = defineStyles({
  layout: "pointer-events-none inline-flex w-fit min-w-5.5 items-center justify-center gap-1 select-none",
  geometry: "h-5.5 rounded-sm border border-b-2 px-1.5",
  typography: "font-sans text-caption leading-none font-medium whitespace-nowrap",
  appearance: "border-border bg-card text-foreground",
  icon: "[&_svg:not([class*='size-'])]:size-3",
});

const twKbdGroupStyles = defineStyles({
  layout: "inline-flex items-center gap-1",
});

export const kbdClasses = joinStyles(twKbdStyles);
export const kbdGroupClasses = joinStyles(twKbdGroupStyles);
