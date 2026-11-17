import { defineStyles, joinStyles } from "../styles";

/*===== Popup =====*/

const twContentStyles = defineStyles({
  layout:
    "z-50 max-h-(--available-height) w-(--anchor-width) min-w-48 origin-(--transform-origin) overflow-x-hidden overflow-y-auto outline-none",
  geometry: "rounded-md p-1",
  appearance: "bg-popover text-popover-foreground shadow-md ring-1 ring-border",
  state:
    "duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:overflow-hidden data-closed:fade-out-0 data-closed:zoom-out-95",
  stateSide:
    "data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-start-2 data-[side=inline-start]:slide-in-from-end-2 data-[side=top]:slide-in-from-bottom-2",
  motion: "motion-reduce:animate-none",
});

const twSubContentStyles = defineStyles({
  layout: "w-auto min-w-24",
});

/*===== Items =====*/

// Rows are at least 40px tall (the tap-target floor). Selected and focused rows take the quiet `accent` wash.
const twItemStyles = defineStyles({
  layout: "group/dropdown-menu-item relative flex items-center gap-2",
  // A row with a media tile (`DropdownMenuItemMedia`) keeps a wider gap between the tile and its words.
  geometry: "min-h-10 rounded-sm px-3 py-2 has-data-[slot=dropdown-menu-item-media]:gap-3 data-inset:ps-8",
  typography: "text-body-sm",
  interaction: "cursor-default outline-hidden select-none",
  focus: "focus:bg-accent focus:text-accent-foreground",
  disabled: "data-disabled:pointer-events-none data-disabled:opacity-45",
  // A link item to the page being shown (the narrow-screen navigation) is marked like the inline nav's current link.
  state:
    "aria-[current=page]:font-medium aria-[current=page]:text-brand-text data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive-surface",
  icon: "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
});

/*------ Item Parts ------*/
// An action that needs a word of explanation: its icon in a small recessed tile, a title, and a line saying what it does.
// While the row is focused the tile lights mint, the one lit thing in the menu.
const twItemMediaStyles = defineStyles({
  layout: "grid shrink-0 place-items-center",
  geometry: "size-8 rounded-md",
  appearance: "bg-muted text-muted-foreground ring-1 ring-border",
  state:
    "group-focus/dropdown-menu-item:bg-card group-focus/dropdown-menu-item:text-brand-text group-focus/dropdown-menu-item:ring-primary/50",
  motion: "transition-colors duration-100 motion-reduce:transition-none",
  // Smaller than a plain row's icon; `!` because the row's own icon size reaches it too.
  icon: "[&>svg]:size-4!",
});

const twItemContentStyles = defineStyles({
  layout: "flex min-w-0 flex-col gap-0.5",
});

const twItemTitleStyles = defineStyles({
  typography: "font-medium",
});

const twItemDescriptionStyles = defineStyles({
  typography: "text-caption",
  appearance: "text-muted-foreground group-focus/dropdown-menu-item:text-accent-foreground/80",
});

const twSubTriggerStyles = defineStyles({
  state:
    "data-popup-open:bg-accent data-popup-open:text-accent-foreground data-open:bg-accent data-open:text-accent-foreground",
});

// Checkbox and radio rows reserve the inline-end column for their indicator.
const twIndicatorItemStyles = defineStyles({
  geometry: "pe-9",
});

const twIndicatorStyles = defineStyles({
  layout: "pointer-events-none absolute inset-e-3 flex items-center justify-center",
});

const twLabelStyles = defineStyles({
  geometry: "px-3 py-2 data-inset:ps-8",
  typography: "text-caption",
  appearance: "text-muted-foreground",
  // The menu's heading (what the menu is for, e.g. a device's name): a darker band across the popup's top, flush with
  // its edges, with a rule between it and the items. `muted` is a shade darker than `popover` in both themes. Its
  // contents sit in a wrapping row, so a header can be a card: an icon tile, the name, a badge, a note under them.
  stateHeader:
    "data-[variant=header]:-mx-1 data-[variant=header]:-mt-1 data-[variant=header]:mb-1 data-[variant=header]:flex data-[variant=header]:flex-wrap data-[variant=header]:items-center data-[variant=header]:gap-x-3 data-[variant=header]:gap-y-2 data-[variant=header]:rounded-t-md data-[variant=header]:border-b data-[variant=header]:bg-muted data-[variant=header]:px-4 data-[variant=header]:py-3 data-[variant=header]:font-medium data-[variant=header]:text-foreground",
});

// A note under the items (a tip, a shortcut): the header's band again, at the bottom, quieter.
const twFooterStyles = defineStyles({
  layout: "flex flex-wrap items-center gap-1.5",
  geometry: "-mx-1 mt-1 -mb-1 rounded-b-md border-t px-4 py-2",
  typography: "text-caption",
  appearance: "bg-muted text-muted-foreground",
});

const twSeparatorStyles = defineStyles({
  geometry: "-mx-1 my-1 h-px",
  appearance: "bg-border",
});

const twShortcutStyles = defineStyles({
  layout: "ms-auto",
  typography: "text-caption tracking-widest",
  appearance: "text-muted-foreground group-focus/dropdown-menu-item:text-accent-foreground",
});

export const dropdownMenuContentClasses = joinStyles(twContentStyles);
export const dropdownMenuSubContentClasses = joinStyles(twSubContentStyles);
export const dropdownMenuItemClasses = joinStyles(twItemStyles);
export const dropdownMenuSubTriggerClasses = joinStyles({ ...twItemStyles, ...twSubTriggerStyles });
export const dropdownMenuIndicatorItemClasses = joinStyles({ ...twItemStyles, ...twIndicatorItemStyles });
export const dropdownMenuIndicatorClasses = joinStyles(twIndicatorStyles);
export const dropdownMenuItemMediaClasses = joinStyles(twItemMediaStyles);
export const dropdownMenuItemContentClasses = joinStyles(twItemContentStyles);
export const dropdownMenuItemTitleClasses = joinStyles(twItemTitleStyles);
export const dropdownMenuItemDescriptionClasses = joinStyles(twItemDescriptionStyles);
export const dropdownMenuFooterClasses = joinStyles(twFooterStyles);
export const dropdownMenuLabelClasses = joinStyles(twLabelStyles);
export const dropdownMenuSeparatorClasses = joinStyles(twSeparatorStyles);
export const dropdownMenuShortcutClasses = joinStyles(twShortcutStyles);
