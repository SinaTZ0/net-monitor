import { cva } from "class-variance-authority";
import { composeStyles, defineStyles, joinStyles } from "../styles";

// The app's navigation rail, from shadcn's sidebar. Sides are logical (`start` / `end`), so a `start` sidebar sits on
// the right in Persian and on the left in English. Its items are tiles like the segmented tray's: the current page is a
// raised tile with a mint tick on its inner edge and a mint icon.

/*===== Wrapper and Frame =====*/

const twWrapperStyles = defineStyles({
  layout: "group/sidebar-wrapper flex w-full",
  geometry: "min-h-svh",
  appearance: "has-data-[variant=inset]:bg-sidebar",
});

/** `collapsible="none"`: a plain column, never collapsing. */
const twStaticStyles = defineStyles({
  layout: "flex h-full flex-col",
  geometry: "w-(--sidebar-width)",
  appearance: "bg-sidebar text-sidebar-foreground",
});

/** The phone sheet: the same column in a `start` or `end` sheet. */
const twMobileStyles = defineStyles({
  geometry: "w-(--sidebar-width) gap-0 p-0",
  appearance: "bg-sidebar text-sidebar-foreground",
});

const twRootStyles = defineStyles({
  layout: "group peer hidden md:block",
  appearance: "text-sidebar-foreground",
});

/** Holds the sidebar's width in the page's flow, since the sidebar itself is fixed. */
const twGapStyles = defineStyles({
  layout: "relative",
  geometry:
    "w-(--sidebar-width) group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[collapsible=offcanvas]:w-0 group-data-[variant=floating]:group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+--spacing(4))] group-data-[variant=inset]:group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+--spacing(4))]",
  appearance: "bg-transparent",
  interaction: "transition-[width] duration-200 ease-linear",
  motion: "motion-reduce:transition-none",
});

const twContainerStyles = defineStyles({
  layout: "fixed inset-y-0 z-10 hidden md:flex",
  geometry:
    "h-svh w-(--sidebar-width) group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[variant=floating]:p-2 group-data-[variant=floating]:group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+--spacing(4)+2px)] group-data-[variant=inset]:p-2 group-data-[variant=inset]:group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+--spacing(4)+2px)]",
  // A `sidebar` variant draws its inner edge; floating and inset ones are rounded panels instead.
  geometrySide:
    "data-[side=end]:inset-e-0 group-data-[variant=sidebar]:data-[side=end]:border-s data-[side=start]:inset-s-0 group-data-[variant=sidebar]:data-[side=start]:border-e",
  appearance: "border-sidebar-border",
  // Off-canvas: slides out past its own edge.
  state:
    "data-[side=end]:group-data-[collapsible=offcanvas]:-inset-e-(--sidebar-width) data-[side=start]:group-data-[collapsible=offcanvas]:-inset-s-(--sidebar-width)",
  interaction: "transition-[inset-inline-start,inset-inline-end,width] duration-200 ease-linear",
  motion: "motion-reduce:transition-none",
});

const twInnerStyles = defineStyles({
  layout: "flex size-full flex-col",
  geometry: "group-data-[variant=floating]:rounded-xl",
  appearance:
    "bg-sidebar group-data-[variant=floating]:shadow-sm group-data-[variant=floating]:ring-1 group-data-[variant=floating]:ring-sidebar-border",
});

/** A thin grip on the sidebar's inner edge that toggles it on click. */
const twRailStyles = defineStyles({
  layout: "absolute inset-y-0 z-20 hidden sm:flex",
  geometry:
    "w-4 group-data-[side=end]:-inset-s-2 group-data-[side=start]:-inset-e-2 after:absolute after:inset-y-0 after:start-1/2 after:w-0.5",
  appearance: "hover:after:bg-sidebar-border",
  interaction:
    "cursor-ew-resize transition-all ease-linear group-data-[collapsible=offcanvas]:after:start-full hover:group-data-[collapsible=offcanvas]:bg-sidebar",
  motion: "motion-reduce:transition-none",
});

/** The page beside the sidebar. */
const twInsetStyles = defineStyles({
  layout: "relative flex w-full min-w-0 flex-1 flex-col",
  geometry:
    "md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:ms-0 md:peer-data-[variant=inset]:rounded-xl md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ms-2",
  appearance: "bg-background md:peer-data-[variant=inset]:shadow-sm",
});

/*===== Sections =====*/

const twInputStyles = defineStyles({
  geometry: "h-9 w-full",
  appearance: "shadow-none",
});

// The header lines up with the page's top bar: the same height and bottom edge.
const twHeaderStyles = defineStyles({
  layout: "flex flex-col justify-center gap-2",
  geometry: "min-h-16 border-b p-2",
  appearance: "border-sidebar-border",
});

const twFooterStyles = defineStyles({
  layout: "flex flex-col gap-2",
  geometry: "border-t p-2",
  appearance: "border-sidebar-border",
});

const twSeparatorStyles = defineStyles({
  geometry: "mx-2 w-auto",
  appearance: "bg-sidebar-border",
});

const twContentStyles = defineStyles({
  layout: "flex min-h-0 flex-1 flex-col gap-2 overflow-auto group-data-[collapsible=icon]:overflow-hidden",
  geometry: "py-2",
});

const twGroupStyles = defineStyles({
  layout: "relative flex w-full min-w-0 flex-col",
  geometry: "p-2",
});

// A kicker, like the page headers' (`Kicker`): capitals and tracking in English only, since letter spacing breaks
// Persian's joined letters. Collapsed to icons it fades out and gives its height back.
const twGroupLabelStyles = defineStyles({
  layout: "flex shrink-0 items-center",
  geometry: "h-8 rounded-md px-3 group-data-[collapsible=icon]:-mt-8",
  typography: "text-kicker ltr:tracking-wider ltr:uppercase",
  appearance: "text-muted-foreground group-data-[collapsible=icon]:opacity-0",
  interaction: "transition-[margin,opacity] duration-200 ease-linear",
  focus: "outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
  motion: "motion-reduce:transition-none",
  icon: "[&>svg]:size-3.5 [&>svg]:shrink-0",
});

const twGroupActionStyles = defineStyles({
  layout: "absolute inset-e-3 top-3.5 flex items-center justify-center group-data-[collapsible=icon]:hidden",
  geometry: "aspect-square w-5 rounded-sm p-0 after:absolute after:-inset-2 md:after:hidden",
  appearance: "text-sidebar-foreground",
  hover: "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
  focus: "outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
  interaction: "transition-transform",
  icon: "[&>svg]:size-3.5 [&>svg]:shrink-0",
});

const twGroupContentStyles = defineStyles({
  geometry: "w-full",
  typography: "text-body-sm",
});

/*===== Menu =====*/

const twMenuStyles = defineStyles({ layout: "flex w-full min-w-0 flex-col gap-1" });

const twMenuItemStyles = defineStyles({ layout: "group/menu-item relative" });

const twMenuButtonShared = defineStyles({
  layout: "peer/menu-button group/menu-button relative flex w-full items-center gap-3 overflow-hidden",
  geometry:
    "rounded-md px-3 group-has-data-[sidebar=menu-action]/menu-item:pe-8 group-data-[collapsible=icon]:size-10! group-data-[collapsible=icon]:p-3!",
  typography: "text-start text-nav",
  appearance: "text-muted-foreground",
  interaction: "transition-[width,height,padding,background-color,color] duration-150",
  hover: "hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
  focus:
    "outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
  active: "active:bg-sidebar-accent active:text-sidebar-accent-foreground",
  disabled:
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
  // The current page: a raised tile, a mint tick on its inner edge (`before:`) and a mint icon.
  state:
    "before:absolute before:inset-y-2.5 before:start-0 before:w-0.5 before:rounded-full before:bg-primary before:opacity-0 data-open:hover:bg-sidebar-accent data-open:hover:text-sidebar-accent-foreground data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground data-active:shadow-sm data-active:before:opacity-100",
  motion: "motion-reduce:transition-none",
  icon: "[&_svg]:size-4 [&_svg]:shrink-0 data-active:[&_svg]:text-brand-text [&>span:last-child]:truncate",
});

const twMenuButtonVariant = defineStyles({
  default: {},
  outline: {
    appearance: "bg-background ring-1 ring-sidebar-border",
    hover: "hover:ring-sidebar-accent",
  },
});

// Every size keeps the 40px tap target except `sm`, which is for dense secondary lists.
const twMenuButtonSize = defineStyles({
  default: { geometry: "h-10" },
  sm: { geometry: "h-8", typography: "text-caption" },
  lg: { geometry: "h-14 group-data-[collapsible=icon]:p-0!" },
});

const sidebarMenuButtonVariants = cva(joinStyles(twMenuButtonShared), {
  variants: {
    variant: composeStyles(twMenuButtonVariant),
    size: composeStyles(twMenuButtonSize),
  },
  defaultVariants: { variant: "default", size: "default" },
});

const twMenuActionStyles = defineStyles({
  layout: "absolute inset-e-1 top-2.5 flex items-center justify-center group-data-[collapsible=icon]:hidden",
  geometry:
    "aspect-square w-5 rounded-sm p-0 peer-data-[size=lg]/menu-button:top-4.5 peer-data-[size=sm]/menu-button:top-1.5 after:absolute after:-inset-2 md:after:hidden",
  appearance: "text-sidebar-foreground peer-hover/menu-button:text-sidebar-accent-foreground",
  hover: "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
  focus: "outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid",
  interaction: "transition-transform",
  icon: "[&>svg]:size-3.5 [&>svg]:shrink-0",
});

const twMenuActionHoverStyles = defineStyles({
  state:
    "group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 peer-data-active/menu-button:text-sidebar-accent-foreground aria-expanded:opacity-100 md:opacity-0",
});

const twMenuBadgeStyles = defineStyles({
  layout:
    "pointer-events-none absolute inset-e-1 top-2.5 flex items-center justify-center select-none group-data-[collapsible=icon]:hidden",
  geometry:
    "h-5 min-w-5 rounded-sm px-1 peer-data-[size=lg]/menu-button:top-4.5 peer-data-[size=sm]/menu-button:top-1.5",
  typography: "text-caption font-medium tabular-nums",
  appearance:
    "text-sidebar-foreground peer-hover/menu-button:text-sidebar-accent-foreground peer-data-active/menu-button:text-sidebar-accent-foreground",
});

const twMenuSkeletonStyles = defineStyles({
  layout: "flex items-center gap-3",
  geometry: "h-10 rounded-md px-3",
});

const twMenuSkeletonBarStyles = defineStyles({
  appearance: "animate-pulse rounded-sm bg-muted",
  motion: "motion-reduce:animate-none",
});

const twMenuSubStyles = defineStyles({
  layout: "flex min-w-0 flex-col gap-1 group-data-[collapsible=icon]:hidden",
  geometry: "mx-4.5 border-s px-2.5 py-0.5",
  appearance: "border-sidebar-border",
});

const twMenuSubItemStyles = defineStyles({ layout: "group/menu-sub-item relative" });

const twMenuSubButtonStyles = defineStyles({
  layout: "flex min-w-0 items-center gap-2 overflow-hidden group-data-[collapsible=icon]:hidden",
  geometry: "h-8 rounded-md px-3",
  typography: "data-[size=md]:text-body-sm data-[size=sm]:text-caption",
  appearance: "text-muted-foreground data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground",
  hover: "hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
  focus:
    "outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
  active: "active:bg-sidebar-accent active:text-sidebar-accent-foreground",
  disabled:
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
  icon: "[&>span:last-child]:truncate [&>svg]:size-3.5 [&>svg]:shrink-0 data-active:[&>svg]:text-brand-text",
});

/*===== Exports =====*/

export const sidebarWrapperClasses = joinStyles(twWrapperStyles);
export const sidebarStaticClasses = joinStyles(twStaticStyles);
export const sidebarMobileClasses = joinStyles(twMobileStyles);
export const sidebarRootClasses = joinStyles(twRootStyles);
export const sidebarGapClasses = joinStyles(twGapStyles);
export const sidebarContainerClasses = joinStyles(twContainerStyles);
export const sidebarInnerClasses = joinStyles(twInnerStyles);
export const sidebarRailClasses = joinStyles(twRailStyles);
export const sidebarInsetClasses = joinStyles(twInsetStyles);
export const sidebarInputClasses = joinStyles(twInputStyles);
export const sidebarHeaderClasses = joinStyles(twHeaderStyles);
export const sidebarFooterClasses = joinStyles(twFooterStyles);
export const sidebarSeparatorClasses = joinStyles(twSeparatorStyles);
export const sidebarContentClasses = joinStyles(twContentStyles);
export const sidebarGroupClasses = joinStyles(twGroupStyles);
export const sidebarGroupLabelClasses = joinStyles(twGroupLabelStyles);
export const sidebarGroupActionClasses = joinStyles(twGroupActionStyles);
export const sidebarGroupContentClasses = joinStyles(twGroupContentStyles);
export const sidebarMenuClasses = joinStyles(twMenuStyles);
export const sidebarMenuItemClasses = joinStyles(twMenuItemStyles);
export const sidebarMenuActionClasses = joinStyles(twMenuActionStyles);
export const sidebarMenuActionHoverClasses = joinStyles(twMenuActionHoverStyles);
export const sidebarMenuBadgeClasses = joinStyles(twMenuBadgeStyles);
export const sidebarMenuSkeletonClasses = joinStyles(twMenuSkeletonStyles);
export const sidebarMenuSkeletonBarClasses = joinStyles(twMenuSkeletonBarStyles);
export const sidebarMenuSubClasses = joinStyles(twMenuSubStyles);
export const sidebarMenuSubItemClasses = joinStyles(twMenuSubItemStyles);
export const sidebarMenuSubButtonClasses = joinStyles(twMenuSubButtonStyles);

export { sidebarMenuButtonVariants, twMenuButtonSize, twMenuButtonVariant };
