import { describe, expect, it } from "vitest";

import type { JackPortEvent } from "#/orpc/jack/contract";
import { rankPorts } from "#/routes/tools_jack_finder/ranking";

/*===== Port Ranking =====*/

let nextId = 1;
/** Events at one-second steps, given oldest first, returned newest first as `jack.watch` sends them. */
function events(lines: [deviceId: number, port: string, state: "up" | "down"][]): JackPortEvent[] {
  return lines
    .map(([deviceId, port, state], index) => ({ id: nextId++, at: new Date(1_000 * index), deviceId, port, state }))
    .toReversed();
}

const keepAll = () => false;

describe("rankPorts", () => {
  it("finds the port plugged and unplugged over someone else's PC switching on", () => {
    const { found, candidates } = rankPorts({
      events: events([
        [1, "Gi0/7", "down"],
        [2, "Gi0/3", "up"],
        [1, "Gi0/7", "up"],
        [1, "Gi0/7", "down"],
      ]),
      isExcluded: keepAll,
    });
    expect(found).toMatchObject({ deviceId: 1, port: "Gi0/7", changes: 3 });
    expect(candidates.map((entry) => entry.port)).toEqual(["Gi0/7", "Gi0/3"]);
  });

  it("finds nothing while another port changes nearly as often", () => {
    const { found } = rankPorts({
      events: events([
        [1, "Gi0/7", "down"],
        [2, "Gi0/3", "down"],
        [1, "Gi0/7", "up"],
        [2, "Gi0/3", "up"],
        [1, "Gi0/7", "down"],
      ]),
      isExcluded: keepAll,
    });
    expect(found).toBeNull();
  });

  it("doesn't count a repeated line or an excluded trunk", () => {
    const { found, candidates } = rankPorts({
      events: events([
        [1, "Gi0/7", "down"],
        [1, "Gi0/7", "down"],
        [1, "Gi0/7", "up"],
        [1, "Gi0/24", "down"],
        [1, "Gi0/24", "up"],
        [1, "Gi0/24", "down"],
      ]),
      isExcluded: (_, port) => port === "Gi0/24",
    });
    expect(found).toBeNull();
    expect(candidates).toMatchObject([{ port: "Gi0/7", changes: 2 }]);
  });
});
