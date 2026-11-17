import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet, useMatches } from "@tanstack/react-router";
import { createElement, useEffect } from "react";

import { SidebarInset, SidebarProvider } from "#/components/primitive/sidebar/sidebar";
import { SiteHeader } from "#/components/shared/site-header/site-header";
import { SiteSidebar } from "#/components/shared/site-sidebar/site-sidebar";
import { setReportedUser } from "#/lib/error-reporting.browser";
import { readSidebarOpen } from "#/lib/sidebar-state";
import { orpc } from "#/orpc/client";
import { TerminalDock } from "#/routes/site_layout/components/terminal-dock";
import { m } from "#/paraglide/messages";

/*===== Route =====*/
export const Route = createFileRoute("/_site-layout")({
  // The header and sidebar need the viewer on every page, so it is loaded before any page renders. The sidebar's saved
  // width comes from its cookie, so the server already renders it open or collapsed.
  beforeLoad: async ({ context }) => {
    await context.queryClient.ensureQueryData(orpc.session.viewer.queryOptions());
    return { sidebarOpen: readSidebarOpen() };
  },
  component: SiteLayout,
});

/*===== Site Layout =====*/

/**
 * The chrome shared by every page, like the reference's instrument: the navigation in a sidebar on the reading-start
 * edge (signed-in users only), and beside it a top bar of settings over the page's `main` landmark.
 */
function SiteLayout() {
  const { data: viewer } = useSuspenseQuery(orpc.session.viewer.queryOptions());
  const { sidebarOpen } = Route.useRouteContext();
  // A page's own tools for the top bar (`staticData.topBar`), once it has loaded: until then, and when it fails or
  // isn't found, the bar has only the settings.
  const PageTools = useMatches({
    select: (matches) =>
      matches.findLast((match) => match.status === "success" && match.staticData.topBar)?.staticData.topBar,
  });
  // A module-level component from the route's options, so its identity is stable: not one made during render.
  const tools = PageTools ? createElement(PageTools) : null;
  const userId = viewer?.id ?? null;

  /*------ Error Reports ------*/
  // Browser reports carry the signed-in user's ID, like the server's (docs/backend/logging.md → User ID). Sign-in and
  // sign-out invalidate the viewer query, which updates it.
  useEffect(() => setReportedUser(userId), [userId]);

  return (
    <SidebarProvider defaultOpen={sidebarOpen}>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-button text-primary-foreground focus:not-sr-only focus:fixed focus:inset-s-4 focus:top-4"
      >
        {m.common_skip_to_content()}
      </a>
      {viewer && <SiteSidebar viewer={viewer} />}
      {/* A `div`: the page's `main` sits below the top bar, inside it. */}
      <SidebarInset render={<div />}>
        <SiteHeader viewer={viewer} tools={tools} />
        <main id="main" className="flex-1">
          <Outlet />
        </main>
        {/* Terminals opened from a device's menu (admins only), kept open from page to page. */}
        {viewer?.role === "admin" && <TerminalDock />}
      </SidebarInset>
    </SidebarProvider>
  );
}
