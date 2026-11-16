import { createFileRoute } from "@tanstack/react-router";

import { pageMeta } from "#/lib/seo";
import { m } from "#/paraglide/messages";

/*===== Route =====*/
// Behind sign-in (`app_layout`), so search engines never see it. Becomes the campus map (PLAN.md 3.7) in Phase 3.
export const Route = createFileRoute("/_site-layout/_app-layout/")({
  head: (args) => pageMeta({ args, index: false }),
  component: Home,
});

/*===== Home =====*/
function Home() {
  return (
    <section className="mx-auto flex max-w-site flex-col items-start gap-6 px-4 py-20 sm:px-6">
      <h1 className="text-display">{m.site_name()}</h1>
      <p className="max-w-xl text-body-lg text-muted-foreground">{m.home_intro()}</p>
    </section>
  );
}
