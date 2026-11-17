import { Link, useMatchRoute } from "@tanstack/react-router";
import {
  ArrowLeftRightIcon,
  BellIcon,
  CableIcon,
  CalendarCheckIcon,
  EthernetPortIcon,
  FileCodeIcon,
  ListTreeIcon,
  MapIcon,
  NetworkIcon,
  RepeatIcon,
  ScanSearchIcon,
  ScrollTextIcon,
  ServerIcon,
  UnplugIcon,
  WaypointsIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "#/components/primitive/sidebar/sidebar";
import { BrandMark } from "#/components/shared/brand-mark/brand-mark";
import type { Viewer } from "#/orpc/session/contract";
import { m } from "#/paraglide/messages";

/*===== Navigation =====*/

type NavItem = {
  label: () => string;
  to:
    | "/"
    | "/devices"
    | "/network-tree"
    | "/events"
    | "/availability"
    | "/tools/jack-finder"
    | "/tools/hub-finder"
    | "/tools/find-host"
    | "/tools/ip-conflicts"
    | "/tools/loops"
    | "/tools/unused-ports"
    | "/tools/error-ports"
    | "/configs"
    | "/settings/topology"
    | "/settings/notifications";
  icon: LucideIcon;
};

// Message functions, not their text: called in render, so each request gets its own locale's labels. The admin
// section is shown to admins only (its pages are guarded by `admin_layout` and its procedures).
const MONITOR_ITEMS: NavItem[] = [
  { label: m.nav_home, to: "/", icon: MapIcon },
  { label: m.nav_devices, to: "/devices", icon: ServerIcon },
  { label: m.nav_tree, to: "/network-tree", icon: ListTreeIcon },
  { label: m.nav_events, to: "/events", icon: ScrollTextIcon },
  { label: m.nav_availability, to: "/availability", icon: CalendarCheckIcon },
];

// Small single-purpose pages for the team's everyday chores (PLAN.md 3.12); every user may use them.
const TOOL_ITEMS: NavItem[] = [
  { label: m.nav_jack_finder, to: "/tools/jack-finder", icon: EthernetPortIcon },
  { label: m.nav_hub_finder, to: "/tools/hub-finder", icon: WaypointsIcon },
  { label: m.host_nav, to: "/tools/find-host", icon: ScanSearchIcon },
  { label: m.ipc_nav, to: "/tools/ip-conflicts", icon: ArrowLeftRightIcon },
  { label: m.loop_nav, to: "/tools/loops", icon: RepeatIcon },
  { label: m.unused_nav, to: "/tools/unused-ports", icon: UnplugIcon },
  { label: m.errport_nav, to: "/tools/error-ports", icon: CableIcon },
];

const ADMIN_ITEMS: NavItem[] = [
  { label: m.nav_configs, to: "/configs", icon: FileCodeIcon },
  { label: m.nav_topology, to: "/settings/topology", icon: NetworkIcon },
  { label: m.nav_notifications, to: "/settings/notifications", icon: BellIcon },
];

/*===== Site Sidebar =====*/

/**
 * The app's navigation on the reading-start edge (right in Persian): the brand and its collapse toggle on top, then the
 * monitor pages, the tools and, for admins, the admin pages. Collapses to its icons on wide screens and is a sheet on phones, opened
 * from the top bar's toggle.
 */
export function SiteSidebar({ viewer }: { viewer: Viewer }) {
  return (
    <Sidebar side="start" collapsible="icon">
      {/* One landmark for the brand link and the pages, so a screen reader's list of landmarks reaches both. A column
          like the sidebar's own, so the links still scroll under a fixed brand. */}
      <nav aria-label={m.nav_main()} className="flex min-h-0 flex-1 flex-col">
        {/*===== Brand =====*/}
        <SidebarHeader>
          <div className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center">
            <Link
              to="/"
              className="flex min-w-0 items-center gap-2.5 rounded-md text-h4 text-foreground outline-none group-data-[collapsible=icon]:hidden focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring focus-visible:outline-solid"
            >
              <BrandMark />
              <span className="truncate">{m.site_name()}</span>
            </Link>
            {/* Collapses the column to its icons; in the phone's sheet it closes the sheet. */}
            <SidebarTrigger className="ms-auto group-data-[collapsible=icon]:ms-0" />
          </div>
        </SidebarHeader>

        {/*===== Sections =====*/}
        <SidebarContent>
          <NavGroup label={m.section_monitor()} items={MONITOR_ITEMS} />
          <NavGroup label={m.section_tools()} items={TOOL_ITEMS} />
          {viewer.role === "admin" && <NavGroup label={m.section_admin()} items={ADMIN_ITEMS} />}
        </SidebarContent>
      </nav>
      <SidebarRail />
    </Sidebar>
  );
}

/*===== Group =====*/

function NavGroup({ label, items }: { label: string; items: NavItem[] }) {
  const matchRoute = useMatchRoute();
  const { setOpenMobile } = useSidebar();

  /** The map lives under its own address (`/map/…`), so the map item stays lit there too. */
  const isActive = (to: NavItem["to"]) => {
    if (to === "/") return Boolean(matchRoute({ to: "/" }) || matchRoute({ to: "/map/$buildingId", fuzzy: true }));
    return Boolean(matchRoute({ to, fuzzy: true }));
  };

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => (
            <SidebarMenuItem key={item.to}>
              <SidebarMenuButton
                isActive={isActive(item.to)}
                tooltip={item.label()}
                // `exact`: the link's own `aria-current="page"` marks only the page itself, not the pages below it.
                render={<Link to={item.to} activeOptions={{ exact: true }} onClick={() => setOpenMobile(false)} />}
              >
                <item.icon />
                <span>{item.label()}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
