import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { FileCodeIcon, MapIcon, ScrollTextIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { z } from "zod";

import { Kicker } from "#/components/shared/page-header/page-header";
import { localizedPath } from "#/lib/locale";
import { redirectToParam } from "#/lib/search-params";
import { pageMeta } from "#/lib/seo";
import { roleHomePath } from "#/lib/viewer";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";
import { NetworkSketch } from "#/routes/auth/components/network-sketch";
import { SignInForm } from "#/routes/auth/components/sign-in-form";

const searchSchema = z.object({
  redirectTo: redirectToParam,
});

/*===== Route =====*/
export const Route = createFileRoute("/_site-layout/auth")({
  validateSearch: searchSchema,
  beforeLoad: async ({ context, search }) => {
    // Signed-in people have nothing to do here.
    const viewer = await context.queryClient.ensureQueryData(orpc.session.viewer.queryOptions());
    // `href` skips the router's locale prefix, so it's added here (`localizedPath`).
    if (viewer) throw redirect({ href: localizedPath(search.redirectTo ?? roleHomePath(viewer.role)) });
  },
  // Sign-in has nothing to find in search results. After `beforeLoad`, whose result `args` carries
  // (docs/frontend/seo.md).
  head: (args) => pageMeta({ args, title: m.auth_title(), index: false }),
  component: AuthPage,
});

/*===== Page =====*/
// One panel in two halves on a wide window: the form, and beside it on graph paper what the app watches (a sketch of a
// switch tree and its three parts), so the door says where it leads. The header already carries the brand.

const FEATURES: { icon: LucideIcon; text: () => string }[] = [
  { icon: MapIcon, text: m.auth_feature_map },
  { icon: ScrollTextIcon, text: m.auth_feature_log },
  { icon: FileCodeIcon, text: m.auth_feature_archive },
];

function AuthPage() {
  const redirectTo = Route.useSearch({ select: (search) => search.redirectTo });
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // The cached viewer still says "signed out": refetch it first, so the header updates and the next page's guard sees
  // the session. With no page asked for, the fresh viewer's role picks where to land.
  const goOn = async () => {
    await queryClient.invalidateQueries({ queryKey: orpc.session.viewer.key() });
    const viewer = await queryClient.fetchQuery(orpc.session.viewer.queryOptions());
    await navigate({ href: redirectTo ?? roleHomePath(viewer?.role), replace: true });
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 sm:py-16">
      <div className="grid overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-border lg:grid-cols-2">
        {/*===== Form =====*/}
        <section className="flex flex-col gap-6 p-6 sm:p-10">
          <header className="flex flex-col gap-2">
            <Kicker className="flex items-center gap-2">
              {/* The mint dot of every page's kicker: the app is live behind this door. */}
              <span aria-hidden className="size-1.5 rounded-full bg-primary" />
              {m.site_name()}
            </Kicker>
            <h1 className="text-h1">{m.auth_heading()}</h1>
            <p className="text-body text-muted-foreground">{m.auth_intro()}</p>
          </header>
          {/* Sign-in only: an admin creates the accounts (`src/lib/auth.server.ts`). */}
          <SignInForm onSuccess={() => void goOn()} />
        </section>

        {/*===== What's Behind It =====*/}
        {/* Wide windows only: on a phone the form is the page. */}
        <div className="flex flex-col justify-center gap-8 border-s bg-muted/40 bg-grid p-10 max-lg:hidden">
          <NetworkSketch className="w-full max-w-sm self-center" />
          <ul className="flex flex-col gap-4">
            {FEATURES.map(({ icon: Icon, text }) => (
              <li key={text()} className="flex items-center gap-3 text-body-sm">
                <span className="grid size-9 shrink-0 place-items-center rounded-md bg-card text-brand-text shadow-sm ring-1 ring-border">
                  <Icon aria-hidden className="size-4.5" />
                </span>
                {text()}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
