import type { ReactNode } from "react";

import { Kicker } from "#/components/shared/page-header/page-header";

/*===== Page Message =====*/

/**
 * A page that has only something to say: the address points nowhere, or the page broke. `children` are the ways on
 * (a link home, a retry), so nobody is left at a dead end. It brings no `<main>`: inside the site's layout the layout
 * has it, and the root's error screens wrap it in their own.
 */
export function PageMessage({
  title,
  details,
  code,
  children,
}: {
  title: string;
  details: string;
  /** A short code over the title, such as «404», in the reference's small-label style. */
  code?: string;
  children?: ReactNode;
}) {
  return (
    <section className="mx-auto w-full max-w-site px-4 py-12 sm:px-6">
      {/* An empty drawing surface: graph paper around the message, like an unfilled panel in the reference. */}
      <div className="flex flex-col items-start gap-4 rounded-xl bg-card bg-grid px-6 py-16 shadow-sm ring-1 ring-border sm:px-12">
        {code && <Kicker className="text-brand-text">{code}</Kicker>}
        <h1 className="text-h1">{title}</h1>
        <p className="max-w-xl text-body-lg text-muted-foreground">{details}</p>
        {children && <div className="mt-2 flex flex-wrap gap-3">{children}</div>}
      </div>
    </section>
  );
}
