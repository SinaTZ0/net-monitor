import type { ComponentProps } from "react";

import { cn } from "#/lib/utils";

/*===== Live Dot =====*/

/**
 * A mint dot that pings while a job runs (a range search, a set-up, a check), in place of a spinner beside its
 * progress text; still with reduced motion. Decorative: the text beside it says what is running. Pass `data-icon`
 * inside a Button, like an icon.
 */
export function LiveDot({ className, ...props }: Omit<ComponentProps<"span">, "children">) {
  return (
    <span aria-hidden className={cn("relative flex size-2.5 shrink-0", className)} {...props}>
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-75 motion-reduce:animate-none" />
      <span className="relative inline-flex size-2.5 rounded-full bg-primary" />
    </span>
  );
}
