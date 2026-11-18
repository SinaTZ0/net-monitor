# Network Monitor — Plan

A small, self-hosted dashboard for the Cisco switches of **two buildings** (the main building and a second one of about
the same size, so roughly 45–50 switches). It does three things:

1. **Audit log + alerts**: records every SSH/console login (success, failure; IOS 15.0 doesn't log SSH logouts) and every configuration change
   (who, from where, which commands), and sends a notification for each.
2. **Config archive**: keeps a copy of every switch's running-config after each change, with a readable diff.
3. **Live map**: a custom graphic of each building (floors, south/north side, switches, links) plus the link between
   the buildings, showing whether each switch is reachable and how much traffic each link carries.

Anything beyond that (full NMS features: CPU/memory/temperature, NetFlow, auto-provisioning) is out of scope for v1.
See "Later" at the end.

Built from [`template-start`](https://github.com/SinaTZ0/template-start) (TanStack Start, oRPC, Drizzle + Postgres,
Better-Auth, pg-boss, Paraglide fa/en, Docker Compose deploy), plus [React Flow](https://reactflow.dev)
(`@xyflow/react`) for the map.

Topology inputs: `topology/phv1.drawio` (the original draw.io file, titled "ساختمان اصلی" / Main Building) and
`topology/phv1.drawio.png` (an export of the same diagram). The second building has no diagram yet. **The diagram may
contain mistakes**, so it is used for names, floors and layout only. Links are confirmed from what the switches report
themselves (CDP), see 3.9.

---

## 1. Inventory

### Main building (from the diagram, **unverified**: may contain mistakes, checked against CDP in Phase 0)

23 managed switches on the management network `192.168.0.0/24`, 7 access points on `192.168.48.0/23`. "Core port"
means the orange labels in the diagram; they are assumed to be ports on a core switch that isn't drawn (see Open
Questions). Rows marked ✔ were checked against the switch's own running-config (`field-data/`), see 4.0.

| Area      | Side  | Switch             | IP    | Links                                                                                                           |
| --------- | ----- | ------------------ | ----- | --------------------------------------------------------------------------------------------------------------- |
| 4th floor | South | s_411_2960g        | .0.29 | p24 → s_412 p23                                                                                                 |
|           |       | s_412_2960g        | .0.30 | p24 → s_413 p22                                                                                                 |
|           |       | s_413_2960g        | .0.31 | p23 → core 19 · p16 → AP Floor5-Site-Girls · p21 → AP Amphi Floor3 + AP s-Floor4-temp                           |
|           | North | n_411_2960g        | .0.38 | p23-24 → core 17-18 · p22 → n_412 p23                                                                           |
|           |       | n_412_2960g        | .0.39 | p24 → AP N-Floor4(Manager)                                                                                      |
| 3rd floor | South | s_311_2960g        | .0.27 | p24 → core 15 · p23 → s_312 p24                                                                                 |
|           |       | s_312_2960g        | .0.28 | p21 → s_314 p1                                                                                                  |
|           |       | s_314_2960 (not G) | .0.44 | —                                                                                                               |
|           | North | n_311_2960g        | .0.36 | p24 → n_313 p22                                                                                                 |
|           |       | n_312_2960g        | .0.37 | p24 → n_313 p21                                                                                                 |
|           |       | n_313_2960g        | .0.40 | p23-24 → core 13-14 · ? → AP N-Floor3 · ? → AP Session Room Floor3                                              |
| 2nd floor | South | s_212_2960g        | .0.25 | p23-24 → core 11-12 · p22 → s_213 p24                                                                           |
|           |       | s_213_2960g        | .0.26 | —                                                                                                               |
|           | North | n_211_2960g        | .0.35 | p24 → core 7                                                                                                    |
| 1st floor | South | s_111_2960g        | .0.24 | p24 → core 15 (duplicate of s_311?)                                                                             |
|           | North | n_111_2960g        | .0.34 | p24 → core 5                                                                                                    |
| Ground    | South | s_012_2960g        | .0.22 | p24 → core 21                                                                                                   |
|           |       | s_013_2960g ✔      | .0.21 | Po1 (p23+p24, LACP) → core 3750 stack "512-3" Po6 · p22 → s_021 p24 · p19 → AP ws_01 (WAP4410N, not in diagram) |
|           |       | s_021_2960g ✔      | .0.23 | p24 → s_013 p22 · p22 trunk, also described "Uplink_s_013_2960g_port22" (verify) · p11 → AP Library             |
|           | North | n_011_2960g        | .0.33 | p23 → core 1 · p24 → firestation42 p24                                                                          |
| Outside   | —     | firestation49      | .0.49 | p24 → core 22 · p23 → firestation41 p24                                                                         |
|           |       | firestation41      | .0.41 | —                                                                                                               |
|           |       | firestation42      | .0.42 | —                                                                                                               |

APs: Floor5-Site-Girls .48.50 · Amphi Floor3 .49.171 · s-Floor4-temp .48.31 · N-Floor4(Manager) .48.154 ·
N-Floor3 .48.236 · Session Room Floor3 .48.234 · Library .48.32.

**Daisy chains** (they matter for alert dependencies): s_411→s_412→s_413→core · s_314→s_312→s_311→core ·
n_311/n_312→n_313→core · n_412→n_411→core · s_213→s_212→core · s_021→s_013→core · firestation42→n_011→core ·
firestation41→firestation49→core. (These chains are only as right as the diagram. CDP will confirm them.)

**Diagram issues already visible**: core port 15 used twice (s_311 and s_111) · two "?" ports on n_313 · s_413 p21
feeding two APs · in the file, all 11 switch-to-switch links are properly attached, but 10 of the 12 core-port lines
and 1 of the 7 AP lines are attached at one end only.

**Found in the running-configs** (s_013, s_021): s_013's uplink is a 2×1G LACP port-channel (p23+p24) to a 3750
stack (core-side Po6), not "p23 → core 3", so the orange numbers may not be core port numbers · s_013 p19 has an AP
(`Accesspoint_ws_01_wap4400n`) that the diagram doesn't show · s_021 has two active trunks (p22 and p24) both described
as the uplink to s_013, while s_013 only has one port (p22) going to s_021: either a stale description or a second
link.

### Second building (no data yet)

Same size as the main building, so expect about 20–25 switches and a similar number of APs. Unknown so far: switch
names and IPs (same `192.168.0.0/24` range or another one), where its uplinks land (same core or its own), and how it
connects to the main building. Phase 0 discovery fills this table. A diagram is optional, since the map can lay it
out automatically.

---

## 2. Decisions

| Topic                    | Decision                                                                                                                                                       | Why                                                                                                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build vs buy             | Build                                                                                                                                                          | Only three features needed. LibreNMS/Zabbix are heavy and their UI didn't fit.                                                                                      |
| Base                     | `template-start` from GitHub (`main` = `0770be0`, the pg-boss commit; identical to the local copy)                                                             | Auth, DB, i18n, deploy, error viewer, jobs already solved.                                                                                                          |
| Map                      | React Flow (`@xyflow/react`)                                                                                                                                   | Custom nodes and edges, ports as handles, pan/zoom, group nodes for floors. MIT.                                                                                    |
| Processes                | **app** (web + jobs) and **collector** (syslog, ping, SNMP) as separate containers from one image                                                              | A deploy or crash of the web app must not drop syslog or leave gaps in traffic data.                                                                                |
| Storage                  | Postgres only (no TimescaleDB, no Redis)                                                                                                                       | About 60–70 devices across both buildings. Raw samples kept 7 days, rollups for a year. pg-boss already lives in Postgres.                                          |
| Background work          | pg-boss jobs (template's `defineJob`)                                                                                                                          | Config fetch, notifications, rollups and retention need retries or schedules. The collector only _enqueues_; workers run in the app.                                |
| Live updates             | v1: TanStack Query `refetchInterval` 10 s. v2 (optional): Postgres `LISTEN/NOTIFY` → oRPC event iterator (SSE)                                                 | Polling is enough for this many devices and has no moving parts.                                                                                                    |
| SNMP                     | v3 authPriv, read-only, ACL to the monitor's IP                                                                                                                | v2c sends community strings in clear text.                                                                                                                          |
| Reachability             | ICMP via `fping` (installed in the image), batched                                                                                                             | One process pings all ~70 hosts every 10 s with loss and RTT. No native Node modules.                                                                               |
| Notifications            | Pluggable channels: Bale bot (default), Telegram bot, email (SMTP), generic webhook                                                                            | Telegram may be blocked. Bale's bot API is Telegram-compatible.                                                                                                     |
| Time                     | Store UTC (`timestamptz`), show Asia/Tehran (UTC+03:30, no DST since 2022)                                                                                     | Switches send local time. The receive time is authoritative and device time is kept for reference.                                                                  |
| Topology source of truth | Database, seeded from a reviewed `topology/topology.json` that merges **CDP discovery (links, ports, models)** with **the diagram (names, floors, positions)** | The diagram may be wrong, and most of its core-port lines aren't attached at both ends. The switches' own CDP tables are the ground truth for who connects to whom. |
| Topology sources         | In priority order: CDP → interface descriptions (`Uplink_<host>_port<N>`, also SNMP `ifAlias`) → diagram                                                       | Descriptions are maintained on the switches and mostly right, but can be stale (s_021 p22).                                                                         |
| Switch access            | Monitor's IP appended to each switch's existing management ACL (`ip_policy_access01`), no time-range                                                           | The switches only accept SSH/SNMP/ping from two admin hosts during office hours (see 4.0).                                                                          |
| Buildings                | `building` level above floors, in v1                                                                                                                           | Two buildings now. Adding the level later would mean reworking the schema, the map and the filters.                                                                 |

---

## 3. Architecture

```
                         ┌───────────────────────── monitor server (LAN) ──────────────────────────┐
 ~48 switches ─syslog 514/udp─►┐                                                                   │
          ◄──SNMPv3 get───────┤  collector (node, long-running)                                     │
          ◄──ICMP (fping)─────┤   ├─ syslog listener → parse → syslog_messages + events             │
 ~14 APs ◄──ICMP──────────────┘   │       └─ CONFIG_I → enqueue config.fetch (debounced)            │
                                  │       └─ any alertable event → enqueue notify.event             │
                                  ├─ pinger (10 s) → device state machine → events (down/up)        │
                                  ├─ SNMP poller (30 s map ports / 5 min all ports) → samples       │
                                  └─ heartbeat row every 10 s                                       │
                                               │                                                    │
                                           Postgres  (app tables + pgboss schema)                    │
                                               │                                                    │
 browser ◄── Caddy ◄── app (Nitro: oRPC + SSR) ┤ + pg-boss workers:                                  │
                                               │   config.fetch (SSH "show run") · notify.event      │
                                               │   traffic.rollup · retention.prune · config.fetch-all│
                                               │   collector.watchdog · report.daily                  │
                         └──────────────────────────────────────────────────────────────────────────┘
```

### 3.1 Collector process

- Code in `src/collector/`, entry `src/collector.server.ts`. Bundled with esbuild into `deploy/collector.mjs` in the
  image, the same way the template bundles seeds, and run from the app image as its own Compose service
  (`command: ["node", "deploy/collector.mjs"]`, `restart: unless-stopped`). `APP_PROCESS=collector` lets it start
  without the auth secrets; `pnpm collector` runs it in development (needs `fping` on the host).
- Reuses `src/db/`, the env loader, pino logging and the job definitions (enqueue only).
- **Networking**: bridge network with `514:514/udp` published, so `db` resolves as in the template. Docker's
  iptables DNAT normally preserves the switch's source IP. **Verify on the monitor server** (native Linux Docker).
  The dev machine can't answer this: its `docker` is Docker Desktop's engine, whose port proxy shows every sender as
  `172.17.0.1` (seen 2026-11-16). Fallback: `network_mode: host` with Postgres published on `127.0.0.1:5432`.
- Graceful shutdown: stop polling, flush buffered writes, close the UDP socket.
- Writes a heartbeat (`collector_heartbeat.at`) every 10 s. The app shows a "data is stale" banner and the watchdog job
  alerts when it's older than 60 s.

### 3.2 Syslog pipeline

- `dgram` UDP socket on 514. Messages are RFC 3164-ish. Real lines from s_111 (IOS 15.0(2)SE2, 4.1 timestamps,
  captured 2026-11-16, in `field-data/syslog/`):
  - `<189>11978: 011974: *Mar 13 02:18:55.185 Tehran: %SYS-5-CONFIG_I: Configured from console by nmon-dev on vty0 (192.168.94.254)`
  - `<189>11974: 011970: *Mar 13 02:18:45.899 Tehran: %SEC_LOGIN-5-LOGIN_SUCCESS: Login Success [user: nmon-dev] [Source: 192.168.94.254] [localport: 22] at 02:18:45 Tehran Sun Mar 13 1994`
  - `<188>11979: 011975: *Mar 13 02:19:05.965 Tehran: %SEC_LOGIN-4-LOGIN_FAILED: Login failed [user: nmon-dev] [Source: 192.168.94.254] [localport: 22] [Reason: Login Authentication Failed] at 02:19:05 Tehran Sun Mar 13 1994`
  - `<189>11976: 011972: *Mar 13 02:18:52.190 Tehran: %PARSER-5-CFGLOG_LOGGEDCMD: User:nmon-dev  logged command:shutdown `
  - `%LINK-3-UPDOWN: Interface GigabitEthernet0/3, changed state to down` /
    `%LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/3, changed state to down` (port events; only
    seen in the local buffer so far, in the old uptime format)
- What the captures showed:
  - **Two leading numbers**: the first (`11978:`) is the counter IOS adds to every message sent to a syslog host; the
    second (`011974:`) comes from `service sequence-numbers` and is the one used for gap detection.
  - **`*` before the timestamp** means the clock is not authoritative (NTP not synced). The switch clock is in 1994,
    so device time is stored for reference only and the receive time is used everywhere.
  - **No `%SYS-6-LOGOUT`** on this IOS version for SSH sessions. Logout isn't recorded; the audit log shows logins
    and changes only.
  - **One SSH attempt can log two `LOGIN_FAILED` lines** (one per auth method the client tries). Failed logins
    from the same source within a few seconds are counted as one attempt for alerts.
  - `CFGLOG_LOGGEDCMD` has a double space after `User:x` and a trailing space after the command. Trim both.
  - Admin shutdown / no shutdown on a port with no link logs nothing; only real link changes produce
    `LINK`/`LINEPROTO` lines.
- Device lookup by **source IP**, not hostname. Unknown source → stored with `device_id = null` and shown in an
  "unknown senders" list.
- Every message goes to `syslog_messages` (raw, 90-day retention). Known mnemonics also create a row in `events`
  (long retention), with parsed `user`, `source_ip` and `command`.
- **Grouping config commands**: CFGLOG_LOGGEDCMD lines from the same device and user are attached to the following
  CONFIG_I event (which closes the group, since there is no LOGOUT), so one notification says "admin from
  192.168.1.10 changed s_413: 4 commands" instead of sending five messages.
- **Our own logins** (the config fetcher's SSH user from the monitor IP) are tagged `system` and never alert.
- Parser is pure functions with unit tests over real captured lines (fixtures from Phase 0).
- `service sequence-numbers` on the switches lets us detect lost UDP messages (gaps per device → warning).

### 3.3 Reachability and device state

- `fping -C 1 -q -t 800 <ips…>` every 10 s, parsed per host (RTT or loss).
- Per-device state machine: `up` → `down` after **3 consecutive** misses (~30 s); `down` → `up` after **2** hits. This
  avoids flapping alerts.
- **Dependencies**: each device has a `parent_device_id`, set by the network tree (3.9) and never by hand. If the
  parent is down, the child becomes `unreachable` instead of `down`, and only the parent alerts.
- Extra state `degraded`: ping OK but SNMP failing for more than 3 polls (wrong credentials, ACL, high CPU).
- Every transition writes `device_status` (current) and a `down`/`up` event (history, used for availability %).

### 3.4 SNMP polling (bandwidth)

- `net-snmp` npm package, SNMPv3 authPriv, credentials from env (same user on every switch; per-device override later
  if needed).
- **Discovery** (at start and hourly, per switch): `sysDescr`, `sysUpTime`, `ifName`, `ifAlias`, `ifHighSpeed`
  → `interfaces` table (ifIndex ↔ name). CDP neighbours (`cdpCacheDeviceId`, `cdpCacheDevicePort`) are stored to
  suggest and check links, and to fill in the "?" ports on n_313.
- **Fast poll, 30 s**: only ports that appear on the map (uplinks/downlinks, ~90 ports across both buildings). GET `ifHCInOctets`,
  `ifHCOutOctets`, `ifOperStatus`, `sysUpTime`.
- **Slow poll, 5 min**: all ports. Octets, `ifOperStatus`, `ifInErrors`/`ifOutErrors`, for the device detail page.
- Rate = Δoctets × 8 / Δt, using the switch's `sysUpTime` delta when available (not wall-clock), to avoid jitter.
  Discard the sample when the counter goes backwards (64-bit wrap is effectively impossible, so this means a reboot or
  counter clear, detected by `sysUpTime` decreasing) or when Δt is more than 3× the interval.
- Only GETs on specific OIDs, never full table walks on the fast loop (walks raise 2960 CPU). Max 4 switches polled in
  parallel; timeout 2 s, 1 retry.
- A link's traffic is read from **one side** (`links.measure_side`), normally the switch end that is polled.
- **Port-channels (LACP)**: a bundled link (e.g. s_013 Po1 = Gi0/23 + Gi0/24) is one link on the map, measured on the
  Port-channel's own ifIndex. Its capacity is the Po's `ifHighSpeed` (2000 for 2×1G). Member ports are still polled
  for status, so a link that loses one member shows as degraded instead of down.

### 3.5 Config archive

- On CONFIG_I: enqueue `config.fetch { deviceId }` with `startAfter: 90 s` and `singletonKey: device id`. A second
  CONFIG_I while a fetch is still waiting is dropped, so a burst of changes gives one fetch, 90 s after the first
  change. A change made after that fetch has started queues a new one. Needs `policy: "stately"` on the job: on a
  `standard` queue pg-boss doesn't drop by key (Phase 1 added `options` and `policy` to `defineJob`, docs/backend/jobs.md
  → Collapsing a Burst).
- Job: SSH (`ssh2`) as a dedicated low-privilege user, `terminal length 0`, `show running-config` (or
  `show running-config view full` if the user is not level 15, decided in Phase 0), normalize (drop
  `Building configuration…`, `Current configuration : N bytes`, `! Last configuration change at …`,
  `! NVRAM config last updated …`, `ntp clock-period`), hash (sha256), store only if the hash changed.
- Store full text per version (`config_versions`). Diffs are computed when viewed (`diff` package). Configs are small
  (~10–20 KB).
- The notification for a config change links to the diff page and includes a short summary (`+5 −2 lines`) and the
  commands from CFGLOG.
- **Nightly `config.fetch-all`** (cron) catches changes whose syslog was lost, and any config drift.
- Also flags **unsaved changes** (running ≠ startup) by comparing `show startup-config`, normalized the same way
  (plus its `Using N out of M bytes` header). Done in Phase 8: the nightly fetch alerts (`config_unsaved`), not the
  fetch after a change, which finds it unsaved as a rule. An account that may not read it leaves the state unknown.
- **Host keys**: pinned on the first fetch that works (trust on first use). A switch offering another key isn't read
  until an admin trusts it; `ssh_host_key_changed` once per new key (Phase 8).
- Credentials: env vars (`SWITCH_SSH_USER`, `SWITCH_SSH_PASSWORD` or a key). Never in the DB, never logged.
- The switches run IOS 15.0, which only offers old SSH algorithms. Verified with `ssh2` (pure JS, no native
  binding) against s_111 on 2026-11-16: `kex: diffie-hellman-group14-sha1`, `serverHostKey: ssh-rsa`,
  `cipher: aes128-cbc`, `hmac: hmac-sha1`.
- **Secrets in archived configs**: the switches use reversible type-7 passwords and a plain-text SNMP community, so
  every archived config contains them. `/configs` is admin-only, and the viewer, diff and download mask
  `password 7 …`, `secret …`, `community …` and `key …` values by default (hash is computed on the unmasked text).

### 3.6 Notifications

- `notify.event { eventId }` job → loads the event → renders a Persian message (Paraglide, server-side) → sends to every
  enabled channel whose rule matches the event type. Retries with backoff (pg-boss). Each attempt is logged in
  `notifications`.
- Default rules: config change ✅, login success ✅, login failed ✅ (grouped: max 1 message per device+source per 5 min,
  with a count), device down/up ✅, port up/down on map links ✅, everything else off.
- Channels: Bale bot, Telegram bot, SMTP email, generic webhook. Config is stored in the DB; secrets (bot tokens, SMTP
  password) are encrypted with an env key.
- `report.daily` (cron, 08:00 Tehran = 04:30 UTC): yesterday's logins, changes, outages and availability %. It also
  acts as an "I'm alive" signal: if it doesn't arrive, the monitor itself is down.

### 3.7 Web app

Pages (all behind login. No public sign-up: users are created by an admin or a seed. Roles: `admin`, `viewer`):

| Route                     | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/` Map                   | Campus view: the two buildings as boxes with a health summary (switches up/down, worst link) and the inter-building link with its traffic. Click a building to open its map.                                                                                                                                                                                                                                                                                                                                              |
| `/map/$buildingId`        | React Flow map of one building, legend, "last updated" time, stale-data banner, filter (show APs / only problems); a compact view (`?view=compact`): every device one cell, problems first, each saying what is wrong and for how long, links down or full and failed logins included                                                                                                                                                                                                                                     |
| `/devices`                | Every device: kind, address, building and floor, model, state; search and state filter. Admins add devices here (3.10) and act on a selection (3.10 → Group actions)                                                                                                                                                                                                                                                                                                                                                      |
| `/devices/$deviceId`      | Header (state, uptime, model, IOS, IP), ports table (status, speed, current in/out, errors), traffic charts (1 h / 24 h / 7 d / 30 d), recent events, config versions                                                                                                                                                                                                                                                                                                                                                     |
| `/events`                 | Filterable audit log: type, device, user, source IP, date range. Export CSV.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/configs/$deviceId`      | Version list; side-by-side or unified diff between any two versions; download                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/settings/devices`       | Devices, links, parents, positions (admin)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/settings/notifications` | Channels, rules, "send test message" (admin)                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `/settings/users`         | Users and roles (admin)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `/devices/add`            | A switch (one address or a range) added in stages, or any other device (an access point among them) by a short form (3.10). (admin)                                                                                                                                                                                                                                                                                                                                                                                       |
| `/network-tree`           | Every device's upstream device, worked out from CDP, and what keeps the tree from applying (3.9)                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `/settings/topology`      | CDP check: links in the DB that CDP disagrees with, CDP neighbours missing from the DB, devices that answer ping but aren't in the DB. Accept or ignore each one. (admin)                                                                                                                                                                                                                                                                                                                                                 |
| `/tv`                     | Kiosk view for a wall screen: full screen, dark, no chrome. Opens on the command center: the whole network as one live radial map (core in the middle, switches round the ring, traffic flowing on the links, problems called out), with health, core traffic, open problems, busiest links and recent events around it. `?view=compact` shows the status wall, `?view=map` the diagrams; either can rotate between buildings every N seconds. Behind the same sign-in as every page (any role); sign the screen in once. |

**Map (React Flow) details**

- `FloorGroupNode`: one per floor (and "Outside"), with south and north columns, like the diagram. Child nodes use
  `parentId`.
- `SwitchNode`: name, IP, state colour (green up · red down · grey unreachable · amber degraded · dashed when no data),
  uptime, a small badge when there were logins or changes in the last hour. Ports used by links are **handles**,
  placed on the left or right as in the diagram, labelled with the port number.
- `ApNode`: compact, ping state only.
- `CoreNode`: a single box collecting all "core NN" ports (or a real switch, if the core is added).
- `TrafficEdge`: stroke width on a log scale of bps, colour by utilisation of link speed (<50% green, <75% amber,
  ≥75% red, by the busier direction); purple dashed with "down since" when a port on it was up before and isn't now
  (`interface.last_up_at`), grey dashed when it was never connected or an end is down or unreachable; label
  `↓120M │ ↑30M` with each rate amber or red by its own share, tooltip with a sparkline of the last hour.
- Click a node → side `Sheet` (template primitive) with a summary and a link to the device page. Click an edge → traffic
  chart for that link.
- **Edit mode** (admin, "Arrange"): drag nodes and floors, save positions. A panel beside the canvas lists the devices
  that can come onto the map: those in no building yet and this building's devices off the map (open), then the ones on
  it and each other building's (closed until opened or searched). Dropping another building's device on a floor moves
  it to this building (`device.move`); the menu beside each row does the same without dragging. An other device's link
  is drawn from a handle on its box to a switch or a hub (an other device with the hub icon), with the switch's port if
  known (`map.addLink`, in place of the link it had; several devices may share a port); the link sheet removes it
  (`map.removeLink`). Links between switches come from CDP (3.9).
- Canvas forced to `dir="ltr"` (page stays RTL). Client-only render (no SSR for the canvas). `fitView` on load.
- One oRPC call `map.snapshot { buildingId }` returns devices, states, links and the latest rates in one query (~30
  nodes per building, trivial). `map.campus` returns the per-building summaries.
- Links that leave the building (to the other building, or to the core if it sits in the other building) end at an
  `ExternalNode` ("→ Building 2"), which links to that building's map.
- Initial positions: the main building from the draw.io geometry, so its first map looks like the existing diagram.
  The second building (no diagram yet) gets an automatic layout: one row per floor, south on the left, north on the
  right, chains in CDP order. Arrange it in edit mode, or draw it in draw.io and import it the same way.

**Charts**: decided in Phase 4: no library. Two series of a few hundred points are a small SVG component
(`src/components/shared/traffic-chart/`) that keeps the app's fonts, Persian digits and theme tokens, with a crosshair,
a keyboard range input and a table view. Read the raw table for ≤ 24 h and the 5-minute rollup beyond that.

### 3.8 Data model (Drizzle, Postgres)

| Table                  | Key columns                                                                                                                                                                                                                                           | Retention      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `building`             | id, name, sort, map_position (where its box sits on the campus view)                                                                                                                                                                                  | —              |
| `area`                 | id, building_id, name, kind (`floor`/`outside`), sort, position, size                                                                                                                                                                                 | —              |
| `device`               | id, name, kind (`switch`/`core`/`other`; an AP is `other` with icon `wifi`), icon, mgmt_ip (unique), building_id, area_id, side (`south`/`north`/null), parent_device_id, model, os_version, snmp_enabled, ssh_enabled, position_x/y, notes           | —              |
| `interface`            | id, device_id, if_index, if_name, if_alias, speed_mbps, oper_status, last_seen_at · unique(device_id, if_index)                                                                                                                                       | —              |
| `cdp_neighbor`         | device_id, local_port, remote_device_id (text), remote_ip, remote_port, remote_platform, first_seen_at, last_seen_at                                                                                                                                  | current + 30 d |
| `link`                 | id, a_device_id, a_port, b_device_id (null = external), b_label, b_port, kind (`uplink`/`chain`), measure_side, speed_override_mbps, members jsonb (LAG member ports per side, null for a single port). Ports are interface names and may be `Po<N>`. | —              |
| `device_status`        | device_id (pk), state, since, last_ping_at, rtt_ms, consecutive_fail, last_snmp_at, sys_uptime                                                                                                                                                        | current only   |
| `traffic_sample`       | interface_id, ts, in_bps, out_bps, in_err, out_err · pk(interface_id, ts)                                                                                                                                                                             | 7 days         |
| `traffic_5m`           | interface_id, bucket, in_avg, in_max, out_avg, out_max                                                                                                                                                                                                | 400 days       |
| `syslog_message`       | id, received_at, device_id, source_ip, severity, facility, mnemonic, seq, device_time_text, message                                                                                                                                                   | 90 days        |
| `event`                | id, at, device_id, type, actor_user, actor_ip, data jsonb, syslog_message_id, is_system                                                                                                                                                               | 2 years        |
| `config_version`       | id, device_id, fetched_at, sha256, content, trigger (`syslog`/`scheduled`/`manual`), event_id                                                                                                                                                         | keep all       |
| `notification_channel` | id, kind, name, config_encrypted, enabled                                                                                                                                                                                                             | —              |
| `notification_rule`    | id, event_type, channel_id, enabled, throttle_seconds                                                                                                                                                                                                 | —              |
| `notification`         | id, event_id, channel_id, status, attempts, sent_at, error                                                                                                                                                                                            | 90 days        |
| `collector_heartbeat`  | id (single row), at, version, stats jsonb                                                                                                                                                                                                             | —              |

Event `type` values: `login_success`, `login_failed`, `logout`, `config_changed`, `config_saved`, `device_down`,
`device_up`, `device_unreachable`, `port_down`, `port_up`, `port_errdisabled`, `syslog_gap`, `collector_stale`.
(`port_errdisabled` comes from `%PM-4-ERR_DISABLE`. Access ports use `storm-control action shutdown` with a 30 s
errdisable recovery, so these can repeat. They're logged, but their notification rule is off by default.)

Volume check (both buildings): fast poll ≈ 90 ports × 2,880/day ≈ 260k rows/day. Slow poll ≈ 1,200 ports × 288/day
≈ 350k rows/day. That's about 4.3M rows in the 7-day raw table, which plain Postgres handles easily (consider monthly
partitions on `traffic_5m` only if it grows past ~100M rows).

### 3.9 Topology: discovery and reconciliation

The diagram can be wrong and the second building has none, so links are not typed in by hand. They come from the
switches.

Buildings and floors don't need the topology file (2026-11-17): an admin adds, renames and deletes buildings on the
campus page and a building's floors in its map's arrange mode (`building.*` procedures). A building with devices
can't be deleted; a deleted floor's devices stay in the building, off the map, in the devices panel. The topology file
is an optional import on top: its seed matches buildings and floors by name, so it merges with what was made by hand.

- **Phase 0: one-off discovery script** (`scripts/discover/`, read-only, runs before anything is configured on the
  switches). It SSHes in with the existing admin account and runs only `show` commands: `show version`,
  `show cdp neighbors detail`, `show interfaces status`, `show interfaces description`, `show ip interface brief`. It
  starts from a seed list (a ping sweep of the management range plus known IPs) and follows each CDP neighbour's
  management IP, so it also finds switches nobody remembered. Output: `field-data/<ip>/*.txt` and a merged
  `field-data/discovery.json`.
- **Merge** (`scripts/topology-build.ts`):
  - **Devices** from discovery (IP, hostname, model, IOS version, serial).
  - **Links** from CDP, where both ends agree (A says "B on Gi0/24", B says "A on Gi0/22"). One-sided entries (e.g. to
    an AP or an unmanaged box) are kept but flagged. CDP entries from members of the same port-channel (same
    neighbour, ports in one `channel-group`) are collapsed into one `Po<N>` link with `members`.
  - **Interface descriptions** (`Uplink_<host>_port<N>`, `Accesspoint…`) as a cross-check: a description that
    disagrees with CDP goes into the report, and for devices without CDP it suggests the link.
  - **Names, building, floor, side and positions** from the diagram where the IP matches. The second building comes
    out of CDP plus a hostname convention (`s_`/`n_` + floor digit), or is filled in by hand.
  - Output: a draft `topology/topology.json` and **`topology/diagram-report.md`**, which lists every disagreement:
    wrong port numbers, missing or extra links, IP/name mismatches, devices in the network but not in the diagram, and
    the reverse. That report doubles as the list of corrections for the draw.io file.
  - A person reviews the draft once, and `db:seed:topology` loads it.
- **Ongoing**: the collector reads CDP over SNMP hourly (3.4), and `/settings/topology` shows any drift from the DB
  (re-cabling, a new switch, a moved AP). Nothing changes on the map without an admin accepting it.
- **Network tree** (2026-11-17): upstream devices come from CDP, never typed in (`src/orpc/topology/tree.ts`). Every
  core is a root; a switch hangs from the next hop toward the nearest core (fewest hops, then a pair both sides report,
  then the faster link, then its current parent, then the name). An other device, an access point among them (since
  2026-11-18 an AP is an other device with the `wifi` icon), hangs from the switch or hub its drawn link ends at
  (3.7). The tree applies only while it is complete (the gate): at least one core, every switch with a route to a
  core, and no CDP neighbour that looks like a switch missing from the monitor. It runs after each CDP read, an admin's edit and a drawn link, and writes each change as a
  `device_edited` event by the monitor; `/network-tree` shows it and what keeps the gate closed.
- Devices without CDP (some APs, unmanaged switches): entered by hand, marked `source: manual`. `retention.prune` deletes in batches
  nightly.

### 3.10 Device setup

Built 2026-11-16 (the user's request: "I add a device but it is not activated; I give the SSH user and password and the
app first takes the backup, then adds the minimal config for it to work with this app"). It replaces the rollout
script planned in 4.1 (`scripts/switch-config/`) with a page, and moves "pushing config from the UI" out of 10 for this
one template.

- **Adding a switch** (`/devices/add`, 2026-11-17: it replaced the add form, the range sheet and the `/settings/setup`
  pages), in stages:
  1. **Address**: the monitor signs in with its own account (`SWITCH_SSH_USER`), pins the host key, reads
     `show version` (hostname, model), `show cdp neighbors detail` and the running-config, backs the config up, and
     stores the switch unfinished (`device.setup_stage`), in the building whose map it was added from, or none. When it
     can't sign in nothing is stored and the page says why (the SSH side's reason). The tree runs.
  2. **What it is**: switch or core, guessed from the model; the page shows where it will hang in the tree, or why it
     can't yet.
  3. **Set up**: the template lines it lacks (below), applied once an admin agrees; Save (`write memory`) is a separate
     yes.
  4. **Check**: the first ping and SNMP answers, then it is finished.

  An unfinished switch shows "Not finished" on `/devices` with **Continue**, which reopens the flow where it stopped.

- **A range** (the user's request, 2026-11-17: add switches by a range of IPs, named by SSH, and none whose SSH doesn't
  work): the same stages as one table, for at most 256 addresses. `device.addRange` streams each address's outcome: an
  address a device already has is left alone; a TCP probe of port 22 (2 s, 32 at once) skips the silent ones; the rest
  are added as one switch is (4 at once), or reported with the reason. Stop ends the stream and starts no more
  addresses. The set-up reads 3 switches at once and applies one at a time, with Stop after the switch in hand. On the
  simulated network, `SIM_UNLISTED` (`src/sim/ssh-target.ts`) puts three switches the database doesn't list at
  192.168.0.97–99 (the last refuses the monitor's account).
- **Other devices** (access points among them): a short form (name, address and an icon, `wifi` for an AP); they are
  only pinged. An other device's link is drawn on the map (3.7).
- **Building and floor** are never asked in a form: the floor changes by dragging on the map, the building in arrange
  mode's devices panel.
- **Fix**: Check again (on a switch's page, or for a selection on `/devices`) signs in again and keeps the template's
  sections the switch still lacks in `device.setup_missing`; the devices page and the switch's page show them, and its
  page offers **Fix**, which runs the set-up stage in place. SNMP is polled only when neither `snmp` nor `access` is
  missing.
- **Group actions** (the user's request, 2026-11-17): admins tick devices on `/devices` (a box per row, one for every
  row shown; only the rows shown are acted on) and a bar at the top of the table offers: **Check again**
  (`setup.checkMany`, streamed, 4 switches at once, a toast sums it up), **Back up the config** (`config.fetchSome`
  queues `config.fetch` for those the archive reads) and **Remove** (`device.remove`, after a dialog naming them:
  ports, links, traffic and config versions go with them, events stay, the switches are untouched).
- **The monitor's account** (the user's call, 2026-11-17: no username and password on the page): every stored switch
  already takes the monitor's own privilege-15 account (`SWITCH_SSH_USER`), so the setup reads, applies and saves with
  it. The set-up stage reads the switch and shows the plan; one button applies it. The steps run in the request (the
  apply streams its steps, oRPC `asyncIteratorObject`).
- **Backup first**: the running-config is stored as a config version (trigger `setup`) before anything is typed, and
  pins the SSH host key (3.5). `show version` fills in the model, serial number and IOS version.
- **Plan** (`src/orpc/setup/plan.ts`, pure, tested on the s_013 config): only the lines of 4.1 the switch lacks, each
  with its undo and how to check it. Shown to the admin (secrets hidden) before anything is typed; applying reads the
  switch again and refuses if the plan changed in between.
  - **Access list**: the monitor's SSH, ping and SNMP (and the NTP server's answers, with the clock option) go into the
    list on the management interface's `ip access-group … in`, **at the top**, numbered below its first line (IOS
    appends an unnumbered line at the bottom, after any `deny` that would catch it). With no room there, before the
    first line that would deny them; with neither, at the bottom. A line counts as already there only if it lets the
    traffic in at every hour (no `time-range`). The list is never renumbered or re-applied. Standard or numbered lists
    are left to the admin.
  - Clock (an option, on by default): `no clock summer-time`, `ntp server <NTP>`; other NTP servers stay.
  - Syslog: `logging host <MON>`, date timestamps, `service sequence-numbers`, `logging source-interface` the
    management interface. Logins: `login on-success/on-failure log`. `archive` → `log config` with `hidekeys`, typed
    before the lines that carry secrets so the switch hides them in its own log.
  - SNMPv3 (`ACL-MON`, view `RO`, group `MON`, the user from `SNMP_*`); an existing user is left as it is. The
    monitor's account isn't planned: the switch had it before it was stored (privilege 15, so it reads the whole config
    and the startup-config; 9, #22 stays open). A vty `access-class` is noted for the admin.
- **Apply**: the access-list lines in one configuration session, then a fresh sign-in must work, then the rest in a
  second session, then every line is checked in a fresh `show running-config` (and `show snmp user`). A line the switch
  refuses, or one missing afterwards, undoes everything typed so far, newest first. Then the device's SSH and SNMP
  monitoring is updated, the archive reads it with the monitor's own account (a warning if that fails), and the page
  waits up to 15 s for a syslog message from it (a warning if none comes).
- **Save** is a separate button (`write memory`): until then a reload takes the switch back to what it had.
- **Secrets in CFGLOG**: the collector hides passwords and keys in typed commands (`hideCommandSecrets`) before a
  syslog line is stored, in case a switch has no `hidekeys` or doesn't count a key as one.
- **NTP server**: the `ntp` service in `compose.prod.yaml` (chrony from the app's image, `deploy/ntp.sh`) serves the
  time on UDP 123 without setting the server's clock, from `NTP_UPSTREAM` if set (a LAN source, such as a domain
  controller), else the server's own clock. The switches' ACLs already let NTP in from anyone (4.0). Fixing the clocks
  makes the `Administrators_Access` time-range apply at the real hours.
- **Backups you can find**: config versions are kept forever; a fetch that finds the text unchanged stores nothing
  new, so `/configs/$deviceId` shows how long each version was in use (until the next, or "still current, checked
  …") and a "back then" picker (yesterday, a week, a month, three months ago) that opens the version in use at that
  moment.
- **Simulated network**: every device gets a simulated SSH server (new ones within 5 s, which Add waits for) that takes `admin` / `admin`,
  has a shell with configuration mode (`src/sim/ios-config.ts`), and answers `show version`, `show ip access-lists`,
  `show snmp user` and `write memory`. The monitor's account works on a set-up switch and on one `pnpm sim ssh account
<name>` gave it to. Not tested on a real switch yet: the first run is on s_111 from the data-center
  server.

### 3.11 Terminal on a switch

Built 2026-11-17 (the user's request: a right-click menu on a switch with "Open SSH" and "Open SSH with terminal
monitor", and a ⋮ button on each switch, on the map and the devices page).

- **Menu** (`src/components/shared/device-menu/`): admins only, on switches and cores. A right-click on the switch's
  box or row opens it at the pointer, the ⋮ button below itself. A right-click while it is open, or with Shift, gives the
  browser's own menu.
- **Terminal**: in the browser (xterm.js), in a dock at the bottom of every page that keeps its terminals while the
  admin moves between pages (`src/routes/site_layout/components/terminal-dock.tsx`). The server signs in and relays:
  `terminal.open` streams the switch's output, `terminal.input` sends keys (its own rate limit), `terminal.resize` the
  size. The SSH session lives as long as the stream. "With terminal monitor" types `terminal monitor` at the first
  prompt.
- **Dock layout**: a tab per terminal (the Tabs primitive's `strip` variant). On a desktop the terminals can also show
  side by side in resizable columns (the Resizable primitive), and the dock's top edge drags to make it taller; both
  are saved in the browser. A phone shows one at a time at the default height.
- **Account (for now)**: the monitor's own (`SWITCH_SSH_USER`, privilege 15), as the user chose. So the switch logs the
  monitor's account and the syslog pipeline marks those logins and changes as the system's (never alerted). Each
  terminal is therefore recorded as a `terminal_opened` event with the admin's name and address. Later: the admin's
  own switch account, typed into the terminal.
- **Limits**: 4 terminals per admin, 2 per switch (the 2960s have 5 vty lines, and the archive and setup sign in on
  them too). The pinned host key is checked as the archive checks it. Sessions are in the app process's memory: an app
  restart ends them.

### 3.12 Tools

Planned 2026-11-17 (the user's request: "a section of tiny handy tools"). Small single-purpose pages for the network
team's day-to-day chores, grouped under **Tools** («ابزارها») in the sidebar, one flat slice each
(`/tools/<tool>` → `tools_<tool>/`). Every signed-in user may use them (they only read), and they are built for a
phone first: they are used standing in a corridor, cable in one hand.

**1. Jack finder (`/tools/jack-finder`) — built 2026-11-18.** Which switch port is this wall jack patched to? The team's
manual way: SSH to every switch of the floor, `terminal monitor` on each, plug a laptop into the jack a few times and
watch for the `%LINK-3-UPDOWN` lines. The monitor already receives those lines from every switch over syslog
(3.2: `port_up` / `port_down` events, with the receive time), so the tool needs no SSH at all:

- **Pick** a building and a floor (or the whole building: a jack can be patched to a closet on another floor), then
  **Start**. The start moment (server time) goes in the URL (`?building=&floor=&since=`), so a locked screen or a
  reload keeps the hunt. A hunt older than 2 hours has ended.
- **Watch**: `jack.watch` returns the port events of the chosen switches since the start, polled every 2 s while the
  page is open. Uplinks and links on the map (`data.linkId`) and `administratively down` lines are left out.
- **Rank**: per port, the number of state changes. Other people's PCs switching on or off change a port once; the
  person hunting unplugs and plugs several times. The top port is **found** when it changed at least 3 times and at
  least 2 more than the next one (both numbers in the code, easy to tune). The page shows the winner large, with the
  port's description and VLAN where known, the other candidates under it, and the last lines as a feed.
- **Trust check**: per switch in the scope, whether its logs can reach the monitor: the `logging` section missing from
  its setup, the switch down, or ports that don't log link changes (`no logging event link-status` in the archived
  running-config). Such a switch is named on the page, so a silent result isn't read as "no port".
- **Phone**: one column, 40px+ targets, the screen kept awake while hunting (Screen Wake Lock), a vibration when a
  port is found (Android; iOS has no vibration for web pages), and the result readable at arm's length.
- **Name this jack** (built): once a port is found, an admin names its jack (`Room 312 · B`, as on the wall plate) in
  the answer panel; the name is stored per switch port (`wall_jack`) and shown whenever that port comes up again, so
  the floor's jacks get mapped hunt by hunt. Find a host will answer with these names. Later, optionally: write the
  name to the port's `description` too (running-config only, never `write memory`).

**2. Hub finder (`/tools/hub-finder`) — built 2026-11-18.** Access ports with more than one MAC address: an unmanaged
switch or hub under a desk. Reads `show mac address-table dynamic` over SSH with the monitor's account (SNMPv3 would
need a `vlan-<id>` context per VLAN on every switch), with the host key the config archive pinned.

- **Reads**: every 30 minutes (`hub.read-all` → one `hub.read` job per switch, one SSH login each, marked as the
  system's in the audit log), and on "Read now" for a building or all. MACs age out after 5 minutes, so a port keeps
  its busiest read (`mac_port.peak_macs`) beside what it holds now: a hub busy only in the afternoon stays listed. A
  port is listed for 7 days after it last held more than one MAC; one seen again after that starts over.
- **Left out**: trunks (archived running-config), port-channels, links on the map toward a switch, ports where CDP sees
  a switch or router, and the ports of access points and hubs an admin added (an other device with the `wifi` or
  `network` icon linked there, or an AP that CDP sees).
- **Labels** (`judgePort`, from the busiest read): an IP phone with a PC behind it (one MAC in the voice VLAN, or two
  MACs in two VLANs), a PC with virtual machines (all but one MAC a hypervisor's). The rest is a likely hub. An admin
  can mark a port as expected with a note (a small switch the map doesn't have),
  kept in `hub_note` for the next time the port comes up.
- **Page**: likely hubs first, as cards with the switch port, wall jack name (from the jack finder), building and
  floor, most MACs at once and when, MACs now, the MACs themselves on request; the harmless ones folded below, then
  the switches that couldn't be read and why. Filter by building.

**3. Find a host (`/tools/find-host`) — built 2026-11-18.** A MAC or an IP → the switch and access port the machine is
plugged into, with its wall jack, building and floor, VLAN, when it was first and last seen there, and where it was
before.

- **MACs**: the hub finder's half-hourly reads now also keep every MAC of every access port (`mac_seen`: switch, port,
  VLAN, MAC, first and last seen), same exclusions (trunks, port-channels, map links, CDP switches), so a host is never
  "found" on an uplink. A machine that moved leaves its old rows: the card's "where it was before".
- **IPs**: each core with SSH on answers `show ip arp` every 5 minutes (`host.arp-read-all` → `host.arp-read`) and on
  "Read the ARP now", into `arp_entry` (core, IP, MAC, interface, VLAN, `own` for the core's own addresses, first and
  last seen) and `arp_read` (status, like `mac_read`). An IP whose MAC differs from the one it last had on that core is
  written to `arp_change` (IP, from, to, when the old MAC was last seen, at), ready for the IP-conflicts tool (4).
- **Query** (`host.find`): a MAC in any form (`aa:bb…`, `aa-bb…`, `aabb.ccdd…`, no separators, any case), a part of
  one from 4 hex digits (as on a sticker; ending-with first, at most 20), or an IPv4 address. In the address (`?q=`).
- **Page**: one card per MAC: switch · port large, jack name, place, "there at the switch's last read" or "gone since",
  VLAN, IP, the earlier places folded; "Read this switch again" (`host.read`) refreshes the answer in place. Empty
  states say why: not seen in 30 days, no account, no core read for ARP, the ARP not read yet.
- Kept 30 days (retention). `pnpm sim dupip <ip>` makes two machines share an IP on the simulated core.

**4. IP conflicts (`/tools/ip-conflicts`) — built 2026-11-18.** Two machines with one IP, each with the switch port it
is plugged into. Reads nothing new from the switches: the cores' ARP reads of find a host (3) and the switches' syslog.

- **Rule** (`findConflicts`, `src/orpc/conflict/flips.ts`): an IP's `arp_change` rows per core are cut into episodes
  (changes at most 60 minutes apart); an episode is a conflict when a MAC takes the IP back within 60 minutes of losing
  it (A → B → A). A single change (a machine replaced, a DHCP lease moved) or a lease passed along (A → B → C) isn't.
  Both numbers are named constants. A conflict whose last flip is within the hour is "going on now".
- **Page**: last 24 hours or 7 days (`?days=7`). Conflicts going on now first, in the warning tone: the IP, the core and
  interface, the number of changes, first and last flip, and each machine with how often it took the IP, whether it has
  it at the last read, and where it is (switch · port, wall jack, building and floor, VLAN, last seen, from `mac_seen`;
  "not seen on an access port" for Wi-Fi or a switch not read), with a link to find a host. Then the switches' own
  addresses taken (`ip_duplicate` events, grouped per switch, address and MAC), with where the other machine is.
- **Status**: when the cores' ARP was last read, a core whose read failed, and "Read the ARP now" (`host.read` with
  `arp`); with no core read, a note that only the syslog half works.
- **Known**: an admin marks an IP as a known conflict with a note (`ip_conflict_note`, per IP, `conflict.note`); it is
  folded under "Known" and raises no alerts.
- **Alert**: the ARP read raises an `ip_conflict` event for an IP flipping now (`src/orpc/conflict/alert.server.ts`),
  at most once per IP per 6 hours, its data naming where each machine is plugged in; on by default for new channels,
  no throttle. Notifications for `ip_duplicate` and `ip_conflict` link here.

**5. Small ones from data already collected**: MAC flap / loop alerts (`%SW_MATM-4-MACFLAP_NOTIF` in syslog); ports
unused for 30+ days (status history); error ports (CRC errors, half duplex, from the SNMP counters).

- **MAC flap / loop alerts (`/tools/loops`) — built 2026-11-18.**
  - **Syslog**: `%SW_MATM-4-MACFLAP_NOTIF` (and the Catalyst 4500's `%C4K_EBM-4-HOSTFLAPPING`) → a `mac_flap` event.
    Lines of one switch and port pair fold into one event while they keep coming (5 min apart at most, an hour at
    most per event), with each MAC, its VLAN and how often it was reported (`src/lib/mac-flap.ts`).
  - **Loop or machine moving**: 5 or more different MACs in one episode (`LOOP_MIN_MACS`) is a likely loop, judged per
    episode, so laptops docking one by one over a week don't add up to one. Loops are listed first, in the warning
    tone; when one port is an uplink (a map link or a trunk), the page says to look at the other one.
  - **Page**: last 24 h or 7 days, one card per switch and port pair with the ports' wall jacks, descriptions and map
    links, reports, most MACs at once, first and last time, the MACs on request; the switches whose lines may not reach the monitor named; polled every 15 s.
  - **Alerts**: both types are notification rules (new channels get them on: flaps throttled to one message per switch
    per 15 min, sent 30 s after the first line so a loop's count is in it; duplicates per hour). The simulator sends
    them: `pnpm sim syslog flap|loop|dupaddr`.
- **Unused ports (`/tools/unused-ports`) — built 2026-11-18.**
  - **Rule** (`judgePort`, `UNUSED_AFTER_DAYS` = 30): an access port is unused when the last poll that read it up
    (`interface.last_up_at`) is 30+ days old. One never seen up counts only once the monitor has watched the switch
    (its added time) that long; before that the card says "watched for only N days" and folds those ports.
  - **Left out**: trunks and `channel-group` members (archived running-config), links on the map, port-channels, VLAN
    interfaces, empty module slots (`notPresent`). Ports `shutdown` by hand are listed apart.
  - **Page**: counts on top (unused of all access ports, shut down, switches watched under 30 days), then one card per
    switch by building and floor: "N of M unused", the ports as chips with how long ago and the wall jack or
    description; switches with every port in use folded at the end. Filter by building.
- **Error ports (`/tools/error-ports`) — built 2026-11-18.** Every port's counters are polled (map links every 30 s,
  the rest every 5 min), so the list covers all of them.
  - **Data**: `traffic_sample.in_err` / `out_err` over the last 24 h or 7 days, per port: errors in and out, in the
    last hour, polls with errors, first and last; bytes moved from the rates, for errors per GB. Port-channels and VLAN
    interfaces left out. Most errors first (`rankErrorPorts`).
  - **Causes** (`likelyCauses`, plain words on the card): input errors → patch cord, cable or wall jack, then the far
    end's network card; output errors too → a duplex mismatch; a `duplex` set by hand in the running-config → that
    first; on a link between switches → the cable or SFP. The negotiated duplex isn't polled
    (`dot3StatsDuplexStatus` would need a column), so half duplex shows only when it is configured.
  - **Simulator**: about one access port in twenty errs by itself (a third also on the way out);
    `pnpm sim errors <switch> <port> [per-minute|off]` adds more; `pnpm sim history [days]` backdates the switches'
    added time and gives some down ports a last-up time weeks ago, so the unused list has something to show.

---

## 4. Switch-side configuration

### 4.0 What the switches have today

From the running-configs of s_013 and s_021 (2960G, IOS 15.0, last changed Nov 2022). Assume the other switches are
similar until discovery says otherwise.

- **Management ACL**: `interface Vlan1` has `ip access-group ip_policy_access01 in`. It lets in only:
  - SSH and HTTPS from `192.168.0.101` and `192.168.94.254`, and only inside the time-range `Administrators_Access`
    (Sat–Thu 08:00–16:00, no Fridays).
  - Ping from those two hosts and from `2.185.128.99`.
  - SNMP from `2.185.128.99`.
  - NTP from anyone.
  - Everything else is dropped by the implicit deny, **including the monitor's ping, SNMP and SSH**. So every switch
    needs the monitor's IP added, and all hands-on work (discovery, rollout) must happen from one of the two admin
    hosts inside the window. An SSH session still open at 16:00 is cut off.
- **The ACL differs between switches**: on s_021 the UDP lines also carry the time-range, on s_013 they don't. Scripts
  read the ACL first and never assume a fixed text.
- **Clock**: `clock timezone Tehran 3 30` plus `clock summer-time Tehran recurring …`, but Iran dropped DST in 2022,
  so the switch clocks are an hour off for half the year. The access time-range runs on that clock. NTP points at 4
  public internet servers, which are probably unreachable from the LAN.
- **Timestamps**: `service timestamps log uptime`, so syslog lines carry uptime instead of a date.
- **Existing syslog**: `logging host 192.168.185.46` is already set. It is kept; the monitor is added as a second
  host.
- **SNMP**: `snmp-server community <rw-community> RW` (v2c, read-write), reachable only from `2.185.128.99` because of
  the ACL. Many `snmp-server enable traps` lines, but no trap receiver. Left untouched by our rollout (Open Question).
- **Accounts**: `no aaa new-model`, local users `administrator`, `lanbuilding`, `aasp`, `golzarh` (privilege 15) and
  `assistant` (privilege 14, with `privilege exec level 14 show` / `clear`). Passwords are type 7, which anyone can
  reverse.
- **Management**: Vlan1, default gateway `192.168.0.1`, `ip ssh version 2` on s_021 only, `ip http secure-server` on.
- **s_111_2960g (192.168.0.24), read live on 2026-11-16**, differs again. Treat every switch as different:
  - `Administrators_Access` has a second line `periodic daily 0:01 to 23:59`, so the admin-host lines are open
    almost all day, every day.
  - Extra ACL lines: `192.168.3.200` may SSH, SNMP and ping **any** address (an existing NMS?), and `192.168.3.204`
    and `192.168.185.46` may SSH to the switch.
  - Two syslog hosts already: `192.168.185.46` and `192.168.3.204`.
  - `login on-success log` and `login on-failure log` are already configured and work without `login block-for`.
  - The clock is far worse than the DST hour: it reads March **1994** (`*`, NTP not synced), so time-ranges and
    device timestamps can't be trusted.

### 4.1 Template

Template applied to every switch (values in `<>` filled per site). The monitor's IP is `MON`, the switch's own
management IP is `SELF`.

```
! --- management access for the monitor (first, and verified before the rest) ---
ip access-list extended ip_policy_access01      ! append only, no time-range. Never remove or re-apply access-group
 permit icmp host <MON> host <SELF> echo
 permit udp  host <MON> host <SELF> eq snmp
 permit tcp  host <MON> host <SELF> eq 22

! --- time ---
no clock summer-time                ! Iran has no DST since 2022
clock timezone Tehran 3 30          ! keep the existing zone name; the parser does not depend on it
ntp server <NTP or core switch>     ! and remove the unreachable public ones once a LAN source is confirmed
service timestamps log datetime msec localtime show-timezone   ! replaces "log uptime"
service sequence-numbers

! --- syslog to the monitor (the existing logging host 192.168.185.46 stays) ---
logging host <MON>
logging trap informational          ! level 6 (s_111 already has it); the collector filters
logging source-interface Vlan1
logging buffered 64000

! --- login events ---
login on-success log
login on-failure log
! (on some IOS versions these only take effect after `login block-for …`; check in Phase 0)

! --- config change events with the commands ---
archive
 log config
  logging enable
  logging size 200
  notify syslog contenttype plaintext
  hidekeys

! --- SNMPv3, read-only, only from the monitor ---
ip access-list standard ACL-MON
 permit <MON>
snmp-server view RO iso included
snmp-server group MON v3 priv read RO access ACL-MON
snmp-server user nmon MON v3 auth sha <auth-pass> priv aes 128 <priv-pass>
snmp-server location <Area>-<Side>

! --- SSH user for config fetch (exact privilege setup decided in Phase 0) ---
username nmon-ssh privilege <N> secret <pass>
! vty access-class must allow <MON>
```

Rollback per switch: `no logging host <MON>`, `no snmp-server user nmon MON v3`, `no snmp-server group MON v3 priv`,
`no username nmon-ssh`, `no archive`, and the three monitor lines in `ip_policy_access01` (`no <seq>` inside
`ip access-list extended ip_policy_access01`). Summer time is not put back.

Rollout: done by the setup page (3.10) instead of a script. The plan below was its design: a script that connects over SSH, reads `show ip access-lists ip_policy_access01`
and the current logging/SNMP/clock lines first, shows the lines it will add (dry run), applies them, verifies them
(`show logging`, `show snmp user`, `show archive log config all`, ping/SNMP/SSH from the monitor), and only saves
(`write memory`) after verification. The ACL lines go first and are verified from the monitor before anything else.
Because of the access time-range, it runs from an allowed admin host **inside 08:00–16:00, Sat–Thu**. That's
acceptable because every change is additive and doesn't touch user traffic. One switch at a time, starting with the
edge of a daisy chain (never the switch that carries others first).

---

## 5. Phases

Each phase ends with something working and visible. Estimates are focused working days, rough.

### Step 0 — Access to one test switch (½ d, needs the network admin)

Everything after this needs a switch to test against. The switches only accept connections from two admin hosts
during office hours (4.0), so first we open one switch to the development machine.

- **Test switch: s_021_2960g (192.168.0.23).** It's the end of the s_021 → s_013 → core chain, so nothing depends on
  it, and its config is already known. If something goes wrong, only the library ports are affected.
- **`<DEV_IP>`**: the machine development runs on. Development runs in WSL2 (NAT mode), so the switch sees the
  **Windows host's LAN IP**, and that PC must be able to route to `192.168.0.0/24`. The real monitor server gets the
  same lines later, with `<MON>` (4.1).
- **The admin applies this by hand** from .0.101 / .94.254 (or the console), between 08:00 and 16:00, Sat–Thu:
  ```
  conf t
  username nmon-dev privilege 15 secret <strong-pass>     ! temporary build/test user (secret, not type 7)
  ip access-list extended ip_policy_access01             ! append only, no time-range on these lines
   permit tcp  host <DEV_IP> host 192.168.0.23 eq 22
   permit icmp host <DEV_IP> host 192.168.0.23 echo
   permit udp  host <DEV_IP> host 192.168.0.23 eq snmp
  end
  show ip access-lists ip_policy_access01                 ! note the sequence numbers of the 3 new lines
  ```
  Don't save yet.
- **Verify from `<DEV_IP>`.**
  - `ping 192.168.0.23`.
  - `ssh nmon-dev@192.168.0.23 "show version"`, then `show running-config`.
  - IOS 15.0 needs legacy SSH algorithms (the switch offers only `diffie-hellman-group-exchange-sha1`,
    `diffie-hellman-group14-sha1` and `diffie-hellman-group1-sha1`). **Verified working set** (OpenSSH 10.2, s_111):
    `-oKexAlgorithms=+diffie-hellman-group14-sha1 -oHostKeyAlgorithms=+ssh-rsa -oCiphers=+aes128-cbc`.
    The `ssh2` client uses the same list (3.5). The SSH exec channel runs one command per connection; multi-line
    config needs an interactive shell (`-tt`).
  - Once that works, the admin runs `write memory`.
- **Rollback:** `no username nmon-dev`, then `no <seq>` for each of the 3 lines inside
  `ip access-list extended ip_policy_access01`.
- **What this allows next**, with an explicit OK before each config change:
  - Read-only collection (the `show` commands of Phase 0).
  - Applying and testing the 4.1 template on this switch.
  - Capturing the parser fixtures.
- **Syslog to the dev machine:** receiving syslog in WSL needs inbound UDP 514. Instead of `networkingMode=mirrored`,
  use `scripts/windows/syslog-relay.ps1` (UDP relay Windows:514 → WSL eth0, creates the firewall rule on its first
  elevated run). A gum menu, `scripts/windows/syslog-relay-menu.ps1` (also copied to the dev PC desktop as `Syslog Relay.ps1`), starts/stops it and edits its settings.
  Switches log to the Windows LAN IP (`192.168.94.253`). The relay rewrites the source IP to the WSL gateway, so it
  also logs the real sender (`-LogFile`) for fixtures.
- **Later:** `nmon-dev` is removed at the end of Phase 7, replaced by the low-privilege `nmon-ssh` user (4.1).
- **Exit:** the development machine can ping and SSH to s_021 at any hour, and the change is saved on the switch.

**Status (2026-11-16): working, on a different switch than planned, not saved.**

- The test switch is **s_111_2960g (192.168.0.24)**, not s_021. WS-C2960G-24TC-L, IOS 15.0(2)SE2, uptime 1 y.
  s_111 carries user ports (Gi0/3, Gi0/5, Gi0/14 connected) and uplinks on Gi0/24, so be more careful than with s_021.
- `nmon-dev` exists but is **not in startup-config**; a reload removes it.
- **No dedicated ACL lines.** The switch sees the dev PC as **`192.168.94.254`** (an existing admin host: something
  between the PC at `.94.253` and the switch translates the address) and lets it in through that host's lines. On
  s_111 the time-range is effectively always open (4.0), so access works at any hour here, but not necessarily on
  other switches. UDP from `.94.254` is allowed, so SNMP will work too.
- Syslog relay: running, with the firewall rule allowing `192.168.0.24`. Path verified switch → Windows → WSL.
- **Unsaved running-config on s_111** (added for fixtures; a reload reverts them):
  `logging host 192.168.94.253`, `service timestamps log datetime msec localtime show-timezone`,
  `service sequence-numbers`, `archive / log config / logging enable / logging size 200 / notify syslog contenttype
plaintext / hidekeys`. Rollback: `no logging host 192.168.94.253`, `service timestamps log uptime`,
  `no service sequence-numbers`, `no archive`.
- To finish Step 0: the admin decides whether to `write memory` (that would also save the lines above), and whether
  `<DEV_IP>` gets its own ACL lines or keeps riding on `.94.254`.

### Phase 0 — Prerequisites and field data (1–2 d, needs network access)

- Pick the monitor server: a Linux VM on the management network (2 vCPU, 4 GB RAM, 60 GB disk, Docker), with a fixed
  IP. It must reach both buildings' management addresses.
- **Run the read-only discovery script on both buildings** (3.9). The test switch is reached through Step 0. For
  the others, the script runs from an allowed admin host inside the access window, or each switch first gets the
  Step 0 ACL lines. Besides the CDP/version data it also saves, per switch (secrets redacted):
  - `show run | i username|aaa|logging|snmp|archive|ntp|line vty|access-class|ip access-group|time-range|clock|privilege exec`
  - `show ip access-lists`, `show clock detail`, `show ntp status`.
- Raw configs live in `field-data/` with type-7 passwords, secrets and communities redacted. Move the two configs
  already received (`s_013_2960g-confg.txt`, `s_021_2960g-confg.txt`) there, redacted, and delete their
  `:Zone.Identifier` files.
- Build the draft topology and `topology/diagram-report.md`. Walk through the report and fix the draw.io file where
  the diagram was wrong.
- On the **Step 0 test switch (s_021)**: apply the 4.1 template over SSH. Then:
  - capture real syslog lines for login success/failure, logout, config change with several commands, port up/down
    (`tcpdump -n udp port 514` or a tiny Node listener). These become the parser fixtures.
  - `snmpwalk` the system, ifX and CDP trees with v3 → save as fixtures (and `.snmprec` for snmpsim).
  - test the SSH user: can it run `show running-config` (or `view full`) without level 15?
  - confirm `login on-success log` works on this IOS version.
  - confirm the source IP survives Docker's published UDP port (run a container listener).
- Answer the Open Questions below.
- **Exit:** a reviewed inventory of both buildings (every switch, its IOS version and its CDP neighbours), the diagram
  report, and one switch that sends syslog and answers SNMPv3 to the monitor server. Fixtures are saved. Open
  questions answered.
- Estimate grows to **2–3 d** with the second building.

**Status (2026-11-16)**

| Item                                                  | State                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Syslog fixtures                                       | **Partly done** (on s_111): login success, login failure, config change with several commands, logging-host start → `field-data/syslog/s_111_2960g-2026-11-16.jsonl` (20 lines). Logout: not emitted by this IOS. Port up/down: only buffer lines in the old format; the next real link flap is needed |
| `login on-success log` works                          | **Done**: yes, without `login block-for`                                                                                                                                                                                                                                                               |
| Docker keeps the source IP                            | **Open**: can't be tested on the dev PC (Docker Desktop); test on the monitor server                                                                                                                                                                                                                   |
| SNMPv3 walk + `.snmprec`                              | Open (4.1 SNMP lines not applied yet)                                                                                                                                                                                                                                                                  |
| SSH user without level 15                             | Open                                                                                                                                                                                                                                                                                                   |
| Discovery on both buildings, topology, diagram report | Open                                                                                                                                                                                                                                                                                                   |
| Redact the two configs into `field-data/`             | **Done**: `field-data/configs/*.redacted.txt`; originals in gitignored `field-data/raw/`; the community name is also removed from this plan                                                                                                                                                            |
| Monitor server                                        | Open (Q6)                                                                                                                                                                                                                                                                                              |
| Open questions                                        | Q7 answered earlier; Q16 partly (a second receiver `192.168.3.204` exists); new Q20–Q21                                                                                                                                                                                                                |

### Phase 1 — Project bootstrap (1–2 d)

**Status (2026-11-16):**

| Item                                                          | State                                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Repo from the template                                        | Done (`a8937f7`)                                                                      |
| Remove `note`, media/S3/SeaweedFS, Altcha, public sign-up     | Done (`6f7baf7`). Roles `viewer`/`admin`; `deploy.sh admin` creates the first admin   |
| `enqueue` send options                                        | Done (`c6434f7`), plus a per-job queue `policy`                                       |
| `@xyflow/react`, `net-snmp`, `ssh2`, `diff`, `fping` in image | Done (ssh2's optional native builds denied in `pnpm-workspace.yaml`)                  |
| Drizzle schema (3.8)                                          | Done (`c8193f3`, migration `0001_network`). Admin seed: `pnpm db:seed`                |
| Rename Compose project, images, app identity                  | Done: `net-monitor`, images `net-monitor-app`; «پایش شبکه» / "Network Monitor"        |
| Caddy for the LAN (`TLS_MODE=files` or HTTP)                  | Done: `SITE_SCHEME=http` for testing, then `files` with the internal CA's certificate |
| `db:seed:topology` and its file format                        | Done (`src/db/seed-topology.ts`); dev data in `topology/simulated.json` (PLAN.md 6)   |
| Discovery/merge scripts, reviewed `topology.json`             | Waits for Phase 0 discovery                                                           |

Dev database: a `net_monitor` role and database on the developer's own Postgres container (localhost:5432), not
`compose.dev.yaml`'s.

- New repo `net-monitor` from `template-start` on GitHub (`main` = `0770be0`, the pg-boss commit). Rename the
  Compose project, image names and app identity. Phase 1 can start before Phase 0 ends: only the topology seed
  (last two bullets) needs the discovery output, so the Phase 1 exit waits for that part.
- Remove what this app doesn't need: the `note` feature, media/S3/SeaweedFS (`storage-init`, Caddy `/media`), Altcha
  and public sign-up. Keep: auth (sign-in only), pg-boss, error viewer, deploy tool, i18n.
- Caddy: LAN deployment. Plain HTTP first (`SITE_SCHEME=http`, docs/deployment.md → Plain HTTP on the LAN) while
  testing; then `TLS_MODE=files` with the university's internal certificate, which covers `DOMAIN` and `ERRORS_DOMAIN`.
- Add `@xyflow/react`, `net-snmp`, `ssh2`, `diff`. Add `fping` to the runtime image.
- Extend `defineJob(...).enqueue` in `src/lib/jobs.server.ts` to accept pg-boss send options (`singletonKey`,
  `startAfter`), needed by `config.fetch` and notification throttling.
- Drizzle schema for the tables in 3.8 (the first migration). Seed: admin user + roles.
- Move the Phase 0 discovery and merge scripts into the repo (`scripts/discover/`, `scripts/topology-build.ts`,
  `scripts/drawio-import.ts`). `db:seed:topology` loads the reviewed `topology/topology.json`: buildings, areas,
  devices, links and positions (diagram positions for the main building, automatic layout for the second).
- **Exit:** `pnpm dev` runs, sign-in works, the DB holds both buildings with every switch, AP and link from the
  reviewed topology.

### Phase 2 — Collector skeleton and reachability (1–2 d)

**Status (2026-11-16):** done in code and checked in the production image against s_111 (up, 2–3 ms) and two
TEST-NET devices: the dead one `down` after 3 rounds, its child `unreachable`, one event each; stopping the collector
gave one `collector_stale` event and `collector.status` → `stale: true`. Still to see on the real network: a real
switch going down and back (needs the monitor server and a test host), and the Docker source-IP question (3.1) when
syslog arrives in Phase 5. `compose.dev.yaml` has no collector: in development it runs on the host (`pnpm collector`,
with `fping` installed), like the app. `collector.status` is ready for the stale-data banner in Phase 3.

- `src/collector/` with lifecycle, heartbeat, config from env, structured logs.
- Pinger with fping, state machine, parent dependency, `device_status` + down/up events. Unit tests for the state
  machine (flap suppression, parent down → child unreachable).
- Compose: `collector` service in `compose.dev.yaml` and `compose.prod.yaml`. Dockerfile bundles the collector.
- `collector.watchdog` job (app side).
- **Exit:** stopping a test host (or blocking it) turns it `down` within ~30 s and back `up` after recovery. Children
  of a down parent show `unreachable`.

### Phase 3 — Map v1: status (2–3 d)

**Status (2026-11-16):** built against the simulated network (6). `map.campus`, `map.snapshot` and the admin's
`map.savePositions`; the campus page (`/`), the building map (`/map/$buildingId`, React Flow) with the device sheet,
filters (APs, problems only), Arrange mode, legend and stale banner; and `/tv` with `TV_TOKEN` (`tv.view`; since 2026-11-18 behind sign-in instead). A core
without a saved position is drawn as port tags beside each switch, like the diagram's "core NN" boxes, and the link
between the two cores as a pair of tags above each map. Still open: the exit check against the real network.

- `map.snapshot` procedure (contract-first, viewer role).
- Campus page (two buildings with health summaries and the inter-building link) and the per-building React Flow
  page: floor groups, switch/AP/core/external nodes, plain edges, state colours, legend, last-updated, stale banner,
  10 s refetch. Positions from the DB. Automatic layout for buildings without saved positions.
- Node click → side sheet. Admin edit mode: drag and save positions.
- `/tv` kiosk route (since 2026-11-18 behind sign-in, no token).
- Persian and English messages.
- **Exit:** the main building's map looks like the (corrected) draw.io diagram, the second building's map is
  arranged, and both show live up/down for every device.
- Estimate grows to **3–4 d** with the campus view and auto-layout.

### Phase 4 — Bandwidth (3–4 d)

**Status (2026-11-16):** built against the simulated network (6), whose switches are now real SNMPv3 agents
(`src/sim/snmp.server.ts`). The collector discovers ports (hourly and after a reboot), polls the map's ports every
30 s and the rest every 5 min, reads CDP hourly, and turns a switch `degraded` after four failed fast polls; rates use
`sysUpTime` and drop readings across a reboot, a counter reset or a gap (`src/collector/traffic-rate.ts`, tested).
`traffic.rollup` and `retention.prune` run as jobs. The map's lines show width, utilisation colour and `↓down ↑up`
labels, a hover sparkline and a link chart; `/devices/$deviceId` has ports, charts and events; `/settings/topology`
shows CDP drift with accept and ignore (`topology_ignore` table). Charts are a small SVG component, not a library
(3.7). Not done: "devices that answer ping but aren't in the DB" (needs a ping sweep). Still open: the exit check
against the real network.

- SNMP discovery (interfaces, CDP) and the fast/slow pollers. Rate calculation with reboot/gap handling, unit-tested
  against fixtures.
- `traffic.rollup` (every 5 min) and `retention.prune` (nightly) jobs.
- `TrafficEdge`: width and colour by rate and utilisation, labels, hover sparkline. Edge click → chart.
- Device page: ports table and traffic charts (pick the chart library here).
- Hourly CDP over SNMP into `cdp_neighbor`, and the `/settings/topology` drift view (3.9).
- **Exit:** a large file copy across a link shows up on the map within ~30 s, and the numbers match
  `show interface` load counters (within about 10%).

### Phase 5 — Syslog events and notifications (2–3 d)

**Status (2026-11-16):** built and checked against the simulated network (6). The collector listens on UDP
`SYSLOG_PORT` (5514; Compose publishes 514 to it), stores every line in `syslog_message` and turns logins, failed
logins (lines of one attempt folded, with a count), configuration sessions (CFGLOG commands grouped into the
`CONFIG_I`, or recorded as incomplete after 30 minutes), saves, port changes (with the map link they are on) and
sequence gaps (reported after 30 s, so a late datagram isn't one) into events (`src/collector/syslog*.ts`, parser tested
on the s_111 capture). The `SWITCH_SSH_USER` account's events are the system's and never alert. Every event, the ping
rounds' and the watchdog's too, is written by `recordEvents`, which queues `notify.event` in the same transaction.
Channels: Bale, Telegram (both with an optional Bot API address, for a mirror) and webhook, settings encrypted with
`NOTIFY_SECRET_KEY`; email is not built yet. Rules per event type and channel with a per-type throttle (failed logins 5
minutes); port events go out only for map links; an event older than 12 hours when its run comes isn't sent.
`report.daily` records yesterday's summary as a `daily_report` event at 08:00 Tehran. `/events` (filters in the URL, CSV
export), event chips on the map's nodes, and `/settings/notifications` (channels, test message, rules, latest
deliveries). Not done: a separate "unknown senders" list (their events show the sender's address in `/events`). Still
open: the exit check with the real switch and a real Bale bot.

- Syslog listener, parser (fixtures from Phase 0), raw + event storage, command grouping, system-user tagging,
  sequence-gap detection.
- `/events` page with filters and CSV export. Event badges on map nodes.
- Notification channels (Bale first), rules, throttling, `notify.event` job, "send test" button, `report.daily`.
- **Exit:** logging in to the test switch and changing an interface description produces exactly one login message
  and one change message (with the commands) in Bale, and both show on `/events`.

### Phase 6 — Config archive (2–3 d)

**Status (2026-11-16):** built and checked against the simulated network (6). A `config_changed` event (the
`CONFIG_I`, or a session recorded incomplete) queues `config.fetch` in its transaction, 90 s later, `stately` with the
device as `singletonKey`; `config.fetch-all` queues every `ssh_enabled` device at 02:00 Tehran, and `/configs` has
"Fetch all". The fetch (`src/orpc/config/ssh.server.ts`) runs `show running-config` over one SSH exec (no pager on an
exec channel), falls back to `view full` when the output isn't a whole config, normalizes it and stores it only when its
hash changed, with the lines added and removed; the device's latest attempt and its error are kept in `config_fetch`
(migration 0003). A new version is linked to the latest logged change since the version before; when there is none,
the fetch records a `config_changed` event of its own, `data.unlogged`, which alerts with `+N −M` lines. The change
notification links to `/configs/<id>?event=<id>`, which opens the version holding that change once it's fetched; it is
sent at once with the commands rather than held for the diff's line counts. `/configs` (switches, last change, last
fetch and its error) and `/configs/$deviceId` (versions with who changed what, diff against the previous or any version,
whole file, download; secrets masked with a keyed fingerprint unless shown) are admin-only. New env:
`SWITCH_SSH_PASSWORD` (app; deploy registry `password:16`). Host keys are pinned since Phase 8. Still open: the exit
check against the real test switch, and whether `nmon` needs `view full` (PLAN 9).

- `config.fetch` job (one per device per burst, see 3.5), normalization, hash, versions; `config.fetch-all` nightly; manual "fetch now"
  button.
- `/configs/$deviceId` page: versions, diff between any two, download.
- The config-change notification links to the diff.
- **Exit:** a change on the test switch produces a new version about 90 s later, with a correct diff, linked from the
  notification. A no-op fetch stores nothing.

### Phase 7 — Rollout and production (1–2 d + switch windows)

- Switch config rollout script (dry run → apply → verify → save). Roll out to all switches of both buildings (~45–50)
  in batches of about 5, one building at a time, chain edges first. Plan **2–3 windows**, all inside the switches'
  access hours (08:00–16:00, Sat–Thu, see 4.0).
- Clean up Step 0: remove `nmon-dev` and the `<DEV_IP>` lines from s_021's ACL (and from any other switch that got
  them).
- Production deploy on the monitor server with `deploy/deploy.sh`. Backups (template's tool) include the DB, so the
  audit log and config history are backed up.
- Confirm every switch: syslog arriving, SNMP OK, config v1 archived, correct position and links on the map.
- Short operator guide (`docs/operations.md`): add a switch, rotate SNMP/SSH credentials, add a notification
  channel, what each alert means.
- **Exit:** all devices green on the map, one week of clean running, and the alerts during that week are real (no noise).

### Phase 8 — Hardening and polish (ongoing, pick by need)

**Status (2026-11-16, on the simulated network):** done: the app exits on SIGTERM (it stops its job workers and the
pool; before, Docker killed it after 30 s); unsaved-config detection (each fetch reads `show startup-config`, the page
diffs it, the nightly fetch alerts with `config_unsaved`); SSH host keys pinned on first use (`ssh_host_key_changed`
once per new key, "Trust the new key" on `/configs/$deviceId`). Real-network checks: that `show startup-config` and
`show running-config` normalize to the same text on a saved switch (9, 22), and that `nmon-ssh` may read it. Also
done: `/availability`, each device's availability per month (Jalali months in Persian, Gregorian in English): uptime %,
downtime, outages, the longest, and a strip of its days. Only a device's own outages count, as in the daily report.

- Live push (LISTEN/NOTIFY → SSE) instead of polling.
- ~~Unsaved-config detection (running ≠ startup) as an alert.~~ Done.
- ~~Pin each switch's SSH host key on first fetch (trust on first use) and alert when it changes.~~ Done.
- ~~Availability report per device per month.~~ Done (`/availability`).
- Drawing links on the map in edit mode.
- Per-user TACACS+/RADIUS on the switches, so the audit log shows real people instead of a shared `admin`.
- Monitor the core switch with SNMP (all uplinks measured at the core end).

---

## 6. Development without the real network

**Status (2026-11-16):** the developer is away from the LAN, so work goes on against a simulated network. Done:
the topology file format and its seed, the simulated topology and simulated ping (below, README.md → Simulated
Network). Phase 0 recorded no SNMP walks (SNMPv3 was never set up, and v2c answers only the two admin hosts), so the
SNMP simulation has to be synthesized rather than replayed.

- **Topology**: `topology/simulated.json`, loaded by `pnpm db:seed:sim` through the real topology seed
  (`src/db/seed-topology.ts`, the file format in `src/db/topology-file.ts`). The main building is the diagram's: names,
  addresses, floors, sides, positions and the links of section 1, with the "core NN" ports on a core stack whose
  address is made up (`core_512-3_3750stack`, 192.168.0.250) and the "23-24" uplinks as port-channels. The second
  building is made up (`b2_…`, 10.20.0.0/24, a 3850 core with a 2×10G port-channel to the main core, no positions, so
  the map has to lay it out). Generated once from the draw.io file; edit the JSON by hand from now on.
- **Ping**: `pnpm collector:sim` (`SIM_NETWORK=true`, refused in production) asks `src/sim/` instead of fping. A device
  answers unless it, or a device between it and the core, is switched off with `pnpm sim off <device>`. `pnpm sim loss`
  drops a share of pings, `pnpm sim chaos on` takes random devices off for 30 s–5 min.
- **SNMP** (Phase 4): no recordings exist, so the agent is synthesized: an in-process `net-snmp` agent (it has an
  agent mode) or [snmpsim](https://github.com/lextudio/snmpsim) with generated `.snmprec` files, serving `sysDescr`,
  `sysUpTime`, the IF-MIB names and 64-bit counters that grow with a daily traffic curve, and CDP neighbours that
  match `topology/simulated.json`. A device switched off in `pnpm sim` stops answering SNMP too. **Done in Phase 4**
  with in-process net-snmp agents (README.md → Simulated Network), plus `pnpm sim burst` and `pnpm sim snmp off`.
- **Syslog** (Phase 5): a generator for logins and config changes on simulated devices, and a replay of the captured
  fixture as any switch, sent over UDP with an `@<device-ip>` envelope honoured only under `SIM_NETWORK`. **Done in
  Phase 5** as `pnpm sim syslog` (`src/sim/syslog.server.ts`); switching a device off or on also makes its neighbours
  log the port change.
- **Live syslog from the test switch in dev** arrives through the Windows relay, so its source is the relay
  (`172.31.192.1`) or, behind Docker Desktop's port proxy, `172.17.0.1`. A dev-only env map
  (`SYSLOG_DEV_SOURCE_MAP=172.17.0.1=192.168.0.24`) assigns those to the test switch. It is ignored in production.
- **SSH config fetch** (Phase 6): a fake SSH server (ssh2 server mode) returning the redacted fixture configs, edited
  per change, or the real test switch. **Done in Phase 6**: one ssh2 server per simulated switch, started by
  `pnpm collector:sim`, read by the app under `pnpm dev:sim`; `pnpm sim syslog change` edits the config it serves and
  `pnpm sim config` edits it without syslog (README.md → Simulated Network).
- **Still needs the real network**: everything the simulation can only imitate. Each phase's status lists its own
  real-network check.

## 7. Testing

Following the template's rule (small, consequential tests):

- Unit: syslog parser (real fixtures), CFGLOG grouping, rate calculation (reboot, gaps), device state machine and
  dependencies, config normalization and hashing, notification throttling.
- Integration (existing template setup): event → notification job row, config fetch storing only on change, role
  checks on settings procedures.
- Manual checklist per phase (the "Exit" lines).

## 8. Security

- The app is LAN-only. Caddy is not exposed to the internet. `/tv` is behind sign-in like every page.
- SNMPv3 authPriv with an ACL. SSH fetch user with the least privilege that can read the config. Both credentials only
  in env.
- Notification channel secrets encrypted at rest. `hidekeys` on switches so secrets don't appear in logs.
- Archived configs contain the switches' type-7 passwords and SNMP community: `/configs` is admin-only and masks them
  (3.5). Raw config files are never committed unredacted.
- Recommendation for the network team (outside this project's rollout): move local users from `password` (type 7) to
  `secret`, and restrict or remove the v2c RW community `<rw-community>`.
- The audit log is append-only from the app (no delete procedure). Retention is the only deletion.

## 9. Open questions (answer in Phase 0)

1. **Core switch**: partly answered. s_013's uplink description says it's a **3750 stack named "512-3"** (s_013 lands
   on its Po6). Still open: its IP, and what the orange numbers mean (core ports, port-channel numbers or patch-panel
   ports? s_013 is "core 3" in the diagram but Po6 on the core). Should it be monitored? (Recommended: yes,
   read-only SNMP.)
2. **Core port 15 appears twice** (s_311 p24 and s_111 p24). Which is correct? Same for any other conflicts the
   importer finds.
3. **n_313 "?" ports** to AP N-Floor3 and AP Session Room Floor3. CDP/LLDP or a site check will answer.
4. **s_413 p21** carries both AP Amphi Floor3 and AP s-Floor4-temp: is there an unmanaged switch in between?
5. **AP model**: at least one is a Cisco WAP4410N (s_013 p19). Ping only, or do they support SNMP? Who manages them
   (controller)?
6. **Monitor server**: which machine or VM, and which IP?
7. **Accounts on switches**: answered. A mix: shared (`administrator`, `lanbuilding`, `assistant`, `aasp`) and at least
   one personal (`golzarh`). The audit log names the account, so the shared ones won't show who it was.
8. **Notification channel**: Bale bot (needs a bot token and a group or channel), Telegram, or email?
9. **Firestation links** (outside): fiber or copper, and speed? Utilisation colours need the right capacity.
10. **NTP source** on the LAN.
11. **TLS**: internal CA or certificate, or plain HTTP on the LAN?
12. **Second building** (confirmed: one more, same size): its name, management IP range, whether its uplinks go to
    the same core or its own, and how the two buildings are connected (which ports, fiber speed). Is there an existing
    diagram, even a rough one? (Optional: discovery and auto-layout work without it.)
13. **Existing admin account for discovery**: discovery needs SSH with the current credentials, running only `show`
    commands. Who runs it, and when?
14. **Retention** numbers above (7 d raw, 400 d rollup, 90 d raw syslog, 2 y events, configs forever): OK?
15. **Management ACL**: can the monitor's IP (and, for Step 0, the development PC's IP) be appended to
    `ip_policy_access01` on every switch, without a time-range? Which IPs?
16. **192.168.185.46** and **192.168.3.204** (s_111 logs to both): what are these syslog receivers, and who looks at
    them? Our 4.1 timestamp/sequence-number change also changes the format they receive; is that OK for them?
17. **`<rw-community>` RW community / 2.185.128.99**: who uses them (an external NMS?), and are they still needed?
18. **s_021 p22**: an active trunk described as the uplink to s_013, like p24. A second link to s_013 (loop held by
    STP?) or a stale description?
19. **NTP**: the switches point at 4 public internet servers. Is there a reachable LAN source? The access time-range
    depends on the switch clock (see also 10). s_111's clock reads 1994, so this is more urgent than the DST hour.
20. **192.168.3.200** may SSH, SNMP and ping _any_ address on s_111. Is it an existing NMS (which one), and should
    the new monitor replace it, sit next to it, or reuse its access?
21. **192.168.94.254**: the dev PC (`192.168.94.253`) reaches the switches as `.94.254`. What is that box (NAT
    router / firewall)? The monitor server must not end up hidden behind the same address, or its traffic can't be
    told apart from the admin host's.
22. **`show startup-config` for `nmon-ssh`**: IOS gives it to level 15 by default. A lower `<N>` needs
    `privilege exec level <N> show startup-config`, or unsaved changes stay unknown. Check on the test switch (read
    only) that a saved switch's startup-config and running-config normalize to the same text.

## 10. Later (not v1)

CPU/memory/temperature, PoE budget, NetFlow/sFlow top talkers (MAC/ARP tables moved to the Tools, 3.12),
config compliance checks (e.g. "every switch has `service password-encryption`"), pushing other config from the UI (the setup page's template is in, 3.10),
multi-site support.
