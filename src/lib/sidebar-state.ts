import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

import { SIDEBAR_COOKIE_NAME } from "#/components/primitive/sidebar/sidebar";

/*===== Sidebar State =====*/

/**
 * Whether the sidebar starts open, from the cookie its toggle writes. Read on the server for the first render, so a
 * collapsed sidebar is already collapsed in the server's HTML (no jump when the page hydrates), and from
 * `document.cookie` on later navigations. Open unless the cookie says `false`. A cookie of the browser's own, not
 * server data, so no procedure: like `src/orpc/client.ts`, the server branch never reaches the browser's bundle.
 */
export const readSidebarOpen = createIsomorphicFn()
  .server(() => getCookie(SIDEBAR_COOKIE_NAME) !== "false")
  .client(() => !document.cookie.split("; ").includes(`${SIDEBAR_COOKIE_NAME}=false`));
