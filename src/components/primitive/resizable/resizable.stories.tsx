import type { Meta, StoryObj } from "@storybook/react-vite";

import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "./resizable";

/*===== Meta =====*/
const meta = {
  title: "Primitive/Resizable",
  component: ResizablePanelGroup,
  args: { orientation: "horizontal" },
  argTypes: { orientation: { control: "inline-radio", options: ["horizontal", "vertical"] } },
} satisfies Meta<typeof ResizablePanelGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

const pane = "flex h-full items-center justify-center p-4 text-body-sm";

/*===== Stories =====*/
export const Default: Story = {
  render: (args) => (
    <div className="h-64 max-w-2xl rounded-lg border">
      <ResizablePanelGroup {...args}>
        <ResizablePanel defaultSize="50" minSize={120}>
          <div className={pane}>سوئیچ s_111</div>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel defaultSize="50" minSize={120}>
          <div className={pane}>سوئیچ s_112</div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  ),
};

export const WithHandle: Story = {
  render: (args) => (
    <div className="h-64 max-w-2xl rounded-lg border">
      <ResizablePanelGroup {...args}>
        <ResizablePanel defaultSize="34" minSize={120}>
          <div className={pane}>یک</div>
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="33" minSize={120}>
          <div className={pane}>دو</div>
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="33" minSize={120}>
          <div className={pane}>سه</div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  ),
};
