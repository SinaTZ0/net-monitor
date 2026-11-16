import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";

import { TrafficChart, TrafficRangePicker, TrafficSparkline } from "#/components/shared/traffic-chart/traffic-chart";
import type { TrafficRange } from "#/lib/traffic";

/*===== Data =====*/
// An hour of 30-second readings on a gigabit uplink: a busy download with a file copy in the middle, a lighter upload,
// and two missed polls.
const START = Date.UTC(2026, 10, 16, 7, 0);
const times = Array.from({ length: 120 }, (_, index) => new Date(START + index * 30_000));
const down = times.map((_, index) =>
  index === 40 || index === 41
    ? null
    : 280e6 + 60e6 * Math.sin(index / 9) + (index > 70 && index < 85 ? 450e6 : 0) + 15e6 * Math.sin(index * 1.7),
);
const up = times.map((_, index) => (index === 40 || index === 41 ? null : 70e6 + 20e6 * Math.sin(index / 7 + 1)));

/*===== Meta =====*/
const meta = {
  title: "Shared/TrafficChart",
  component: TrafficChart,
  args: {
    label: "Traffic on s_413_2960g Gi0/23, last hour",
    times,
    speedMbps: 1000,
    series: [
      { key: "down", label: "Down", color: "var(--chart-series-1)", values: down, peaks: down },
      { key: "up", label: "Up", color: "var(--chart-series-2)", values: up },
    ],
  },
} satisfies Meta<typeof TrafficChart>;

export default meta;
type Story = StoryObj<typeof meta>;

/*===== Stories =====*/
/** Down and up on one axis; the capacity line shows once traffic passes half of it. Hover, or tab in and use arrows. */
export const Link: Story = {};

export const Empty: Story = { args: { times: [], series: [] } };

/** The range buttons above a chart. */
export const RangePicker: Story = {
  render: () => {
    const [range, setRange] = useState<TrafficRange>("1h");
    return <TrafficRangePicker value={range} onChange={setRange} />;
  },
};

/** The shape of the last hour, as the map's link tooltip shows it. */
export const Sparkline: Story = {
  render: () => (
    <TrafficSparkline
      series={[
        { key: "down", color: "var(--chart-series-1)", values: down },
        { key: "up", color: "var(--chart-series-2)", values: up },
      ]}
    />
  ),
};
