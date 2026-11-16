import type { Meta, StoryObj } from "@storybook/react-vite";
import { DownloadIcon } from "lucide-react";

import { Button } from "#/components/primitive/button/button";
import { PageHeader } from "#/components/shared/page-header/page-header";

/*===== Meta =====*/
const meta = {
  title: "Shared/PageHeader",
  component: PageHeader,
  args: {
    kicker: "پایش",
    title: "رویدادها",
    intro: "ورودها، تغییرهای پیکربندی، قطعی‌ها و تغییر وضعیت پورت‌ها، تازه‌ترین بالا.",
    hint: "روی «دیدن تفاوت» بزنید تا خط‌های تغییرکرده را ببینید.",
  },
} satisfies Meta<typeof PageHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
export const Default: Story = {};

export const WithActions: Story = {
  args: {
    actions: (
      <Button variant="outline">
        <DownloadIcon data-icon="inline-start" />
        خروجی CSV
      </Button>
    ),
  },
};
