import type { CSSProperties } from "react";

import { DEVICE_STATE_LOOK } from "#/components/shared/device-state/device-state";
import { formatDuration } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";
import { layoutConstellation, placeCallouts, SECTOR_RING, VIEW } from "#/routes/tv/constellation-layout";
import type {
  CalloutPlace,
  Constellation as Layout,
  ConstellationEdge,
  ConstellationNode,
} from "#/routes/tv/constellation-layout";
import { useMotionAllowed } from "#/routes/tv/hooks/use-motion-allowed";

/*===== Constellation =====*/
// The command center's centrepiece: the whole network as a radial tree (`layoutConstellation`), alive. When the screen
// opens the links draw themselves out from the core ring by ring and the devices pop on as the links reach them; then
// the traffic flows along every measured link as points of light, mint away from the core and blue toward it, more and
// faster the busier the link. A device in trouble sends out sonar rings and gets a callout with its name, what is
// wrong and for how long, readable from across the room. Each building's sector is marked by an arc in its own colour,
// named in the key in the corner.

type Props = {
  snapshots: MapSnapshot[];
  /** When the data was read: durations count from it. */
  now: number;
};

/** When the drawing of each ring starts, in seconds: the hub first, then outward. */
const ringDelay = (ring: number) => 0.2 + ring * 0.38;
/** How many traffic points the screen draws at most: a small PC behind a TV must keep up. */
const MAX_PARTICLES = 180;

/** A building's colour, by its place in the campus order: the chart's categorical slots, in turn. */
const SECTOR_COLOURS = [
  { stroke: "stroke-chart-1", swatch: "bg-chart-1" },
  { stroke: "stroke-chart-2", swatch: "bg-chart-2" },
  { stroke: "stroke-chart-3", swatch: "bg-chart-3" },
  { stroke: "stroke-chart-4", swatch: "bg-chart-4" },
  { stroke: "stroke-chart-5", swatch: "bg-chart-5" },
] as const;

const sectorColour = (index: number) => SECTOR_COLOURS[index % SECTOR_COLOURS.length];

export function Constellation({ snapshots, now }: Props) {
  const layout = layoutConstellation(snapshots);
  const motion = useMotionAllowed();
  const center = VIEW / 2;
  const callouts = placeCallouts(layout.nodes.filter((node) => isTrouble(node)));

  return (
    <>
      {/*===== Key =====*/}
      {/* In the stage's corner, not the drawing's, so a wide stage gives it room beside the circle. */}
      <Key layout={layout} />

      <figure className="relative tv-square" aria-label={m.tv_network_map()}>
        <svg viewBox={`0 0 ${VIEW} ${VIEW}`} className="absolute inset-0 size-full overflow-visible" direction="ltr">
          <defs>
            <radialGradient id="tv-hub-glow">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.45" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/*===== Rings =====*/}
          <g aria-hidden className="tv-fade" fill="none">
            {layout.rings.map((r) => (
              <circle key={r} cx={center} cy={center} r={r} className="stroke-border" strokeDasharray="2 6" />
            ))}
            <circle cx={center} cy={center} r={SECTOR_RING} className="stroke-border" />
          </g>

          {/*===== Buildings =====*/}
          <g aria-hidden className="tv-fade" style={{ "--delay": seconds(0.9) } as CSSProperties} fill="none">
            {layout.sectors.map((sector) => (
              <path
                key={sector.id}
                d={sector.arc}
                className={cn(sectorColour(sector.index).stroke, "opacity-80")}
                strokeWidth={5}
                strokeLinecap="round"
              />
            ))}
          </g>

          {/*===== Links =====*/}
          <g aria-hidden fill="none" strokeLinecap="round">
            {layout.edges.map((edge) => (
              <Edge key={edge.key} edge={edge} />
            ))}
          </g>

          {/*===== Traffic =====*/}
          {motion && (
            <g
              aria-hidden
              className="tv-fade"
              style={{ "--delay": seconds(ringDelay(layout.depth) + 0.6) } as CSSProperties}
            >
              <Particles edges={layout.edges} />
            </g>
          )}

          {/*===== Hub =====*/}
          {layout.hub && <Hub node={layout.hub} />}

          {/*===== Devices =====*/}
          <g aria-hidden>
            {layout.nodes
              .filter((node) => node.place !== "hub")
              .map((node, index) => (
                <Node key={node.device.id} node={node} index={index} />
              ))}
          </g>

          {/*===== Leaders =====*/}
          {/* From a device in trouble to its callout, when the callout had to step out of another's way. */}
          <g
            aria-hidden
            className="tv-fade stroke-muted-foreground"
            style={{ "--delay": seconds(1.8) } as CSSProperties}
            strokeDasharray="3 4"
          >
            {callouts.map((place) => (
              <line key={place.node.device.id} x1={place.node.x} y1={place.node.y} x2={place.x} y2={place.y} />
            ))}
          </g>

          {/*===== Names =====*/}
          <g
            aria-hidden
            className="tv-fade font-mono"
            style={{ "--delay": seconds(ringDelay(layout.depth) + 0.3) } as CSSProperties}
          >
            {layout.nodes
              .filter((node) => node.place !== "hub" && !isTrouble(node))
              .map((node) => (
                <Label key={node.device.id} node={node} />
              ))}
          </g>
        </svg>

        {/*===== Callouts =====*/}
        <ul className="contents">
          {callouts.map((place) => (
            <Callout key={place.node.device.id} place={place} now={now} />
          ))}
        </ul>
      </figure>
    </>
  );
}

/*===== Parts =====*/

const isTrouble = (node: ConstellationNode) => node.device.state !== "up" && node.device.state !== "unknown";

/** A `--delay` for the CSS motion utilities. */
const seconds = (value: number) => `${value.toFixed(2)}s`;

/** The buildings, each with its arc's colour and how many of its devices are up, in the drawing's top corner. */
function Key({ layout }: { layout: Layout }) {
  return (
    <ul
      className="absolute start-0 top-0 z-10 flex tv-fade flex-col gap-1"
      style={{ "--delay": seconds(1.1) } as CSSProperties}
    >
      {layout.sectors.map((sector) => {
        const own = layout.nodes.filter((node) => node.place !== "hub" && node.device.buildingId === sector.id);
        const up = own.filter((node) => node.device.state === "up").length;
        return (
          <li key={sector.id} className="flex items-center gap-2 text-body-sm">
            <span aria-hidden className={cn("h-1.5 w-5 shrink-0 rounded-full", sectorColour(sector.index).swatch)} />
            <span className="font-semibold">{sector.name}</span>
            <span className={cn("text-caption tabular-nums", up === own.length ? "text-success" : "text-warning")}>
              {m.tv_sector_up({ up, total: own.length })}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A link's colour: down purple, never measured grey, else by how full it is, calm mint when it has room. */
function edgeLook(edge: ConstellationEdge): { stroke: string; dashed: boolean } {
  const state = edge.link?.state;
  if (state === "down") return { stroke: "stroke-(--map-link-down)", dashed: true };
  if (!edge.link || state === "unknown" || state === "not-connected") {
    return { stroke: "stroke-muted-foreground/35", dashed: Boolean(edge.link) };
  }
  if (edge.level === "high") return { stroke: "stroke-(--map-traffic-high)", dashed: false };
  if (edge.level === "medium") return { stroke: "stroke-(--map-traffic-medium)", dashed: false };
  return { stroke: "stroke-primary/45", dashed: false };
}

/** Thicker the more it carries: a hairline idle, about three times that at a gigabit. */
const edgeWidth = (edge: ConstellationEdge) => {
  const bps = Math.max(edge.downBps, edge.upBps);
  const width = 1.3 + Math.min(1, Math.max(0, (Math.log10(Math.max(bps, 1)) - 4) / 5)) * 2.4;
  // Rounded, like every number the server draws, so the browser hydrates the same value.
  return Math.round(width * 100) / 100;
};

function Edge({ edge }: { edge: ConstellationEdge }) {
  const look = edgeLook(edge);
  const width = edgeWidth(edge);
  const start = seconds(ringDelay(edge.depth - 1));
  const busy = edge.level === "medium" || edge.level === "high";
  return (
    <>
      {/* A soft wide stroke under a busy link, so it glows. */}
      {busy && (
        <path
          d={edge.path}
          className={cn(look.stroke, "tv-fade opacity-25")}
          strokeWidth={width * 4}
          style={{ "--delay": start } as CSSProperties}
        />
      )}
      {look.dashed ? (
        <path
          d={edge.path}
          className={cn(look.stroke, "tv-fade")}
          strokeWidth={width}
          strokeDasharray="6 7"
          style={{ "--delay": start } as CSSProperties}
        />
      ) : (
        <path
          d={edge.path}
          pathLength={1}
          className={cn(look.stroke, "tv-draw")}
          strokeWidth={width}
          style={{ "--delay": start } as CSSProperties}
        />
      )}
    </>
  );
}

/**
 * Points of light along every link with traffic: one to three each way by how busy it is, quicker the busier. SVG
 * animation along the link's own curve, so the browser moves them without a frame of script.
 */
function Particles({ edges }: { edges: ConstellationEdge[] }) {
  const flows = edges
    .filter((edge) => edge.link?.state === "up" || (edge.link && edge.link.state !== "down" && edge.link.traffic))
    .flatMap((edge) => [
      { edge, bps: edge.downBps, path: edge.path, down: true },
      { edge, bps: edge.upBps, path: edge.reverse, down: false },
    ])
    .filter((flow) => flow.bps >= 1000)
    .toSorted((a, b) => b.bps - a.bps);

  let budget = MAX_PARTICLES;
  return flows.map((flow) => {
    const log = Math.log10(flow.bps);
    const count = Math.min(budget, log >= 8 ? 3 : log >= 6 ? 2 : 1);
    budget -= count;
    // Seconds per trip: five at a kilobit, two at a gigabit.
    const trip = Math.min(5, Math.max(1.6, 5 - (log - 3) * 0.5));
    // Each link at its own moment, the same on every refresh, so the points don't leave the core in step.
    const phase = (hash(flow.edge.key) % 97) / 97;
    return Array.from({ length: count }, (_, index) => {
      // Already spread along the link when the screen opens: a negative start is a trip already under way.
      const begin = `-${(trip * ((index / count + phase) % 1)).toFixed(2)}s`;
      return (
        <g
          key={`${flow.edge.key}-${flow.down ? "d" : "u"}-${index}`}
          className={flow.down ? "fill-primary" : "fill-info"}
        >
          <circle r={7} opacity={0.18} />
          <circle r={2.6} />
          <animateMotion dur={`${trip.toFixed(2)}s`} begin={begin} repeatCount="indefinite" path={flow.path} />
        </g>
      );
    });
  });
}

/** A small stable number from a text: a link's own phase. */
function hash(text: string): number {
  let value = 0;
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) % 100_003;
  return value;
}

/** How each state draws its point: its fill, and a ring for the hollow ones. */
const NODE_LOOK = {
  up: { fill: "fill-success", halo: "fill-success", ring: "" },
  down: { fill: "fill-destructive", halo: "fill-destructive", ring: "" },
  degraded: { fill: "fill-warning", halo: "fill-warning", ring: "" },
  unreachable: { fill: "fill-background", halo: "fill-muted-foreground", ring: "stroke-muted-foreground" },
  unknown: { fill: "fill-muted", halo: "fill-muted-foreground", ring: "stroke-muted-foreground" },
} as const;

const nodeRadius = (node: ConstellationNode) =>
  node.device.kind === "core" ? 11 : node.device.kind === "switch" ? 6.5 : node.place === "satellite" ? 3.5 : 5;

function Node({ node, index }: { node: ConstellationNode; index: number }) {
  const look = NODE_LOOK[node.device.state];
  const r = nodeRadius(node);
  const trouble = isTrouble(node);
  return (
    <g className="tv-pop" style={{ "--delay": seconds(ringDelay(node.depth) + 0.25) } as CSSProperties}>
      {/*------ Sonar ------*/}
      {trouble &&
        [0, 0.8, 1.6].map((offset) => (
          <circle
            key={offset}
            cx={node.x}
            cy={node.y}
            r={r + 2}
            fill="none"
            strokeWidth={2}
            className={cn(
              node.device.state === "degraded"
                ? "stroke-warning"
                : node.device.state === "down"
                  ? "stroke-destructive"
                  : "stroke-muted-foreground",
              "tv-shockwave",
            )}
            style={{ "--delay": seconds(offset) } as CSSProperties}
          />
        ))}
      {/*------ Halo ------*/}
      <circle
        cx={node.x}
        cy={node.y}
        r={r * 2.4}
        className={cn(look.halo, trouble ? "opacity-40" : "tv-breathe opacity-15")}
        // Each halo breathes at its own moment, so the network shimmers rather than blinks.
        style={{ "--delay": seconds(-((index * 0.61) % 4.5)) } as CSSProperties}
      />
      <circle
        cx={node.x}
        cy={node.y}
        r={trouble ? r * 1.4 : r}
        className={cn(look.fill, look.ring)}
        strokeWidth={look.ring ? 2 : 0}
        strokeDasharray={node.device.state === "unknown" ? "3 3" : undefined}
      />
    </g>
  );
}

/** The device in the middle: a lit disc in a turning orbit, its name below. */
function Hub({ node }: { node: ConstellationNode }) {
  const trouble = isTrouble(node);
  return (
    <g className="tv-pop" style={{ "--delay": seconds(0.05) } as CSSProperties}>
      <circle cx={node.x} cy={node.y} r={110} fill="url(#tv-hub-glow)" className="tv-breathe" />
      <circle
        cx={node.x}
        cy={node.y}
        r={44}
        fill="none"
        className="tv-orbit stroke-primary/60"
        strokeWidth={1.5}
        strokeDasharray="3 9"
      />
      <circle
        cx={node.x}
        cy={node.y}
        r={26}
        className={cn("fill-card", trouble ? "stroke-destructive" : "stroke-primary")}
        strokeWidth={3}
      />
      <circle cx={node.x} cy={node.y} r={11} className={trouble ? "fill-destructive" : "fill-primary"} />
      {!trouble && (
        <text
          x={node.x}
          y={node.y + 64}
          textAnchor="middle"
          fontSize={16}
          className="fill-foreground stroke-background font-mono font-semibold"
          strokeWidth={5}
          paintOrder="stroke"
        >
          {node.device.name}
        </text>
      )}
    </g>
  );
}

/** A device's name, as the layout placed it: pointing outward from the ring, level beside a building's core. */
function Label({ node }: { node: ConstellationNode }) {
  const label = node.label;
  if (!label) return null;
  const ring = node.place === "ring";
  return (
    <text
      x={label.x}
      y={label.y}
      textAnchor={label.anchor}
      dominantBaseline={label.rotate === 0 ? undefined : "central"}
      transform={label.rotate === 0 ? undefined : `rotate(${label.rotate} ${label.x} ${label.y})`}
      fontSize={label.size}
      // The inner switches' names cross the links leaving them: a rim of the page's colour keeps them readable.
      className={ring ? "fill-muted-foreground" : "fill-foreground stroke-background font-semibold"}
      strokeWidth={ring ? undefined : 4}
      paintOrder={ring ? undefined : "stroke"}
    >
      {node.device.name}
    </text>
  );
}

/** A device in trouble, named in large type outside its ring: what is wrong and for how long. */
function Callout({ place, now }: { place: CalloutPlace; now: number }) {
  const { node, anchor } = place;
  const state = node.device.state;
  const look = DEVICE_STATE_LOOK[state];
  const Icon = look.icon;
  const since = node.device.since ? formatDuration(now - node.device.since.getTime()) : null;
  return (
    <li
      className={cn(
        "tv-at z-10 flex tv-pop -translate-y-1/2 flex-col gap-0.5 rounded-md border-s-4 bg-card/95 px-3 py-1.5 shadow-md ring-1 ring-border",
        anchor === "middle" ? "-translate-x-1/2" : anchor === "end" ? "-translate-x-full" : "",
        state === "down" ? "border-destructive" : state === "degraded" ? "border-warning" : "border-muted-foreground",
      )}
      style={
        {
          "--x": `${((place.x / VIEW) * 100).toFixed(2)}%`,
          "--y": `${((place.y / VIEW) * 100).toFixed(2)}%`,
          "--delay": "1.8s",
        } as CSSProperties
      }
    >
      <span dir="ltr" className="text-start font-mono text-h4 whitespace-nowrap">
        {node.device.name}
      </span>
      <span className={cn("flex items-center gap-1.5 text-body-sm whitespace-nowrap", look.text)}>
        <Icon aria-hidden className="size-4 shrink-0" />
        {look.label()}
        {since && <span className="text-muted-foreground tabular-nums">· {since}</span>}
      </span>
    </li>
  );
}
