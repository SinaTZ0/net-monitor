# What Remains

Where net-monitor stands on 2026-11-16 (`main` at `7c3134c`), and everything not done yet: features not built,
features built but never checked against the real switches, the rollout, and the questions only the network team can
answer. `PLAN.md` stays the source of truth for the design; this file is the to-do list drawn from it. Strike items out
here as they're done.

Phases 1–6 and part of Phase 8 are built and tested against the simulated network (`pnpm collector:sim`,
`pnpm dev:sim`, README.md → Simulated Network). Nothing has run on the monitor server yet, and only one switch (s_111)
has ever talked to the app.

## 1. Features Not Built

### Pages and settings

- **`/settings/users`** (PLAN 3.7): there is no page to add users, change roles or reset passwords. Today the only
  ways to make an account are `deploy/deploy.sh admin <email>` (an admin) and `pnpm db:seed`, so viewers can't be
  created from the app at all.
- **`/settings/devices`** (PLAN 3.7): no page to add, edit or remove devices, links and parents, or to turn SNMP/SSH
  on per device. Devices come only from the topology seed and from accepting CDP drift on `/settings/topology`;
  positions are set in the map's Arrange mode.
- **Drawing links on the map** in edit mode (Phase 8). Links are edited nowhere in the UI yet (see the line above).
- **Side-by-side diff** on `/configs/$deviceId` (PLAN 3.7 asks for "side-by-side or unified"): only unified is built.
- **Config versions on the device page** (PLAN 3.7): `/devices/$deviceId` links to the config history but doesn't
  list the versions itself.

### Monitoring

- **Live push** (Phase 8): the map and pages poll (10–30 s). Planned as Postgres `LISTEN/NOTIFY` → SSE.
- **Devices that answer ping but aren't in the database** (PLAN 3.9, `/settings/topology`): needs a ping sweep of the
  management ranges; not built.
- **"Unknown senders" list** (Phase 5): syslog from an address that isn't a device is stored and shows its sender's
  address on `/events`, but there's no separate list to review and add them from.
- **SNMP on the core switch** (Phase 8, PLAN 9 Q1): the core (`512-3`, a 3750 stack) isn't polled; its address isn't
  known yet. Every uplink is measured at the access switch's end only.
- **Per-user logins on the switches** (TACACS+/RADIUS, Phase 8): the switches use shared local accounts, so the audit
  log names `administrator`, not the person. Needs an AAA server and a change on every switch.

### Notifications

- **Email (SMTP) channel** (PLAN 3.6): the channel kind exists in the code but can't be created. Bale, Telegram and
  webhook work.

### Topology from the real network

- **Discovery and merge scripts** (PLAN 3.9, Phase 0/1): `scripts/discover/` (read-only SSH across both buildings,
  following CDP), `scripts/topology-build.ts` and `scripts/drawio-import.ts` don't exist yet. Their output, a reviewed
  `topology/topology.json` and `topology/diagram-report.md`, is what the production database is seeded from. Today
  only `topology/simulated.json` exists.

### Operations

- **Operator guide** `docs/operations.md` (Phase 7): add a switch, rotate the SNMP and SSH credentials, add a
  notification channel, what each alert means.
- **Switch rollout script** (Phase 7): dry run → apply → verify → save, for the 4.1 template, in batches.

## 2. Built, Not Yet Checked on the Real Network

Each phase's exit check, all waiting for the LAN (PLAN 5):

| Phase | Check                                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2     | A real switch (or test host) going down turns `down` within ~30 s and back `up`; its children show `unreachable`. Docker keeps syslog's source address. |
| 3     | The main building's map matches the corrected draw.io diagram; the second building's map is arranged; both show live state.                             |
| 4     | A large file copy across a link shows on the map within ~30 s, within ~10% of `show interface` load.                                                    |
| 5     | Logging in to the test switch and changing a description gives exactly one login and one change message in a real Bale chat, both on `/events`.         |
| 6     | A change on the test switch gives a new version ~90 s later with the right diff, linked from the alert; a fetch with no change stores nothing.          |
| 8     | A saved switch's `show startup-config` and `show running-config` normalize to the same text (no false "Not saved"); the SSH user may read startup.      |

Also unknown until tried on the switches:

- Whether the low-privilege SSH user needs `show running-config view full` (PLAN 9), and the privilege level it gets
  (4.1 template, `username nmon-ssh privilege <N>`).
- Real SNMPv3 walks (none were recorded; the simulation is synthesized).
- Port up/down syslog lines in the new format (only old buffer lines were captured).

## 3. Rollout and Production (Phase 7)

- Pick and set up the monitor server (Q6): a Linux VM on the management network with a fixed IP.
- Apply the 4.1 switch template to every switch of both buildings (~45–50) in 2–3 windows, inside the access hours
  (08:00–16:00, Sat–Thu), chain edges first, about 5 at a time.
- Production deploy with `deploy/deploy.sh`; backups include the database (audit log and config history).
- Confirm per switch: syslog arriving, SNMP OK, config v1 archived, right position and links on the map.
- One week of clean running with only real alerts (the Phase 7 exit).
- Move from plain HTTP to the internal CA certificate (`TLS_MODE=files`).
- **Clean up the test switch s_111** (192.168.0.24). These lines are in its running-config only, not saved, and a
  reload drops them; remove them at the end of testing, or save them deliberately:
  - `logging host 192.168.94.253` → `no logging host 192.168.94.253`
  - `service timestamps log datetime msec localtime show-timezone` → `service timestamps log uptime`
  - `service sequence-numbers` → `no service sequence-numbers`
  - `archive` / `log config` / … → `no archive`
  - the temporary user `nmon-dev` → `no username nmon-dev` (replaced by `nmon-ssh`)

## 4. Questions for the Network Team

PLAN.md section 9 has the full list and what each one blocks. Still open:

- **Q1** core switch: its address, what the diagram's "core NN" numbers mean, and whether to monitor it.
- **Q2–Q4** diagram conflicts: core port 15 twice, n_313's "?" ports, two APs on s_413 p21.
- **Q5** AP models and whether they answer SNMP.
- **Q6** the monitor server and its IP.
- **Q8** notification channel: a Bale bot token and group (or Telegram/email).
- **Q9** firestation links' medium and speed (for utilisation colours).
- **Q10, Q19** a LAN NTP source: s_111's clock reads 1994, and the access time-range runs on that clock.
- **Q12** the second building: name, address range, uplinks, how the two buildings connect.
- **Q13** who runs the read-only discovery, with which account, and when.
- **Q14** retention numbers (7 d raw traffic, 400 d rollups, 90 d raw syslog, 2 y events, configs forever).
- **Q15** appending the monitor's address to `ip_policy_access01` on every switch, with no time-range.
- **Q16–Q17, Q20** the other syslog receivers (192.168.185.46, 192.168.3.204), the RW community user, and
  192.168.3.200's broad access.
- **Q18** s_021 p22: a second link to s_013 or a stale description.
- **Q21** what `192.168.94.254` is, so the monitor server doesn't end up behind the same address.
- **Q22** `show startup-config` for the SSH user's privilege level.

Security recommendations for the network team (PLAN 8), outside this project: move local users from type-7
`password` to `secret`, and restrict or remove the v2c RW community.

## 5. Known Limitations

- SSH host keys are trusted on first use: the first fetch of each switch takes whatever key it offers.
- The config-change alert goes out at once with the commands; its line counts only exist once the fetch has run
  ~90 s later (unlogged changes carry them).
- The nightly fetch and the archive's automatic fetches skip devices whose SSH is off; "Fetch now" reads any.
- Availability counts only a device's own `device_down` time, not time spent `unreachable` behind a failed parent, and
  nothing while the collector itself was stopped.
- Jobs start in the app process on its first request, not at boot (Nitro loads the server entry lazily); the Docker
  health check makes that request within seconds.

## 6. Later (Not v1)

From PLAN 10: CPU/memory/temperature, PoE budget, MAC/ARP tables ("where is this host plugged in"), NetFlow/sFlow top
talkers, config compliance checks, pushing config from the UI, multi-site support.
