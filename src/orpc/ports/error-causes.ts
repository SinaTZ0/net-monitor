import type { LinkKind } from "#/lib/network-constants";

/*===== Error Ports: Causes and Order =====*/
// Why a port counts errors, in the words the team would use at the closet (PLAN.md 3.12, item 5), and which port to look
// at first. Pure, so both are tested without a database.
//
// Input errors on a switch port are mostly frames that arrived damaged (CRC): a bad patch cord, cable or wall jack, or a
// failing network card at the far end. Output errors on a full-duplex port are rare; together with input errors they
// are the mark of a duplex mismatch (one end full, the other half: late collisions on one side, CRC on the other). A
// duplex set by hand on one end is the usual way to get one. The poller doesn't read the negotiated duplex
// (`dot3StatsDuplexStatus`), so only a duplex in the archived running-config is known.

export const ERROR_CAUSES = ["duplex-set", "duplex", "cable", "link-cable", "nic"] as const;
export type ErrorCause = (typeof ERROR_CAUSES)[number];

/** The likely causes of a port's errors, most likely first. */
export function likelyCauses({
  inErrors,
  outErrors,
  duplex,
  link,
}: {
  inErrors: number;
  outErrors: number;
  /** A duplex set by hand in the running-config; null when it negotiates (or no config is archived). */
  duplex: "half" | "full" | null;
  /** The port's link on the map: `uplink` toward the core or an other device, `chain` toward a switch. */
  link: LinkKind | null;
}): ErrorCause[] {
  const causes: ErrorCause[] = [];
  if (duplex !== null) causes.push("duplex-set");
  if (outErrors > 0 && duplex === null) causes.push("duplex");
  // Between two switches the cable or SFP module is the suspect; a switch's network port seldom fails.
  if (inErrors > 0 || causes.length === 0) causes.push(link === "uplink" || link === "chain" ? "link-cable" : "cable");
  if (link !== "uplink" && link !== "chain") causes.push("nic");
  return causes;
}

export type RankedPort = { deviceName: string; port: string; inErrors: number; outErrors: number; lastAt: Date };

/** Most errors first; between equals, the one that erred last, then by switch and port, so the order is stable. */
export function rankErrorPorts<T extends RankedPort>(ports: T[]): T[] {
  return ports.toSorted(
    (a, b) =>
      b.inErrors + b.outErrors - (a.inErrors + a.outErrors) ||
      b.lastAt.getTime() - a.lastAt.getTime() ||
      a.deviceName.localeCompare(b.deviceName, "en", { numeric: true }) ||
      a.port.localeCompare(b.port, "en", { numeric: true }),
  );
}
