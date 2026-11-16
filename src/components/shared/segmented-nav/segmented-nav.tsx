import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

/*===== Segmented Nav =====*/
// A row of links in a recessed tray, like the reference's view switcher (Arrangement · Piano roll · Chord strip): the
// current page is a raised tile with a mint tick under its label. For links between pages; switching views inside one
// page is the `Tabs` primitive.

/**
 * The classes for one link in the tray. The router's `<Link>` sets `aria-current="page"` on the current one, which
 * these style.
 */
export const segmentLinkClasses =
  "relative inline-flex h-10 shrink-0 items-center gap-2 rounded-md px-3 text-nav text-muted-foreground outline-none transition-colors duration-150 after:absolute after:inset-x-3 after:bottom-1 after:h-0.5 after:rounded-full after:bg-primary after:opacity-0 hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid aria-[current=page]:bg-accent aria-[current=page]:text-foreground aria-[current=page]:shadow-sm aria-[current=page]:after:opacity-100 motion-reduce:transition-none [&_svg]:size-4 [&_svg]:shrink-0";

/** The tray: a `nav` landmark named by `label`, holding links styled with `segmentLinkClasses`. */
export function SegmentedNav({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <nav
      aria-label={label}
      className={cn(
        "flex w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-lg bg-muted p-1 ring-1 ring-border",
        className,
      )}
    >
      {children}
    </nav>
  );
}
