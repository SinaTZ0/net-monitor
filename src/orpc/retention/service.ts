import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "#/db/client.server";

/*===== Retention =====*/
// How long each history table keeps its rows (PLAN.md 3.8). Config versions are kept forever; current-state tables
// (`device_status`, `interface`) have nothing to prune.

/** Table → the column that dates a row, and how many days a row is kept. */
const RETENTION: { table: string; column: string; days: number }[] = [
  { table: "traffic_sample", column: "ts", days: 7 },
  { table: "traffic_5m", column: "bucket", days: 400 },
  { table: "syslog_message", column: "received_at", days: 90 },
  { table: "event", column: "at", days: 730 },
  { table: "notification", column: "created_at", days: 90 },
  // A neighbour not seen for a month was unplugged; the topology check reads only recent ones anyway.
  { table: "cdp_neighbor", column: "last_seen_at", days: 30 },
  // The hub finder lists a port for 7 days after its last sighting; a month keeps it for a look back.
  { table: "mac_port", column: "last_seen_at", days: 30 },
  // Find a host answers from the last month: where a MAC was, which IP it had, and an IP's MAC changes.
  { table: "mac_seen", column: "last_seen_at", days: 30 },
  { table: "arp_entry", column: "last_seen_at", days: 30 },
  { table: "arp_change", column: "at", days: 30 },
];

/** Rows per delete: small enough that one statement never holds its locks for long beside the collector's writes. */
const BATCH = 10_000;

/**
 * Deletes every row past its table's retention, in batches (the `retention.prune` job). Safe to run again: it only
 * deletes what is old.
 *
 * @returns Rows deleted per table.
 */
export async function pruneOldRows({ db, now = new Date() }: { db: Database; now?: Date }) {
  const deleted: Record<string, number> = {};
  for (const { table, column, days } of RETENTION) {
    const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();
    // Names come from the list above, never from input.
    const statement: SQL = sql`
      delete from ${sql.identifier(table)} where ctid in (
        select ctid from ${sql.identifier(table)} where ${sql.identifier(column)} < ${cutoff} limit ${BATCH}
      )`;
    let total = 0;
    for (;;) {
      const result = await db.execute(statement);
      total += result.rowCount ?? 0;
      if ((result.rowCount ?? 0) < BATCH) break;
    }
    deleted[table] = total;
  }
  return deleted;
}
