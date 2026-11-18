import { Link, useMatches } from "@tanstack/react-router";
import { KeyRoundIcon, LogOutIcon, UserIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#/components/primitive/dropdown-menu/dropdown-menu";
import { SidebarTrigger } from "#/components/primitive/sidebar/sidebar";
import { BrandMark } from "#/components/shared/brand-mark/brand-mark";
import { LocaleSwitcher } from "#/components/shared/locale-switcher/locale-switcher";
import { ChangePasswordSheet } from "#/components/shared/site-header/change-password-sheet";
import { ThemeToggle } from "#/components/shared/theme-toggle/theme-toggle";
import { useLocaleLinks } from "#/hooks/use-locale-links";
import { useSignOut } from "#/hooks/use-sign-out";
import { PASSWORD_CHANGE_ROLES } from "#/lib/auth-constants";
import { cn } from "#/lib/utils";
import type { Viewer } from "#/orpc/session/contract";
import { m } from "#/paraglide/messages";

/*===== Account =====*/

function AccountMenu({ viewer }: { viewer: Viewer }) {
  const signOut = useSignOut();
  const [changingPassword, setChangingPassword] = useState(false);
  const mayChangePassword = PASSWORD_CHANGE_ROLES.some((role) => role === viewer.role);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={m.nav_account()} />}>
          <UserIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              <span className="block text-foreground">{viewer.name}</span>
              <span dir="ltr" className="block text-start">
                {viewer.email}
              </span>
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          {mayChangePassword && (
            <DropdownMenuItem onClick={() => setChangingPassword(true)}>
              <KeyRoundIcon />
              {m.password_menu()}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={signOut.isPending} onClick={() => signOut.mutate()}>
            <LogOutIcon />
            {m.nav_sign_out()}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Beside the menu, not in it: the menu closes as the item is chosen, and would take the sheet with it. */}
      {mayChangePassword && (
        <ChangePasswordSheet open={changingPassword} email={viewer.email} onOpenChange={setChangingPassword} />
      )}
    </>
  );
}

/*===== Site Header =====*/

/**
 * The top bar beside the sidebar: the page's own tools when it has some (`tools`, from the route's `staticData.topBar`),
 * then the settings (language, theme, account, or a sign-in button for visitors). The navigation lives in the sidebar
 * (`SiteSidebar`). On phones the bar also holds the sidebar's toggle and the brand. Below `lg` the page's tools get rows
 * of their own, the bar's full width, so none of them hides off the edge; a visitor has no sidebar, so the brand always
 * shows for them.
 */
export function SiteHeader({ viewer, tools }: { viewer: Viewer | null; tools?: ReactNode }) {
  const localeLinks = useLocaleLinks();
  // On the sign-in page itself, a "Sign in" link would point at the form below it.
  const onSignIn = useMatches({ select: (matches) => matches.some((match) => match.routeId === "/_site-layout/auth") });

  return (
    <header
      className={cn(
        "sticky top-0 z-20 flex h-topbar shrink-0 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur-sm sm:px-4",
        // Rows of tools would hold a third of the screen if the bar stayed put: it scrolls away instead.
        tools && "max-lg:static max-lg:h-auto max-lg:flex-wrap max-lg:gap-y-0",
      )}
    >
      {/*===== Phone Navigation =====*/}
      {viewer && <SidebarTrigger className="md:hidden" />}
      <Link
        to="/"
        className={cn(
          "flex shrink-0 items-center gap-2.5 rounded-md text-h4 text-foreground outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring focus-visible:outline-solid",
          viewer && "md:hidden",
        )}
      >
        <BrandMark />
        {/* Below `sm` the mark stands alone, so the controls fit a 360px phone; the name stays for screen readers. */}
        <span className="max-sm:sr-only">{m.site_name()}</span>
      </Link>

      {/*===== Page Tools =====*/}
      {/* Scrolls sideways when a narrow window can't hold them; the padding keeps focus outlines inside the scroll box.
          `relative`: the tools' `sr-only` texts are absolutely placed, and would otherwise widen the page on phones. A
          container (`@container/tools`): the room left depends on the sidebar too, so the tools size to it, not to the
          window. Below `lg` (phones, and tablets beside the sidebar) they are the bar's own rows under a hairline,
          wrapping rather than scrolling, so each one is in sight. */}
      {tools && (
        <div className="@container/tools relative flex min-w-0 flex-1 items-center gap-3 overflow-x-auto p-1 max-lg:order-last max-lg:-mx-3 max-lg:basis-full max-lg:flex-wrap max-lg:gap-y-2 max-lg:overflow-x-visible max-lg:border-t max-lg:px-3 max-lg:py-2 sm:max-lg:-mx-4 sm:max-lg:px-4">
          {tools}
        </div>
      )}

      {/*===== Settings =====*/}
      <div className={cn("ms-auto flex shrink-0 items-center gap-1", tools && "max-lg:h-topbar lg:border-s lg:ps-2")}>
        <LocaleSwitcher links={localeLinks} />
        <ThemeToggle />
        {viewer ? (
          <AccountMenu viewer={viewer} />
        ) : onSignIn ? null : (
          // A link styled as a button: `<Button render={<Link />}>` would announce it as a button (`role="button"`).
          <Link to="/auth" className={buttonVariants({ size: "sm" })}>
            {m.nav_sign_in()}
          </Link>
        )}
      </div>
    </header>
  );
}
