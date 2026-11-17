import { defineStyles, joinStyles } from "../styles";

/*===== Group Styles =====*/

const twGroupStyles = defineStyles({
  layout: "flex h-full w-full aria-[orientation=vertical]:flex-col",
});

/*===== Handle Styles =====*/

// The visible line is a pixel wide; `after:` widens what the pointer can grab without moving the line.
const twHandleStyles = defineStyles({
  layout:
    "relative flex items-center justify-center after:absolute after:inset-y-0 after:inset-s-1/2 after:w-1 after:-translate-x-1/2 rtl:after:translate-x-1/2",
  geometry: "w-px aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full",
  geometryHorizontal:
    "aria-[orientation=horizontal]:after:inset-s-0 aria-[orientation=horizontal]:after:h-1 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2 rtl:aria-[orientation=horizontal]:after:translate-x-0 [&[aria-orientation=horizontal]>div]:rotate-90",
  appearance: "bg-border ring-offset-background",
  focus: "focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden",
  // The library sets `data-separator` (`hover`, `active` while dragged): CSS `:hover` would end mid-drag.
  state: "data-[separator=active]:bg-ring data-[separator=hover]:bg-ring/60",
});

// The grip drawn on the line when `withHandle` is set.
const twGripStyles = defineStyles({
  layout: "z-10 flex shrink-0",
  geometry: "h-6 w-1 rounded-full",
  appearance: "bg-border",
});

/*===== Class Composition =====*/

const resizablePanelGroupClasses = joinStyles(twGroupStyles);
const resizableHandleClasses = joinStyles(twHandleStyles);
const resizableGripClasses = joinStyles(twGripStyles);

export { resizablePanelGroupClasses, resizableHandleClasses, resizableGripClasses };
