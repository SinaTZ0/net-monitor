import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { z } from "zod";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { BrandMark } from "#/components/shared/brand-mark/brand-mark";
import { Kicker } from "#/components/shared/page-header/page-header";
import { localizedPath } from "#/lib/locale";
import { redirectToParam } from "#/lib/search-params";
import { pageMeta } from "#/lib/seo";
import { roleHomePath } from "#/lib/viewer";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";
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
    <div className="mx-auto flex max-w-md flex-col gap-6 px-4 py-12">
      {/* The app's mark over the form, so the page says where it signs in to before the header is read. */}
      <div className="flex items-center gap-3">
        <BrandMark size="lg" />
        <Kicker>{m.site_name()}</Kicker>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-h2">{m.auth_heading()}</h1>
          </CardTitle>
          <CardDescription>{m.auth_intro()}</CardDescription>
        </CardHeader>
        <CardContent>
          {/* Sign-in only: an admin creates the accounts (`src/lib/auth.server.ts`). */}
          <SignInForm onSuccess={() => void goOn()} />
        </CardContent>
      </Card>
    </div>
  );
}
