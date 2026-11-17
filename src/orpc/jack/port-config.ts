import { shortPortName } from "#/lib/port-names";

/*===== Port Settings from a Running-Config =====*/
// What the jack and hub finders need to know about each port (PLAN.md 3.12), read from the archived running-config: whether
// it logs link changes at all, whether it is a trunk, and its access VLAN. Pure, so it's tested against config text.

export type PortConfig = {
  /** Short port names whose link changes never reach syslog. */
  silentPorts: string[];
  trunkPorts: string[];
  /** Access VLAN by short port name, for ports that name one. */
  vlans: Record<string, number>;
  /** Voice VLAN (`switchport voice vlan`) by short port name: an IP phone's own VLAN (the hub finder). */
  voiceVlans: Record<string, number>;
  /** Ports switched off by hand (`shutdown`): the unused-port list shows them apart. */
  shutdownPorts: string[];
  /** Members of a port-channel (`channel-group`): links between switches, never a wall jack. */
  channelPorts: string[];
  /** A duplex set by hand (`duplex half` / `duplex full`), by short port name: a classic cause of errors. */
  duplex: Record<string, "half" | "full">;
  /** The port's `description`, by short port name. */
  descriptions: Record<string, string>;
};

/**
 * Reads the `interface` sections of a running-config. A port is silent when it has `no logging event link-status`,
 * or when the switch turned link logging off for every port (`no logging event link-status global`, IOS-XE) and the
 * port doesn't turn it back on. Port-channels and VLAN interfaces are left out: a wall jack is a physical port.
 */
export function readPortConfig(config: string): PortConfig {
  const lines = config.split("\n");
  const offEverywhere = lines.includes("no logging event link-status global");
  const result: PortConfig = {
    silentPorts: [],
    trunkPorts: [],
    vlans: {},
    voiceVlans: {},
    shutdownPorts: [],
    channelPorts: [],
    duplex: {},
    descriptions: {},
  };

  let port: string | null = null;
  let logs: boolean | null = null;
  const finish = () => {
    if (port !== null && (logs === false || (logs === null && offEverywhere))) result.silentPorts.push(port);
    port = null;
    logs = null;
  };

  for (const line of lines) {
    /*------ Section Start ------*/
    if (!line.startsWith(" ")) {
      finish();
      const found = /^interface (\S+)$/.exec(line);
      if (found) {
        const name = shortPortName(found[1]);
        if (!/^(Po|Vl|Lo|Tu)/.test(name)) port = name;
      }
      continue;
    }
    if (port === null) continue;

    /*------ Port Lines ------*/
    const setting = line.trim();
    if (setting === "no logging event link-status") logs = false;
    else if (setting === "logging event link-status") logs = true;
    else if (setting === "switchport mode trunk") result.trunkPorts.push(port);
    else if (setting === "shutdown") result.shutdownPorts.push(port);
    else if (setting.startsWith("channel-group ")) result.channelPorts.push(port);
    else if (setting === "duplex half" || setting === "duplex full")
      result.duplex[port] = setting === "duplex half" ? "half" : "full";
    else if (setting.startsWith("description ")) result.descriptions[port] = setting.slice("description ".length);
    else {
      const vlan = /^switchport access vlan (\d+)$/.exec(setting);
      if (vlan) result.vlans[port] = Number(vlan[1]);
      const voice = /^switchport voice vlan (\d+)$/.exec(setting);
      if (voice) result.voiceVlans[port] = Number(voice[1]);
    }
  }
  finish();
  return result;
}
