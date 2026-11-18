import type { ReactNode } from "react";

import { Kicker } from "#/components/shared/page-header/page-header";
import { cn } from "#/lib/utils";

/*===== TV Panel =====*/

/** One of the command center's side panels: a lit kicker for its title, an optional note at the end, its content. */
export function TvPanel({
  title,
  aside,
  className,
  children,
}: {
  title: string;
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn("flex min-h-0 flex-col gap-3 rounded-lg bg-card/80 p-4 shadow-sm ring-1 ring-border", className)}
    >
      <header className="flex items-center justify-between gap-3">
        <h2>
          <Kicker className="flex items-center gap-2 text-body-sm">
            <span aria-hidden className="size-1.5 rounded-full bg-primary shadow-glow" />
            {title}
          </Kicker>
        </h2>
        {aside}
      </header>
      {children}
    </section>
  );
}
