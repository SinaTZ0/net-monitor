/*===== Port Names =====*/
// Cisco names a port in two forms: `GigabitEthernet0/24` (CDP, `show` output) and `Gi0/24` (`ifName`, and the links
// in the database). Everything is compared in the short form.

const SHORT_PREFIXES: [long: string, short: string][] = [
  ["TwentyFiveGigE", "Twe"],
  ["HundredGigE", "Hu"],
  ["FortyGigabitEthernet", "Fo"],
  ["TenGigabitEthernet", "Te"],
  ["TwoGigabitEthernet", "Tw"],
  ["FiveGigabitEthernet", "Fi"],
  ["GigabitEthernet", "Gi"],
  ["FastEthernet", "Fa"],
  ["Port-channel", "Po"],
  ["Ethernet", "Et"],
  ["Vlan", "Vl"],
];

/** `GigabitEthernet0/24` → `Gi0/24`. A name already short, or one it doesn't know, comes back trimmed. */
export function shortPortName(name: string): string {
  const trimmed = name.trim();
  for (const [long, short] of SHORT_PREFIXES) {
    if (trimmed.startsWith(long)) return short + trimmed.slice(long.length).trimStart();
  }
  return trimmed;
}

/** `s_413_2960g.univ.local` → `s_413_2960g`: CDP sends the hostname with the domain when one is configured. */
export function cdpHostname(deviceId: string): string {
  return deviceId.trim().split(".")[0];
}
