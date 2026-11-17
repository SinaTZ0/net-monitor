/*===== Network Sketch =====*/
// The sign-in page's drawing: a small tree of switches on graph paper, a core over two distribution switches over
// their access switches, each with its status lights, one of them amber. It says what the app watches before anyone
// has signed in to see the real one. Decorative, still (the app moves only on hover and press), drawn in the theme's
// tokens so it follows light and dark.

type Node = { x: number; y: number; lights: ("up" | "warn")[] };

const CORE: Node = { x: 160, y: 28, lights: ["up", "up", "up", "up"] };
const DISTRIBUTION: Node[] = [
  { x: 85, y: 98, lights: ["up", "up", "up"] },
  { x: 235, y: 98, lights: ["up", "up", "up"] },
];
const ACCESS: Node[][] = [
  [
    { x: 35, y: 170, lights: ["up", "up"] },
    { x: 125, y: 170, lights: ["up", "warn"] },
  ],
  [
    { x: 195, y: 170, lights: ["up", "up"] },
    { x: 285, y: 170, lights: ["up", "up"] },
  ],
];

const WIDTH = 52;
const HEIGHT = 20;

function Link({ from, to }: { from: Node; to: Node }) {
  const middle = (from.y + to.y) / 2;
  // Down, across and down again, as a tree is drawn: a cable run, not a straight line through the paper.
  return (
    <path
      d={`M ${from.x} ${from.y + HEIGHT / 2} V ${middle} H ${to.x} V ${to.y - HEIGHT / 2}`}
      className="fill-none stroke-primary/70"
      strokeWidth={1.5}
    />
  );
}

function Switch({ node }: { node: Node }) {
  return (
    <g>
      <rect
        x={node.x - WIDTH / 2}
        y={node.y - HEIGHT / 2}
        width={WIDTH}
        height={HEIGHT}
        rx={4}
        className="fill-card stroke-border"
        strokeWidth={1}
      />
      {node.lights.map((light, index) => (
        <circle
          // oxlint-disable-next-line react/no-array-index-key -- a fixed drawing, never reordered
          key={index}
          cx={node.x - WIDTH / 2 + 9 + index * 8}
          cy={node.y}
          r={2.25}
          className={light === "up" ? "fill-success" : "fill-warning"}
        />
      ))}
    </g>
  );
}

export function NetworkSketch({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 196" aria-hidden className={className}>
      {/*------ Cables ------*/}
      {DISTRIBUTION.map((node, index) => (
        <g key={node.x}>
          <Link from={CORE} to={node} />
          {ACCESS[index]?.map((access) => (
            <Link key={access.x} from={node} to={access} />
          ))}
        </g>
      ))}
      {/* The redundant link between the two distribution switches, dashed: a backup path. */}
      <path
        d={`M ${85 + WIDTH / 2} 98 H ${235 - WIDTH / 2}`}
        className="fill-none stroke-muted-foreground/50"
        strokeWidth={1.5}
        strokeDasharray="4 4"
      />

      {/*------ Switches ------*/}
      {[CORE, ...DISTRIBUTION, ...ACCESS.flat()].map((node) => (
        <Switch key={`${node.x}-${node.y}`} node={node} />
      ))}
    </svg>
  );
}
