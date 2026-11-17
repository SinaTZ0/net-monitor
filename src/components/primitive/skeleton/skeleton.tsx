import type { ComponentProps } from "react";

import { cn } from "#/lib/utils";
import { skeletonClasses } from "./skeleton.styles";

/*===== Skeleton =====*/

/** A placeholder in the shape of what is loading. Decorative: the region around it says that it is loading. */
function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="skeleton" aria-hidden className={cn(skeletonClasses, className)} {...props} />;
}

export { Skeleton };
