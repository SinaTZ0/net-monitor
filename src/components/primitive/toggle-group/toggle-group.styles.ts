import { defineStyles, joinStyles } from "../styles";

/*===== Group Styles =====*/

// `--gap` is the `spacing` prop, in spacing steps: 0 joins the items into one bar.
const twGroupStyles = defineStyles({
  layout:
    "group/toggle-group flex w-fit flex-row items-center gap-[--spacing(var(--gap))] data-vertical:flex-col data-vertical:items-stretch",
  geometry: "data-[spacing=0]:data-[variant=outline]:rounded-md",
});

/*===== Item Styles =====*/

const twItemStyles = defineStyles({
  layout: "shrink-0 focus:z-10 focus-visible:z-10",
  geometry:
    "group-data-[spacing=0]/toggle-group:rounded-none group-data-horizontal/toggle-group:data-[spacing=0]:first:rounded-s-md group-data-vertical/toggle-group:data-[spacing=0]:first:rounded-t-md group-data-horizontal/toggle-group:data-[spacing=0]:last:rounded-e-md group-data-vertical/toggle-group:data-[spacing=0]:last:rounded-b-md",
  geometryJoined:
    "group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:border-s-0 group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:border-t-0 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:first:border-s group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:first:border-t",
});

/*===== Class Composition =====*/

const toggleGroupClasses = joinStyles(twGroupStyles);
const toggleGroupItemClasses = joinStyles(twItemStyles);

export { toggleGroupClasses, toggleGroupItemClasses };
