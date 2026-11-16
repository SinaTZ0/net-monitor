import type { Meta, StoryObj } from "@storybook/react-vite";
import { BellIcon, FileCodeIcon, MapIcon, ScrollTextIcon } from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "./sidebar";

/*===== Example =====*/

const GROUPS = [
  {
    label: "پایش",
    items: [
      { label: "نقشه", icon: MapIcon, active: true },
      { label: "رویدادها", icon: ScrollTextIcon, badge: "۱۲" },
    ],
  },
  {
    label: "مدیریت",
    items: [
      { label: "پیکربندی‌ها", icon: FileCodeIcon },
      { label: "اعلان‌ها", icon: BellIcon },
    ],
  },
];

type ExampleProps = {
  side?: "start" | "end";
  variant?: "sidebar" | "floating" | "inset";
  collapsible?: "offcanvas" | "icon" | "none";
  defaultOpen?: boolean;
};

function Example({ side = "start", variant = "sidebar", collapsible = "icon", defaultOpen = true }: ExampleProps) {
  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      <Sidebar side={side} variant={variant} collapsible={collapsible}>
        <SidebarHeader>
          <div className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center">
            <span className="text-h4 group-data-[collapsible=icon]:hidden">پایش شبکه</span>
            <SidebarTrigger className="ms-auto group-data-[collapsible=icon]:ms-0" />
          </div>
        </SidebarHeader>
        <SidebarContent>
          {GROUPS.map((group) => (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => (
                    <SidebarMenuItem key={item.label}>
                      <SidebarMenuButton isActive={"active" in item && item.active} tooltip={item.label}>
                        <item.icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                      {"badge" in item && <SidebarMenuBadge>{item.badge}</SidebarMenuBadge>}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>
        <SidebarRail />
      </Sidebar>
      <SidebarInset>
        <header className="flex h-topbar items-center gap-2 border-b px-4">
          <SidebarTrigger className="md:hidden" />
          <span className="text-body-sm text-muted-foreground">Ctrl/⌘ + B</span>
        </header>
        <div className="p-6 text-body text-muted-foreground">محتوای صفحه</div>
      </SidebarInset>
    </SidebarProvider>
  );
}

/*===== Meta =====*/
const meta = {
  title: "Primitive/Sidebar",
  component: Example,
  argTypes: {
    side: { control: "select", options: ["start", "end"] },
    variant: { control: "select", options: ["sidebar", "floating", "inset"] },
    collapsible: { control: "select", options: ["offcanvas", "icon", "none"] },
  },
  args: { side: "start", variant: "sidebar", collapsible: "icon", defaultOpen: true },
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Example>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = {};

// Collapsed to its icons: each item's label shows as a tooltip.
export const Collapsed: Story = { args: { defaultOpen: false } };

export const Floating: Story = { args: { variant: "floating" } };

export const Loading: Story = {
  render: () => (
    <SidebarProvider>
      <Sidebar collapsible="none">
        <SidebarContent>
          <SidebarGroup>
            <SidebarMenu>
              {Array.from({ length: 4 }, (_, index) => (
                <SidebarMenuItem key={index}>
                  <SidebarMenuSkeleton showIcon />
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
    </SidebarProvider>
  ),
};
