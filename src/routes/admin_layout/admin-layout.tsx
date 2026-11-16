import { createFileRoute, redirect } from "@tanstack/react-router";

/*===== Admin Guard =====*/
/**
 * The pages only admins see (`/settings/...`). Anyone else is sent to the map. This guard only shapes navigation: the
 * procedures behind these pages check the role again (`requireRoleMiddleware("admin")`).
 */
export const Route = createFileRoute("/_site-layout/_app-layout/_admin-layout")({
  beforeLoad: ({ context }) => {
    if (context.viewer.role !== "admin") throw redirect({ to: "/" });
  },
});
