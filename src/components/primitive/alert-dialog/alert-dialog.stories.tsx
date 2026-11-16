import type { Meta, StoryObj } from "@storybook/react-vite";
import { ServerOffIcon } from "lucide-react";

import { Button } from "../button/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";
import { twSize } from "./alert-dialog.styles";

/*===== Meta =====*/
const meta = {
  title: "Primitive/AlertDialog",
  component: AlertDialogContent,
  argTypes: {
    size: { control: "select", options: Object.keys(twSize) },
  },
  render: (args) => (
    <AlertDialog>
      <AlertDialogTrigger render={<Button />}>افزودن</AlertDialogTrigger>
      <AlertDialogContent {...args}>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <ServerOffIcon />
          </AlertDialogMedia>
          <AlertDialogTitle>پایش نتوانست وارد سوئیچ شود</AlertDialogTitle>
          <AlertDialogDescription>
            دستگاه اضافه نشد. شاید سوئیچ هنوز حساب پایش را ندارد، یا نشانی درست نیست.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>بازگشت</AlertDialogCancel>
          <AlertDialogAction>افزودن بدون فعال‌سازی</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ),
} satisfies Meta<typeof AlertDialogContent>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Playground: Story = { args: { size: "default" } };
export const Small: Story = { args: { size: "sm" } };
