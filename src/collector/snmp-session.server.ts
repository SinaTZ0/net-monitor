import snmp from "net-snmp";
import type { Session, Varbind } from "net-snmp";

/*===== SNMPv3 Sessions =====*/
// One session per switch (PLAN.md 3.4): SNMPv3 authPriv with SHA and AES-128, the user the rollout configures
// (PLAN.md 4.1). Only GETs of named objects, and walks of single columns at discovery; never a walk of a whole table.

/** How long one request waits for its answer, and how many times it is sent again. */
const TIMEOUT_MS = 2000;
const RETRIES = 1;
/** Rows per GETBULK in a walk: a 2960's port table fits in one or two answers. */
const WALK_REPETITIONS = 25;
/** Objects per GET. A poll of a 48-port switch asks for ~250; one packet stays well under the 1,500-byte MTU. */
const GET_CHUNK = 24;

export type SnmpCredentials = { user: string; authKey: string; privKey: string };

/** Where a switch's agent listens: its address on port 161, or a local port for a simulated one. */
export type SnmpTarget = { host: string; port: number };

/** A value as read: `bigint` for 64-bit counters, `number` for the other integers, `Buffer` for strings and bytes. */
export type SnmpValue = bigint | number | Buffer | string | null;

/*===== Values =====*/
/**
 * A varbind's value in a usable type, or null when the agent has no such object (`noSuchObject`, `noSuchInstance`,
 * `endOfMibView`). net-snmp hands `Counter64` over as the raw big-endian bytes, which can be shorter than 8.
 */
function valueOf(varbind: Varbind): SnmpValue {
  if (snmp.isVarbindError(varbind)) return null;
  if (varbind.type === snmp.ObjectType.Counter64 && Buffer.isBuffer(varbind.value)) {
    let result = 0n;
    for (const byte of varbind.value) result = (result << 8n) | BigInt(byte);
    return result;
  }
  return varbind.value as SnmpValue;
}

/** A string value (an octet string) as text, or null. */
export function asText(value: SnmpValue | undefined): string | null {
  if (value == null) return null;
  return Buffer.isBuffer(value) ? value.toString("utf8") : String(value);
}

/** An integer value (a counter, gauge, enumeration or timeticks) as a number, or null. */
export function asNumber(value: SnmpValue | undefined): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  return null;
}

/** A 64-bit counter, or null. */
export function asBigInt(value: SnmpValue | undefined): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  return null;
}

/** An IPv4 address sent as 4 raw bytes (CDP's `cdpCacheAddress`), or null. */
export function asIpv4(value: SnmpValue | undefined): string | null {
  return Buffer.isBuffer(value) && value.length === 4 ? [...value].join(".") : null;
}

/*===== Session =====*/
export type SnmpSession = {
  /** The values of `oids`, by OID. A missing object reads as null; a timeout or an auth failure throws. */
  get: (oids: string[]) => Promise<Map<string, SnmpValue>>;
  /** Every row of one column: index suffix (`10124`, `10124.1` for CDP) → value. */
  walk: (column: string) => Promise<Map<string, SnmpValue>>;
  close: () => void;
};

export function openSnmpSession({
  target,
  credentials,
}: {
  target: SnmpTarget;
  credentials: SnmpCredentials;
}): SnmpSession {
  const session: Session = snmp.createV3Session(
    target.host,
    {
      name: credentials.user,
      level: snmp.SecurityLevel.authPriv,
      authProtocol: snmp.AuthProtocols.sha,
      authKey: credentials.authKey,
      privProtocol: snmp.PrivProtocols.aes,
      privKey: credentials.privKey,
    },
    { port: target.port, timeout: TIMEOUT_MS, retries: RETRIES },
  );
  // A socket error (an unreachable network) also fails the request in flight; without a listener it would crash.
  session.on("error", () => {});

  const getChunk = (oids: string[]) =>
    new Promise<Varbind[]>((resolve, reject) =>
      session.get(oids, (error, varbinds) => (error ? reject(error) : resolve(varbinds ?? []))),
    );

  return {
    async get(oids) {
      const values = new Map<string, SnmpValue>();
      // One after the other: a switch's CPU answers SNMP at low priority, and a burst of requests only queues there.
      for (let start = 0; start < oids.length; start += GET_CHUNK) {
        for (const varbind of await getChunk(oids.slice(start, start + GET_CHUNK))) {
          values.set(varbind.oid, valueOf(varbind));
        }
      }
      return values;
    },
    walk(column) {
      const rows = new Map<string, SnmpValue>();
      const prefix = `${column}.`;
      let last = column;
      return new Promise((resolve, reject) =>
        session.subtree(
          column,
          WALK_REPETITIONS,
          // Returning true ends the walk. An agent with an empty table can answer every GETBULK with the column's own
          // OID as `noSuchInstance`, which is still "inside" the subtree: without this check net-snmp asks again for
          // ever (the simulated s_414 and s_415 did, and their CDP walk held up every poll after it).
          (varbinds) => {
            for (const varbind of varbinds) {
              if (varbind.oid.startsWith(prefix)) rows.set(varbind.oid.slice(prefix.length), valueOf(varbind));
            }
            const next = varbinds.at(-1)?.oid ?? last;
            const stuck = next === last || varbinds.some((varbind) => snmp.isVarbindError(varbind));
            last = next;
            return stuck;
          },
          (error) => (error ? reject(error) : resolve(rows)),
        ),
      );
    },
    close() {
      session.close();
    },
  };
}
