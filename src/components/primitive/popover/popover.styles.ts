import { defineStyles, joinStyles } from "../styles";

/*===== Popup Styles =====*/
// The same surface as a menu's popup (`dropdown-menu.styles.ts`): a card lifted over the page, sized by its content.

const twPositionerStyles = defineStyles({
  layout: "isolate z-50",
});

const twContentStyles = defineStyles({
  layout: "z-50 flex w-72 max-w-(--available-width) origin-(--transform-origin) flex-col gap-3 outline-hidden",
  geometry: "rounded-md p-3",
  typography: "text-body-sm",
  appearance: "bg-popover text-popover-foreground shadow-md ring-1 ring-border",
  state:
    "duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
  stateSide:
    "data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-start-2 data-[side=inline-start]:slide-in-from-end-2 data-[side=top]:slide-in-from-bottom-2",
  motion: "motion-reduce:animate-none",
});

const twTitleStyles = defineStyles({
  typography: "font-medium",
});

/*===== Class Composition =====*/

const popoverPositionerClasses = joinStyles(twPositionerStyles);
const popoverContentClasses = joinStyles(twContentStyles);
const popoverTitleClasses = joinStyles(twTitleStyles);

export { popoverPositionerClasses, popoverContentClasses, popoverTitleClasses };
