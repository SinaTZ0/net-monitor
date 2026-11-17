import type { Meta, StoryObj } from "@storybook/react-vite";
import { ChevronDownIcon, ScrollTextIcon, SquareTerminalIcon } from "lucide-react";

import { Button } from "../button/button";
import { Kbd } from "../kbd/kbd";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuFooter,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuItemContent,
  DropdownMenuItemDescription,
  DropdownMenuItemMedia,
  DropdownMenuItemTitle,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";

/*===== Meta =====*/
const meta = {
  title: "Primitive/Dropdown Menu",
  component: DropdownMenu,
  render: (args) => (
    <DropdownMenu {...args}>
      <DropdownMenuTrigger render={<Button variant="ghost" />}>
        آموزش
        <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuGroup>
          <DropdownMenuLabel>مسیر یادگیری و خدمات آموزشی</DropdownMenuLabel>
          <DropdownMenuItem>معاونت آموزشی</DropdownMenuItem>
          <DropdownMenuItem>گروه‌های آموزشی</DropdownMenuItem>
          <DropdownMenuItem>تقویم آموزشی</DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled>راهنمای نودانشجویان</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
} satisfies Meta<typeof DropdownMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = {};

/** A menu about one thing, headed by its name: the `header` label is a darker band with a rule under it. */
export const WithHeader: Story = {
  render: (args) => (
    <DropdownMenu {...args}>
      <DropdownMenuTrigger render={<Button variant="ghost" />}>
        s_314_2960
        <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel variant="header">
            <bdi dir="ltr">s_314_2960</bdi>
          </DropdownMenuLabel>
          <DropdownMenuItem>باز کردن SSH</DropdownMenuItem>
          <DropdownMenuItem>باز کردن SSH با terminal monitor</DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
};

/** Actions that explain themselves: the icon in a tile that lights while focused, a title, a line on what it does, and a
 *  tip in the footer. */
export const WithDescriptions: Story = {
  render: (args) => (
    <DropdownMenu {...args}>
      <DropdownMenuTrigger render={<Button variant="ghost" />}>
        s_314_2960
        <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-auto min-w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel variant="header">
            <bdi dir="ltr">s_314_2960</bdi>
          </DropdownMenuLabel>
          <DropdownMenuItem>
            <DropdownMenuItemMedia>
              <SquareTerminalIcon />
            </DropdownMenuItemMedia>
            <DropdownMenuItemContent>
              <DropdownMenuItemTitle>باز کردن SSH</DropdownMenuItemTitle>
              <DropdownMenuItemDescription>خط فرمان سوئیچ، در پنل ترمینال</DropdownMenuItemDescription>
            </DropdownMenuItemContent>
          </DropdownMenuItem>
          <DropdownMenuItem>
            <DropdownMenuItemMedia>
              <ScrollTextIcon />
            </DropdownMenuItemMedia>
            <DropdownMenuItemContent>
              <DropdownMenuItemTitle>باز کردن SSH با terminal monitor</DropdownMenuItemTitle>
              <DropdownMenuItemDescription>پیام‌های سوئیچ همان لحظه در ترمینال می‌آید</DropdownMenuItemDescription>
            </DropdownMenuItemContent>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuFooter>
          <Kbd>Shift</Kbd>+<Kbd>کلیک راست</Kbd>
          برای منوی مرورگر
        </DropdownMenuFooter>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
};
