import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";

import { Button } from "#/components/primitive/button/button";
import { formatDate } from "#/lib/locale";
import { formatBitRate, TRAFFIC_RANGES } from "#/lib/traffic";
import type { TrafficRange } from "#/lib/traffic";
import { m } from "#/paraglide/messages";

/*===== Traffic Chart =====*/
// A link's or a port's rates over time (PLAN.md 3.7): one line per direction on one bits-per-second axis, with a
// crosshair that reads every series at the pointer (or the arrow keys), a legend, the series' names at the lines'
// ends, and the same numbers as a table for screen readers. Plain SVG: two lines of a few hundred points need no chart
// library, and the text stays the page's own (its font, its digits, its tokens in both themes).
//
// Series colours are categorical slots 1 and 2 (`--chart-series-1`, `--chart-series-2`), checked for colour-blind
// separation and contrast on both themes' surfaces. They mark identity only; utilisation colours belong to the map.

export type TrafficSeries = {
  key: string;
  label: string;
  /** A CSS colour, normally `var(--chart-series-<n>)`. */
  color: string;
  /** One value per time, in bits per second; null where there was no sample. */
  values: (number | null)[];
  /** The busiest sample in each bucket, shown in the tooltip and the table. */
  peaks?: (number | null)[];
};

export type TrafficChartProps = {
  times: Date[];
  series: TrafficSeries[];
  /** Draws the link's capacity as a dashed line once the traffic reaches half of it. */
  speedMbps?: number | null;
  /** The chart's name for screen readers (`Traffic on s_413 Gi0/23, last hour`). */
  label: string;
  height?: number;
};

/*===== Layout =====*/
// `left` holds the widest axis label, a Persian one («کیلوبیت/ث ۷۵۰»), which spilled past the chart at 64.
const MARGIN = { top: 12, right: 72, bottom: 28, left: 92 };
const TEHRAN_OFFSET_MS = 3.5 * 3600_000;
const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** Tick steps from fine to coarse; the first that gives at most 7 ticks across the span is used. */
const TIME_STEPS = [10 * 60_000, 15 * 60_000, 30 * 60_000, HOUR, 3 * HOUR, 6 * HOUR, DAY, 2 * DAY, 5 * DAY, 7 * DAY];

/** A round top for the axis: 1, 2 or 5 times a power of ten, at or above `max`. */
function niceMax(max: number): number {
  if (max <= 0) return 1e6;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) if (step * power >= max) return step * power;
  return 10 * power;
}

/** Time ticks on round local times (Tehran: UTC+3:30 all year), at most 7 across the span. */
function timeTicks(from: number, to: number): { ticks: number[]; step: number } {
  const step = TIME_STEPS.find((candidate) => (to - from) / candidate <= 7) ?? TIME_STEPS.at(-1)!;
  const ticks: number[] = [];
  for (let tick = Math.ceil((from + TEHRAN_OFFSET_MS) / step) * step - TEHRAN_OFFSET_MS; tick <= to; tick += step) {
    ticks.push(tick);
  }
  return { ticks, step };
}

function formatTick(time: number, step: number): string {
  return step >= DAY
    ? formatDate(time, { day: "numeric", month: "short" })
    : formatDate(time, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

const formatMoment = (time: Date) =>
  formatDate(time, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Splits a series into runs without gaps: a missing value, or a jump in time well past the usual spacing. */
function segments(times: number[], values: (number | null)[]): number[][] {
  const spacings = times.slice(1).map((time, index) => time - times[index]);
  const usual = spacings.toSorted((a, b) => a - b)[Math.floor(spacings.length / 2)] ?? 0;
  const runs: number[][] = [];
  let run: number[] = [];
  values.forEach((value, index) => {
    const jump = index > 0 && usual > 0 && times[index] - times[index - 1] > usual * 2.5;
    if (value === null || jump) {
      if (run.length > 0) runs.push(run);
      run = [];
    }
    if (value !== null) run.push(index);
  });
  if (run.length > 0) runs.push(run);
  return runs;
}

/*===== Width =====*/
/** The element's width, followed as it resizes. Starts from a guess, so the server renders a chart too. */
function useWidth(initial: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/*===== Chart =====*/
export function TrafficChart({ times, series, speedMbps = null, label, height = 240 }: TrafficChartProps) {
  const { ref, width } = useWidth(640);
  const [active, setActive] = useState<number | null>(null);
  const plot = { width: Math.max(80, width - MARGIN.left - MARGIN.right), height: height - MARGIN.top - MARGIN.bottom };

  /*------ Scales ------*/
  const ms = useMemo(() => times.map((time) => time.getTime()), [times]);
  const from = ms[0] ?? 0;
  const to = ms.at(-1) ?? 1;
  const dataMax = Math.max(0, ...series.flatMap((entry) => entry.values.map((value) => value ?? 0)));
  const capacity = speedMbps ? speedMbps * 1e6 : null;
  const showCapacity = capacity !== null && dataMax >= capacity / 2;
  const yMax = niceMax(Math.max(dataMax, showCapacity ? capacity : 0));
  const x = (time: number) => MARGIN.left + (to > from ? ((time - from) / (to - from)) * plot.width : plot.width / 2);
  const y = (value: number) => MARGIN.top + plot.height - (value / yMax) * plot.height;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((share) => share * yMax);
  const xTicks = timeTicks(from, to);

  /*------ Lines ------*/
  const paths = series.map((entry) =>
    segments(ms, entry.values)
      .map((run) => {
        const line = run.map((index, at) => `${at === 0 ? "M" : "L"}${x(ms[index])},${y(entry.values[index]!)}`);
        // A reading alone between gaps: a zero-length line, which the round cap draws as a dot.
        return run.length === 1 ? `${line[0]}l0,0` : line.join("");
      })
      .join(""),
  );

  /*------ Direct Labels ------*/
  // Each series' name beside its last value, nudged apart when two lines end close together.
  const ends = series
    .map((entry, index) => {
      const last = entry.values.findLastIndex((value) => value !== null);
      return last < 0 ? null : { index, y: y(entry.values[last]!) };
    })
    .filter((entry) => entry !== null)
    .toSorted((a, b) => a.y - b.y);
  for (let index = 1; index < ends.length; index++) {
    ends[index].y = Math.max(ends[index].y, ends[index - 1].y + 14);
  }

  /*------ Crosshair ------*/
  const nearest = (time: number) => {
    let best = 0;
    for (let index = 1; index < ms.length; index++) {
      if (Math.abs(ms[index] - time) < Math.abs(ms[best] - time)) best = index;
    }
    return best;
  };
  const onPointerMove = (event: PointerEvent<SVGRectElement>) => {
    if (ms.length === 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    setActive(nearest(from + share * (to - from)));
  };
  const empty = ms.length === 0;
  /** One reading in words: its time and every series' value. */
  const readingText = (index: number) =>
    [
      formatMoment(times[index]),
      ...series.map(
        (entry) => `${entry.label} ${entry.values[index] === null ? "—" : formatBitRate(entry.values[index]!)}`,
      ),
    ].join(", ");

  return (
    <figure className="flex flex-col gap-2">
      {/*===== Legend =====*/}
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
        {series.map((entry) => (
          <li key={entry.key} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block h-0.5 w-4 rounded-full bg-(--series-color)"
              style={{ "--series-color": entry.color } as CSSProperties}
            />
            {entry.label}
          </li>
        ))}
        {showCapacity && speedMbps && (
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block w-4 border-t border-dashed border-muted-foreground" />
            {m.traffic_capacity({ speed: formatBitRate(speedMbps * 1e6) })}
          </li>
        )}
      </ul>

      {/*===== Plot =====*/}
      <figcaption className="sr-only">{label}</figcaption>
      <div
        ref={ref}
        dir="ltr"
        className="relative w-full rounded-sm has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-ring"
      >
        {/* The keyboard's and screen reader's way through the readings: a range over them, out of sight, that moves
            the crosshair. Arrow keys step, and each step is read out as its time and values. */}
        {!empty && (
          <input
            type="range"
            className="sr-only"
            min={0}
            max={ms.length - 1}
            value={active ?? ms.length - 1}
            aria-label={m.traffic_chart_explore()}
            aria-valuetext={readingText(active ?? ms.length - 1)}
            onChange={(event) => setActive(Number(event.target.value))}
            onFocus={() => setActive(ms.length - 1)}
            onBlur={() => setActive(null)}
          />
        )}
        {/* The numbers are in the tooltip and the table below; the drawing itself adds nothing for a screen reader. */}
        <svg aria-hidden width={width} height={height} className="block overflow-visible">
          {/*------ Grid and Axes ------*/}
          {yTicks.map((tick) => (
            <g key={tick}>
              <line
                x1={MARGIN.left}
                x2={MARGIN.left + plot.width}
                y1={y(tick)}
                y2={y(tick)}
                className={tick === 0 ? "stroke-border" : "stroke-border/60"}
              />
              <text
                x={MARGIN.left - 8}
                y={y(tick)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-muted-foreground text-caption"
              >
                {formatBitRate(tick)}
              </text>
            </g>
          ))}
          {!empty &&
            xTicks.ticks.map((tick) => (
              <text
                key={tick}
                x={x(tick)}
                y={height - 8}
                textAnchor="middle"
                className="fill-muted-foreground text-caption"
              >
                {formatTick(tick, xTicks.step)}
              </text>
            ))}
          {showCapacity && capacity !== null && (
            <line
              x1={MARGIN.left}
              x2={MARGIN.left + plot.width}
              y1={y(capacity)}
              y2={y(capacity)}
              strokeDasharray="4 4"
              className="stroke-muted-foreground"
            />
          )}

          {/*------ Lines ------*/}
          {series.map((entry, index) => (
            <path
              key={entry.key}
              d={paths[index]}
              fill="none"
              stroke={entry.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {ends.map((end) => (
            <text
              key={series[end.index].key}
              x={MARGIN.left + plot.width + 8}
              y={end.y}
              dominantBaseline="middle"
              className="fill-foreground text-caption"
            >
              {series[end.index].label}
            </text>
          ))}

          {/*------ Crosshair ------*/}
          {active !== null && (
            <g aria-hidden>
              <line
                x1={x(ms[active])}
                x2={x(ms[active])}
                y1={MARGIN.top}
                y2={MARGIN.top + plot.height}
                className="stroke-muted-foreground"
              />
              {series.map((entry) =>
                entry.values[active] === null ? null : (
                  <circle
                    key={entry.key}
                    cx={x(ms[active])}
                    cy={y(entry.values[active]!)}
                    r={4}
                    fill={entry.color}
                    className="stroke-background"
                    strokeWidth={2}
                  />
                ),
              )}
            </g>
          )}
          <rect
            x={MARGIN.left}
            y={MARGIN.top}
            width={plot.width}
            height={plot.height}
            fill="transparent"
            onPointerMove={onPointerMove}
            onPointerLeave={() => setActive(null)}
          />
        </svg>

        {empty && (
          <p className="absolute inset-0 flex items-center justify-center text-body-sm text-muted-foreground">
            {m.traffic_no_data()}
          </p>
        )}

        {/*------ Tooltip ------*/}
        {active !== null && (
          <output
            className={`pointer-events-none absolute top-0 z-10 flex min-w-40 flex-col gap-1 rounded-md border bg-popover px-3 py-2 text-caption text-popover-foreground shadow-md ${
              x(ms[active]) > width / 2 ? "right-(--tip-x)" : "left-(--tip-x)"
            }`}
            style={
              {
                "--tip-x": `${x(ms[active]) > width / 2 ? width - x(ms[active]) + 12 : x(ms[active]) + 12}px`,
              } as CSSProperties
            }
          >
            <span className="text-muted-foreground">{formatMoment(times[active])}</span>
            {series.map((entry) => (
              <span key={entry.key} className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="inline-block h-0.5 w-3 rounded-full bg-(--series-color)"
                  style={{ "--series-color": entry.color } as CSSProperties}
                />
                <strong className="font-semibold tabular-nums">
                  {entry.values[active] === null ? "—" : formatBitRate(entry.values[active]!)}
                </strong>
                <span className="text-muted-foreground">{entry.label}</span>
              </span>
            ))}
          </output>
        )}
      </div>

      {/*===== Table View =====*/}
      {!empty && (
        <details className="text-caption text-muted-foreground">
          <summary className="w-fit cursor-pointer rounded-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
            {m.traffic_show_table()}
          </summary>
          <div className="mt-2 max-h-64 overflow-y-auto rounded-md border">
            <table className="w-full text-caption">
              <caption className="sr-only">{label}</caption>
              <thead className="sticky top-0 bg-muted text-foreground">
                <tr>
                  <th scope="col" className="px-3 py-1.5 text-start font-medium">
                    {m.traffic_table_time()}
                  </th>
                  {series.map((entry) => (
                    <th key={entry.key} scope="col" className="px-3 py-1.5 text-end font-medium">
                      {entry.peaks ? m.traffic_table_average_peak({ series: entry.label }) : entry.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {times.toReversed().map((time, reversed) => {
                  const index = times.length - 1 - reversed;
                  return (
                    <tr key={ms[index]} className="border-t">
                      <td className="px-3 py-1 text-start">{formatMoment(time)}</td>
                      {series.map((entry) => (
                        <td key={entry.key} className="px-3 py-1 text-end text-foreground tabular-nums">
                          {entry.values[index] === null ? "—" : formatBitRate(entry.values[index]!)}
                          {entry.peaks?.[index] != null && ` / ${formatBitRate(entry.peaks[index]!)}`}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </figure>
  );
}

/*===== Sparkline =====*/
/** A tiny two-line chart for a tooltip: shape only, so it is hidden from screen readers (the numbers sit beside it). */
export function TrafficSparkline({
  series,
  width = 160,
  height = 36,
}: {
  series: Pick<TrafficSeries, "key" | "color" | "values">[];
  width?: number;
  height?: number;
}) {
  const length = Math.max(0, ...series.map((entry) => entry.values.length));
  const max = Math.max(1, ...series.flatMap((entry) => entry.values.map((value) => value ?? 0)));
  const x = (index: number) => (length > 1 ? (index / (length - 1)) * width : width / 2);
  const y = (value: number) => height - 2 - (value / max) * (height - 4);
  return (
    <svg aria-hidden width={width} height={height} className="block">
      {series.map((entry) => (
        <polyline
          key={entry.key}
          points={entry.values.flatMap((value, index) => (value === null ? [] : [`${x(index)},${y(value)}`])).join(" ")}
          fill="none"
          stroke={entry.color}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

/*===== Range Picker =====*/
const RANGE_LABEL: Record<TrafficRange, () => string> = {
  "1h": m.traffic_range_1h,
  "24h": m.traffic_range_24h,
  "7d": m.traffic_range_7d,
  "30d": m.traffic_range_30d,
};

/** The chart's time range, as a row of toggle buttons above it. */
export function TrafficRangePicker({
  value,
  onChange,
}: {
  value: TrafficRange;
  onChange: (range: TrafficRange) => void;
}) {
  return (
    <fieldset className="flex flex-wrap gap-1">
      <legend className="sr-only">{m.traffic_range_label()}</legend>
      {TRAFFIC_RANGES.map((range) => (
        <Button
          key={range}
          size="sm"
          variant={range === value ? "secondary" : "ghost"}
          aria-pressed={range === value}
          onClick={() => onChange(range)}
        >
          {RANGE_LABEL[range]()}
        </Button>
      ))}
    </fieldset>
  );
}
