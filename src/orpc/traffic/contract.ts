import { oc } from "@orpc/contract";
import { z } from "zod";

import { TRAFFIC_RANGES } from "#/lib/traffic";
import { commonErrors, errorDataSchema } from "#/orpc/errors";
import { authErrors } from "#/orpc/middleware/auth/auth.errors";

/*===== Series =====*/
/** One bucket of a chart: the average rate over it and the busiest sample in it, in bits per second. */
const linkPointSchema = z.object({
  t: z.date(),
  down: z.number(),
  up: z.number(),
  downMax: z.number(),
  upMax: z.number(),
});

const portPointSchema = z.object({
  t: z.date(),
  in: z.number(),
  out: z.number(),
  inMax: z.number(),
  outMax: z.number(),
});

const linkSeriesSchema = z.object({
  /** What utilisation is measured against: the link's override, else its measured port's speed. */
  speedMbps: z.number().nullable(),
  /** The length of one bucket, so the chart can show a gap where a bucket is missing. */
  bucketSeconds: z.int(),
  points: z.array(linkPointSchema),
});

export type LinkSeries = z.infer<typeof linkSeriesSchema>;

const portSeriesSchema = z.object({
  speedMbps: z.number().nullable(),
  bucketSeconds: z.int(),
  points: z.array(portPointSchema),
});

export type PortSeries = z.infer<typeof portSeriesSchema>;

/*===== Errors =====*/
const notFoundErrors = {
  NOT_FOUND: { message: "Link or port not found.", data: errorDataSchema },
};

/*===== Procedures =====*/
const rangeSchema = z.enum(TRAFFIC_RANGES);

/** A link's traffic over a range, as down and up (the edge's tooltip and its chart). */
export const trafficLinkContract = oc
  .errors({ ...commonErrors, ...authErrors, ...notFoundErrors })
  .input(z.strictObject({ linkId: z.int().positive(), range: rangeSchema }))
  .output(linkSeriesSchema);

/** One port's traffic over a range, as in and out (the device page). */
export const trafficPortContract = oc
  .errors({ ...commonErrors, ...authErrors, ...notFoundErrors })
  .input(z.strictObject({ interfaceId: z.int().positive(), range: rangeSchema }))
  .output(portSeriesSchema);

export const trafficContract = {
  link: trafficLinkContract,
  port: trafficPortContract,
};
