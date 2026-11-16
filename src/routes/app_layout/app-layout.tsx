import { createFileRoute, redirect } from "@tanstack/react-router";

import { orpc } from "#/orpc/client";

/*===== Guard =====*/
/**
 * Every page of the app sits below this layout, so every page needs a signed-in user (PLAN.md 3.7: no public pages).
 * Signed out (or blocked, which `session.viewer` signs out): sign in, then come back to this page, query string
 * included.
 *
 * Any role may pass: admin-only pages get a guard layout of their own. A role check here would have nowhere to send a
 * role it refuses, since every role's home (`roleHomePath`) is below it. This guard only shapes navigation. The data
 * is protected where it is served: oRPC procedures check the session and role again (`requireUserMiddleware`,
 * `requireRoleMiddleware`).
 */
export const Route = createFileRoute("/_site-layout/_app-layout")({
  beforeLoad: async ({ context, location }) => {
    const viewer = await context.queryClient.ensureQueryData(orpc.session.viewer.queryOptions());
    if (!viewer) throw redirect({ to: "/auth", search: { redirectTo: location.href } });
    return { viewer };
  },
});
