import { LightbulbIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "#/lib/utils";

/*===== Kicker =====*/

/**
 * The small label above a title or a value, like the reference's «CIRCLE OF FIFTHS» or «TEMPO». Capitals and wide
 * tracking only in left-to-right text: letter spacing breaks Persian letters apart, and Persian has no capitals.
 */
export function Kicker({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("text-kicker text-muted-foreground ltr:tracking-wider ltr:uppercase", className)}>
      {children}
    </span>
  );
}

/*===== Hint =====*/

/** One short line on how to use what is in front of the reader («Pick a building to open its map»). */
export function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-body-sm text-muted-foreground">
      <LightbulbIcon aria-hidden className="mt-0.75 size-4 shrink-0 text-brand-text" />
      <span>{children}</span>
    </p>
  );
}

/*===== Page Header =====*/

type PageHeaderProps = {
  /** The area of the app the page belongs to (`m.section_monitor()`), shown above the title. */
  kicker?: string;
  title: ReactNode;
  /** What the page shows, in a sentence or two. */
  intro?: ReactNode;
  /** How to use the page, as a `Hint` line under the intro. */
  hint?: ReactNode;
  /** The page's actions, at the end of the title row (wrapping under it on phones). */
  actions?: ReactNode;
  /** Anything else under the title, such as when the data was last read. */
  children?: ReactNode;
};

/** The top of every page: kicker, `h1`, intro, a hint and the page's actions. */
export function PageHeader({ kicker, title, intro, hint, actions, children }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        {kicker && (
          <Kicker className="flex items-center gap-2">
            {/* The mint dot: the panel is live, like the reference's lit readouts. */}
            <span aria-hidden className="size-1.5 rounded-full bg-primary" />
            {kicker}
          </Kicker>
        )}
        <h1 className="text-h1">{title}</h1>
        {intro && <p className="max-w-prose text-body text-muted-foreground">{intro}</p>}
        {hint && <Hint>{hint}</Hint>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
