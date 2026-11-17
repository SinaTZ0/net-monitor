import { ActivityIcon } from "lucide-react";

import { cn } from "#/lib/utils";

/*===== Brand Mark =====*/

/**
 * The app's mark: a lit mint tile with a pulse line, like the reference's play button. Decorative: the app's name
 * always stands beside it as text. The favicon (`public/favicon.svg`, and `favicon.ico` drawn from it) is the same
 * pulse, bolder and larger in its tile so it still reads at 16 px: change both together.
 */
export function BrandMark({ size = "default" }: { size?: "default" | "lg" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-md bg-primary text-primary-foreground shadow-glow",
        size === "lg" ? "size-12" : "size-10",
      )}
    >
      <ActivityIcon className={cn("stroke-2", size === "lg" ? "size-6" : "size-5")} />
    </span>
  );
}
