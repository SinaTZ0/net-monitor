import { defineStyles, joinStyles } from "../styles";

/*===== Skeleton Styles =====*/
// The shape of something still loading: a faint wash of the text colour, so it reads on the page's grey ground and on a
// white panel alike in either theme (`bg-muted` is the ground's own grey by day and disappears on it). It breathes;
// still under reduced motion, where a pulse is movement the reader asked not to see.

const twSkeletonStyles = defineStyles({
  geometry: "rounded-md",
  appearance: "bg-foreground/8",
  motion: "animate-pulse motion-reduce:animate-none",
});

/*===== Class Composition =====*/

const skeletonClasses = joinStyles(twSkeletonStyles);

export { skeletonClasses };
