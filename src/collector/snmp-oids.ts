/*===== SNMP Object IDs =====*/
// The objects the collector reads (PLAN.md 3.4), shared with the simulated switches that serve them (`src/sim/`).
// Table columns are given without the row index: the poller appends `.<ifIndex>`.

export const OID = {
  /*------ SNMPv2-MIB ------*/
  sysDescr: "1.3.6.1.2.1.1.1.0",
  /** Hundredths of a second since the agent started; the poller's clock for rates, and how a reboot shows. */
  sysUpTime: "1.3.6.1.2.1.1.3.0",
  sysName: "1.3.6.1.2.1.1.5.0",

  /*------ IF-MIB ifTable ------*/
  ifEntry: "1.3.6.1.2.1.2.2.1",
  ifOperStatus: "1.3.6.1.2.1.2.2.1.8",
  ifInErrors: "1.3.6.1.2.1.2.2.1.14",
  ifOutErrors: "1.3.6.1.2.1.2.2.1.20",

  /*------ IF-MIB ifXTable ------*/
  ifXEntry: "1.3.6.1.2.1.31.1.1.1",
  /** The short name links use: `Gi0/24`, `Po1`. */
  ifName: "1.3.6.1.2.1.31.1.1.1.1",
  ifHCInOctets: "1.3.6.1.2.1.31.1.1.1.6",
  ifHCOutOctets: "1.3.6.1.2.1.31.1.1.1.10",
  /** Megabits per second. A port-channel reports its members' sum. */
  ifHighSpeed: "1.3.6.1.2.1.31.1.1.1.15",
  /** The port's description. */
  ifAlias: "1.3.6.1.2.1.31.1.1.1.18",

  /*------ ENTITY-MIB ------*/
  /** `entPhysicalModelName.1`: the chassis (or the stack's first member), `WS-C2960G-24TC-L`. */
  entPhysicalModelName: "1.3.6.1.2.1.47.1.1.1.1.13.1",

  /*------ CISCO-CDP-MIB cdpCacheTable ------*/
  // Rows are indexed by `<ifIndex>.<deviceIndex>`: the local port, then one number per neighbour on it.
  cdpCacheEntry: "1.3.6.1.4.1.9.9.23.1.2.1.1",
  /** The neighbour's address as 4 raw bytes (for `cdpCacheAddressType` ip). */
  cdpCacheAddress: "1.3.6.1.4.1.9.9.23.1.2.1.1.4",
  /** The neighbour's hostname, with its domain when it has one set. */
  cdpCacheDeviceId: "1.3.6.1.4.1.9.9.23.1.2.1.1.6",
  /** The neighbour's port in long form: `GigabitEthernet0/23`. */
  cdpCacheDevicePort: "1.3.6.1.4.1.9.9.23.1.2.1.1.7",
  cdpCachePlatform: "1.3.6.1.4.1.9.9.23.1.2.1.1.8",

  /*------ Port-Channel Membership ------*/
  /**
   * IEEE8023-LAG-MIB `dot3adAggPortAttachedAggID`, indexed by a physical port's ifIndex: the ifIndex of the LACP
   * Port-channel it is bundled in, 0 when it isn't. Read from the real s_212 and core_4500_1. (CISCO-PAGP-MIB lists the
   * same ports but with 0 there for an LACP channel, so it isn't read.)
   */
  dot3adAggPortAttachedAggID: "1.2.840.10006.300.43.1.2.1.1.13",
  /**
   * IF-MIB `ifStackStatus`, indexed by `<higher ifIndex>.<lower ifIndex>`: a Port-channel over each of its members, for a
   * channel the LAG table doesn't list (PAgP). It also stacks other interfaces, so only rows over a `Po` count.
   */
  ifStackStatus: "1.3.6.1.2.1.31.1.2.1.3",
} as const;

/** `ifOperStatus` values (RFC 2863), by number. */
export const OPER_STATUS: Record<number, string> = {
  1: "up",
  2: "down",
  3: "testing",
  4: "unknown",
  5: "dormant",
  6: "notPresent",
  7: "lowerLayerDown",
};
