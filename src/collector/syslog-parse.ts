import { dottedMac, portPair } from "#/lib/mac-flap";
import { shortPortName } from "#/lib/port-names";

/*===== Syslog Parsing =====*/
// Pure: one UDP datagram from a Cisco IOS switch → its parts and, for the messages the audit log cares about, what
// happened (PLAN.md 3.2). Shaped on real lines from s_111 (IOS 15.0(2)SE2, `field-data/syslog/`):
//
//   <189>11978: 011974: *Mar 13 02:18:55.185 Tehran: %SYS-5-CONFIG_I: Configured from console by nmon-dev on vty0 (192.168.94.254)
//
// `<189>` is the PRI; `11978:` the counter IOS puts on every message to a syslog host; `011974:` the
// `service sequence-numbers` number (what gaps are found with); `*` marks a clock that isn't NTP-synced; then the
// timestamp, the `%FACILITY-SEVERITY-MNEMONIC` tag and the text. Every part but the text may be missing (another
// `service timestamps` setting, no sequence numbers, a non-IOS sender), so each is optional.

export type ParsedSyslog = {
  /** 0–7: the tag's severity, else the PRI's. Null when there is neither. */
  severity: number | null;
  /** The tag's facility (`SEC_LOGIN`), not the PRI's. */
  facility: string | null;
  mnemonic: string | null;
  /** The `service sequence-numbers` number, when the line carries one. */
  seq: number | null;
  /** The switch's own timestamp as written (`*Mar 13 02:18:55.185 Tehran`), for reference only. */
  deviceTime: string | null;
  /** The text after the tag (or the whole line after the header when there is no tag), trimmed. */
  text: string;
};

// PRI, then up to two leading numbers, then an optional timestamp ending in ": ", then an optional tag.
const LINE =
  /^(?:<(\d{1,3})>)?\s*(?:(\d+):\s+)?(?:(\d+):\s+)?(?:([*.]?[A-Z][a-z]{2}\s+\d{1,2}\s+(?:\d{4}\s+)?\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:\s+[A-Za-z][\w/+-]*)?|\d+[ywdhms][\dywdhms:]*):\s+)?(?:%([A-Z0-9_]+)-(\d)-([A-Z0-9_]+):\s*)?([\s\S]*)$/;

/*===== Secrets in Typed Commands =====*/
// A config-change line (CFGLOG) repeats what was typed. With `archive log config hidekeys` the switch hides passwords
// itself, but a switch without it, or a key IOS doesn't count as one (an SNMPv3 user's), would send them in clear, and
// they'd be kept and sent on in notifications. So the collector hides them before anything is stored, the way
// `hidekeys` writes it.
const HIDDEN = "*****";
const COMMAND_SECRETS: RegExp[] = [
  /\b((?:secret|password)(?:\s+\d)?)\s+\S+/gi,
  /\b(auth\s+(?:md5|sha))\s+\S+/gi,
  /\b(priv\s+(?:des|3des|aes(?:\s+\d+)?))\s+\S+/gi,
  /\b(snmp-server\s+community)\s+\S+/gi,
  /\b(key(?:-string)?(?:\s+\d)?)\s+\S+/gi,
];

/** The line with the secrets of a typed command hidden; any other line as it came. */
export function hideCommandSecrets(raw: string): string {
  const at = raw.indexOf("logged command:");
  if (at === -1) return raw;
  const command = COMMAND_SECRETS.reduce(
    (text, pattern) => text.replace(pattern, `$1 ${HIDDEN}`),
    raw.slice(at + "logged command:".length),
  );
  return `${raw.slice(0, at)}logged command:${command}`;
}

/** Splits a datagram into its parts. Never throws: a line it can't read is all text. */
export function parseSyslogLine(raw: string): ParsedSyslog {
  const line = raw.replace(/[\r\n\0]+$/, "");
  const match = LINE.exec(line);
  if (!match) return { severity: null, facility: null, mnemonic: null, seq: null, deviceTime: null, text: line.trim() };
  const [, pri, first, second, time, facility, severity, mnemonic, text] = match;
  // With two numbers, the second is the sequence number; with one, IOS sent either the host counter alone (no
  // `service sequence-numbers`) or the sequence number alone (a message from the local buffer). A lone number is taken
  // as the sequence number only when it has the zero-padding `service sequence-numbers` writes (`011974`).
  const seq = second !== undefined ? Number(second) : first?.startsWith("0") ? Number(first) : null;
  return {
    severity: severity !== undefined ? Number(severity) : pri !== undefined ? Number(pri) % 8 : null,
    facility: facility ?? null,
    mnemonic: mnemonic ?? null,
    seq,
    deviceTime: time ?? null,
    text: text.trim(),
  };
}

/*===== What Happened =====*/
/**
 * The audit log's reading of a message. `config_command` is one line of a configuration session (CFGLOG): it becomes
 * part of the next `config_changed` (`src/collector/config-sessions.ts`), not an event of its own.
 */
export type SyslogFact =
  | { type: "login_success"; user: string; ip: string | null }
  | { type: "login_failed"; user: string; ip: string | null; reason: string | null }
  | { type: "logout"; user: string; ip: string | null }
  | { type: "config_command"; user: string; command: string }
  | { type: "config_changed"; user: string; ip: string | null; via: string }
  | { type: "config_saved"; user: string | null; ip: string | null }
  | { type: "port_down" | "port_up"; port: string; admin: boolean }
  | { type: "port_errdisabled"; port: string; reason: string }
  | { type: "mac_flap"; mac: string; vlan: number; ports: [string, string] }
  | { type: "ip_duplicate"; ip: string; interface: string; mac: string };

/** `[user: x] [Source: 1.2.3.4]`: SEC_LOGIN writes its details as bracketed pairs. */
function bracketed(text: string): Map<string, string> {
  const pairs = new Map<string, string>();
  for (const [, key, value] of text.matchAll(/\[(\w+):\s*([^\]]*)\]/g)) pairs.set(key.toLowerCase(), value.trim());
  return pairs;
}

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const ipOrNull = (value: string | undefined) => (value && IPV4.test(value) ? value : null);

/** What the message means for the audit log, or null for one it only stores. */
export function syslogFact(parsed: Pick<ParsedSyslog, "facility" | "mnemonic" | "text">): SyslogFact | null {
  const { facility, mnemonic, text } = parsed;
  if (!facility || !mnemonic) return null;
  const tag = `${facility}-${mnemonic}`;

  switch (tag) {
    /*------ Logins ------*/
    case "SEC_LOGIN-LOGIN_SUCCESS": {
      const pairs = bracketed(text);
      return { type: "login_success", user: pairs.get("user") ?? "", ip: ipOrNull(pairs.get("source")) };
    }
    case "SEC_LOGIN-LOGIN_FAILED": {
      const pairs = bracketed(text);
      return {
        type: "login_failed",
        user: pairs.get("user") ?? "",
        ip: ipOrNull(pairs.get("source")),
        reason: pairs.get("reason") ?? null,
      };
    }
    // `User admin has exited tty session 1(192.168.1.10)`: logged for console and telnet, not SSH on IOS 15.0.
    case "SYS-LOGOUT": {
      const found = /User (\S+) has exited tty session \S+?\(([\d.]+)\)/.exec(text);
      return found ? { type: "logout", user: found[1], ip: ipOrNull(found[2]) } : null;
    }

    /*------ Configuration ------*/
    // `User:nmon-dev  logged command:shutdown `: a double space after the user and a trailing one after the command.
    case "PARSER-CFGLOG_LOGGEDCMD": {
      const found = /User:\s*(\S+)\s+logged command:\s*([\s\S]*)$/.exec(text);
      return found ? { type: "config_command", user: found[1], command: found[2].trim() } : null;
    }
    // `Configured from console by nmon-dev on vty0 (192.168.94.254)`; from the console: `... by admin on console`.
    case "SYS-CONFIG_I": {
      const found = /Configured from (\S+) by (\S+?)(?: on (\S+))?(?: \(([\d.]+)\))?$/.exec(text);
      if (!found) return null;
      return { type: "config_changed", user: found[2], ip: ipOrNull(found[4]), via: found[3] ?? found[1] };
    }
    // `Non-volatile store configured from console by admin on vty0 (10.0.0.1)`: `write memory`, `copy run start`.
    case "SYS-CONFIG_NV_I": {
      const found = /by (\S+?)(?: on \S+)?(?: \(([\d.]+)\))?$/.exec(text);
      return { type: "config_saved", user: found?.[1] ?? null, ip: ipOrNull(found?.[2]) };
    }

    /*------ Ports ------*/
    // `Interface GigabitEthernet0/3, changed state to down` (or `administratively down`). The LINEPROTO line that
    // follows says the same about the line protocol, so only LINK makes an event.
    case "LINK-UPDOWN":
    case "LINK-CHANGED": {
      const found = /Interface (\S+), changed state to (administratively down|down|up)/.exec(text);
      if (!found) return null;
      return {
        type: found[2] === "up" ? "port_up" : "port_down",
        port: shortPortName(found[1]),
        admin: found[2] === "administratively down",
      };
    }
    // `bpduguard error detected on Gi0/7, putting Gi0/7 in err-disable state`, `storm-control error detected on ...`.
    case "PM-ERR_DISABLE": {
      const found = /^(\S+) error detected on (\S+?),/.exec(text);
      return found ? { type: "port_errdisabled", port: shortPortName(found[2]), reason: found[1] } : null;
    }

    /*------ MAC Flaps and Duplicate Addresses (PLAN.md 3.12) ------*/
    // `Host 0050.56a1.0001 in vlan 2 is flapping between port Gi0/5 and port Gi0/7` (2960/3750, IOS 12.2–15.x and
    // IOS-XE alike; a port can be a port-channel, `Po1`). The Catalyst 4500 says the same as `C4K_EBM-HOSTFLAPPING`
    // with a colon MAC. The text is searched, not anchored: some releases put a `Switch 1 R0/0: fed:` before it.
    case "SW_MATM-MACFLAP_NOTIF":
    case "C4K_EBM-HOSTFLAPPING": {
      const found = /Host (\S+) in vlan (\d+) is flapping between port (\S+) and port (\S+?)[.,]?(?:\s|$)/i.exec(text);
      const mac = found ? dottedMac(found[1]) : null;
      if (!found || !mac) return null;
      return {
        type: "mac_flap",
        mac,
        vlan: Number(found[2]),
        ports: portPair(shortPortName(found[3]), shortPortName(found[4])),
      };
    }
    // `Duplicate address 192.168.0.24 on Vlan1, sourced by 0011.2233.4455`: another machine answers ARP for one of the
    // switch's own addresses.
    case "IP-DUPADDR": {
      const found = /Duplicate address ([\d.]+) on ([^,\s]+),? sourced by (\S+)/.exec(text);
      const mac = found ? dottedMac(found[3]) : null;
      if (!found || !mac || !IPV4.test(found[1])) return null;
      return { type: "ip_duplicate", ip: found[1], interface: found[2], mac };
    }
    default:
      return null;
  }
}
