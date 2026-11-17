# net-monitor

A network monitor for the university's Cisco switches: a live map of both buildings (device state and link traffic),
an audit log of logins and configuration changes from syslog, and an archive of every switch's running-config with
diffs. Persian first (right-to-left), English second. The plan, the decisions behind it and the phases are in
[PLAN.md](./PLAN.md).

Built on [template-start](https://github.com/SinaTZ0/template-start) (its history is kept in this repo; the template's
`note` example, removed here, is read with `git show 0770be0:<path>`).

- **Backend:** contract-first [oRPC](https://orpc.dev) v2, Drizzle + Postgres, Better-Auth (email + password, sign-in
  only: an admin creates accounts), pg-boss jobs in the same Postgres, pino logging, and error tracking with a small
  self-hosted error viewer (`tools/error-viewer`, Go + SQLite).
- **Frontend:** flat route slices, shadcn components rebuilt as `primitive/`s on Base UI, Tailwind v4 tokens with
  light/dark themes, TanStack Query as the one data cache (filled by route loaders), typed search params, and Persian
  and English messages with [Paraglide JS](https://paraglidejs.com) (`/`, `/en`).
- **Field data:** `topology/` (the diagram's topology), `field-data/` (redacted switch configs, real syslog fixtures),
  `scripts/windows/` (a UDP relay that brings switch syslog into WSL for development).

## Getting Started

Requirements: Node 26, pnpm, Docker (for the dev database), Go 1.26+ (for the error viewer and the deploy tool).

```bash
pnpm install                  # installs the git hooks too
cp .env.example .env          # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
pnpm services                 # Postgres on 127.0.0.1:5432
pnpm db:migrate               # create the tables
pnpm db:seed                  # the admin from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD
pnpm dev                      # http://localhost:5173
pnpm collector                # optional, in a second terminal: pings the devices (needs fping: sudo apt install fping)
                              # away from the switches, use the simulated network instead (below)
pnpm errors                   # optional, in a second terminal: error viewer on http://localhost:8000
```

- **Signing in.** Every page is behind sign-in, and there is no sign-up: sign in as the seeded admin with
  `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` from `.env`.
- **Error viewer.** The app reports to it only when `.env` has `SENTRY_DSN=http://developmentkey@localhost:8000/1`
  (restart `pnpm dev` after setting it). The viewer's password is `admin`.
- **Git hooks.** Staged files are linted and formatted before each commit, and commit messages must follow
  [Conventional Commits](https://www.conventionalcommits.org) (`feat(map): …`, `fix(syslog): …`).
- **Simulated network.** Away from the university LAN, `pnpm db:seed:sim` loads a made-up network
  (`topology/simulated.json`: the main building from the diagram, a simulated second building, a core) and
  `pnpm collector:sim` runs the collector against it instead of pinging; no fping needed. `pnpm sim` drives it, see
  [Simulated Network](#simulated-network).
- **Browser tests.** `pnpm test:e2e` needs Playwright's browser once: `pnpm exec playwright install chromium`.

## Scripts

| Script                                 | What it does                                                          |
| -------------------------------------- | --------------------------------------------------------------------- |
| `pnpm dev` / `build` / `start`         | Dev server, production build, production server                       |
| `pnpm lint` / `lint:fix` / `typecheck` | oxlint + message check; its automatic fixes; compile, routes + tsc    |
| `pnpm lint:tw`                         | Lists non-canonical Tailwind classes (advisory)                       |
| `pnpm i18n:compile`                    | Compiles `messages/` into `src/paraglide/`                            |
| `pnpm format` / `format:check`         | Prettier (sorts Tailwind classes)                                     |
| `pnpm test` / `test:watch`             | Vitest (integration tests need the database)                          |
| `pnpm test:e2e`                        | Playwright against the production build (needs `pnpm services`)       |
| `pnpm check`                           | typecheck, lint, format check and tests                               |
| `pnpm storybook`                       | Component previews on port 6006                                       |
| `pnpm services` / `services:down`      | Starts `compose.dev.yaml`; stops it                                   |
| `pnpm db:generate` / `db:migrate`      | Record a schema change as a migration; apply it                       |
| `pnpm db:check` / `db:studio`          | Checks the migrations for conflicts; Drizzle Studio                   |
| `pnpm db:reset`                        | Empties the dev database and applies the migrations                   |
| `pnpm db:seed`                         | Creates (or promotes) the admin from `SEED_ADMIN_*`                   |
| `pnpm db:seed:topology [file]`         | Loads a topology file (`topology/topology.json` by default)           |
| `pnpm db:seed:sim`                     | Loads the simulated network, `topology/simulated.json`                |
| `pnpm db:push`                         | Schema straight into a throwaway database, never one `db:migrate` ran |
| `pnpm collector`                       | The collector (pings, heartbeat; PLAN.md 3.1), with `tsx`             |
| `pnpm collector:sim`                   | The collector against the simulated network (`SIM_NETWORK=true`)      |
| `pnpm dev:sim`                         | The app with the config archive reading the simulated switches        |
| `pnpm sim`                             | Switches simulated devices off and on, loss, chaos (below)            |
| `pnpm errors`                          | The error viewer on port 8000, with `go run`                          |
| `pnpm deploy:build`                    | Rebuilds the deploy tool's binary after a change in `tools/deploy/`   |

## Simulated Network

For work away from the switches (PLAN.md 6). It never runs in production: the app refuses to start there with
`SIM_NETWORK` set.

```bash
pnpm db:seed:sim              # once: the simulated buildings, devices and links (re-run after editing the file)
pnpm collector:sim            # a second terminal; LOG_LEVEL=info pnpm collector:sim shows each change
pnpm sim                      # every device: switched on or off, and its state in the database
pnpm sim off s_413            # s_413 goes down after 3 rounds (~30 s); s_411, s_412 and its APs go unreachable
pnpm sim on all               # back up after 2 rounds
pnpm sim loss 30              # 30% of pings unanswered: flaps the state machine has to ride out
pnpm sim chaos on             # now and then a random device goes off by itself for 30 s to 5 min
pnpm sim burst s_411 600 5    # a 600 Mbps file copy to a user on s_411 for 5 minutes: s_411 → s_412 → s_413 → core
pnpm sim snmp off s_111       # s_111 answers ping but not SNMP: degraded after ~2 minutes
pnpm sim plug s_411 Gi0/9 hub # a hub under a desk on s_411 Gi0/9, for the hub finder (also vms, phone; off)
pnpm sim dupip 10.20.8.15     # two machines share 10.20.8.15: its MAC flips on each core ARP read (off to stop)
pnpm sim errors s_411 Gi0/3 60 # 60 input errors a minute on an up port, for the error-port list (`off` stops them)
pnpm sim history 45           # as if the switches were watched for 45 days: some down ports last up weeks ago
pnpm sim reset                # everything on, no loss, no chaos, no bursts, nothing plugged
pnpm sim syslog change s_413  # a login, three commands on Gi0/5 and the CONFIG_I that closes the session
pnpm sim syslog fail s_413    # a failed SSH login (two log lines, folded into one event)
pnpm sim syslog replay s_111  # the session captured from the real s_111 (field-data/syslog/)
pnpm sim syslog loop s_212    # a loop: 12 MACs flapping between s_212's uplink and Gi0/9 (/tools/loops)
pnpm sim syslog flap s_311    # one MAC flapping between Gi0/5 and Gi0/7 (a laptop between dock and Wi-Fi)
pnpm sim syslog dupaddr s_111 # another machine answers for s_111's own address (%IP-4-DUPADDR)
pnpm sim config s_413 'interface GigabitEthernet0/9' 'shutdown'   # a change syslog never hears of
pnpm sim save s_413           # write memory: until then a change is unsaved (running ≠ startup)
pnpm sim ssh rekey s_413      # a new SSH host key, as a replaced switch has (restart collector:sim; `off` undoes it)
pnpm sim ssh account s_500    # give a switch (one not added yet, too) the monitor's account, so "Add" activates it
```

A device is named by its name, a unique start of it (`s_413`), or its address. Settings live in `.sim/` (gitignored),
which the collector reads every round. The seed only adds and updates: devices from an earlier topology stay, so empty
the database first (`pnpm db:reset`, then `pnpm db:seed`) to start from the simulated network alone.

**SNMP.** `pnpm collector:sim` also starts one real SNMPv3 agent per simulated switch (`src/sim/snmp.server.ts`) on
`127.0.0.1`, port 16100 + the device's id, answering to `SNMP_USER` / `SNMP_AUTH_KEY` / `SNMP_PRIV_KEY` from `.env`, so
the poller runs as it will against the switches. Users on the access ports and APs download and upload on a daily curve
(busiest at 11:00 Tehran time), and every port toward the core carries the users behind it. A switch that is switched off
stops answering and reboots when it comes back (uptime and counters from zero). CDP matches the links in the database,
with three planted differences for the topology check: s_111 is really on the core's Gi1/0/16, an unlisted `s_414`
hangs off s_413's Gi0/20, and an IP phone answers on n_412's Gi0/10. The agents read the devices and links when the
collector starts, so restart it after `pnpm db:seed:sim`.

**Syslog.** The collector listens on `SYSLOG_PORT` (5514). `pnpm sim syslog` sends lines the way s_111 writes them, as
the switch named, to that port on this machine (`pnpm sim` lists every scenario: logins, failures, changes, port
events, a sequence gap, the captured session). Switching a device off or on also sends its neighbours' port-down or
port-up lines. Only `pnpm collector:sim` believes the address a simulated line claims; for the real test switch behind
the Windows relay, map the relay's address with `SYSLOG_DEV_SOURCE_MAP`.

**SSH.** With `SWITCH_SSH_USER` and `SWITCH_SSH_PASSWORD` in `.env`, `pnpm collector:sim` also starts one SSH server per
simulated switch (`src/sim/ssh.server.ts`, 127.0.0.1, port 16400 + the device's id) that offers only the old algorithms
IOS 15.0 does, logs the archive's login as syslog, and prints `.sim/configs/<name>.cfg` for `show running-config`: the
redacted s_013 config with the switch's name, address and made-up passwords. `pnpm sim syslog change` edits that file
as well as logging the commands; `pnpm sim config` edits it silently. `show startup-config` prints
`<name>.startup.cfg`, which only `pnpm sim save` updates. The switches share one host key (`.sim/ssh_host_rsa_key`)
unless `pnpm sim ssh rekey` gave one its own. The app reads these servers only when it runs as
`pnpm dev:sim` (plain `pnpm dev` would try the real addresses). Delete a file in `.sim/configs/` to start that switch
over.

**Device setup.** Every device gets a server, including one added while the collector runs (within 5 s). Each takes
`admin` / `admin` as an admin's own account, which is what to type on `/settings/setup/<id>`; the archive's account
works once a switch is set up. A shell has configuration mode (`src/sim/ios-config.ts`: sections, numbered access-list
lines, SNMPv3 users and account passwords kept beside the config in `<name>.extras.json`), and `exec` also answers
`show version`, `show ip access-lists`, `show snmp user` and `write memory`. The setup page needs `MONITOR_ADDRESS` in
`.env` (any address does here: the simulated switches take the lines as typed).

## Map and Wall Screen

`/` is the campus: each building's device counts by state and the links between buildings. `/map/<id>` is a
building's React Flow map (`src/components/shared/building-map/`): floors as boxes, switches and APs with their state,
links between their ports, and the core as small port tags beside each switch, like the draw.io diagram. Both poll
every 10 s and show a banner when the collector has gone quiet. Saved positions come from the topology file or from an
admin's Arrange mode; what has none (a new building, a new switch) is laid out automatically.

A line on the map is as wide as its traffic and coloured by how full the link is (under 30%, under 70%, above), with
`↓down ↑up` on it (down is away from the core); hover it for the last hour, click it for its chart. A device's page
(`/devices/<id>`, from its sheet on the map) has every port with its traffic and errors, a chart per port and its
recent events. The collector polls the map's ports every 30 s and every other port every 5 minutes (SNMPv3,
`SNMP_USER` / `SNMP_AUTH_KEY` / `SNMP_PRIV_KEY`); `traffic.rollup` keeps 5-minute averages for 400 days and
`retention.prune` deletes old history nightly.

`/events` is the audit log: every login, failed login, configuration change (with its commands), outage and port
change, filtered by type, device, switch user, source address and date, and exported as CSV. The map marks a switch
with the last hour's logins, failures and changes.

Notifications go out from `/settings/notifications` (admins): add a Bale or Telegram bot with its group's chat ID, or a
webhook, send it a test, and choose which event types each channel gets and how often (failed logins at most once per
device and source every 5 minutes by default). Messages are in Persian; a daily report arrives at 08:00. Port events
are sent only for ports on the map's links, and logins by the monitor's own switch account (`SWITCH_SSH_USER`) never
alert.

`/configs` (admins) is the config archive: each switch's running-config, read over SSH as `SWITCH_SSH_USER` about 90 s
after a logged change (a burst of changes gives one read), every night at 02:00, and on "Fetch now" or "Fetch all". A
version is stored only when the config changed (the size header, change stamps and `ntp clock-period` don't count).
`/configs/<id>` lists the versions with who changed what, shows the diff against the version before or any other, and
downloads one; passwords and the SNMP community are masked unless "Show passwords" is on. A change no syslog told of
(found by a fetch) is recorded as an unlogged change and alerts like any other. The change notification links to its
diff. Each version says how long it was in use, and "The config back then" opens the one in use yesterday, a week, a
month or three months ago.

`/settings/setup` (admins) is device setup (PLAN.md 3.10). A switch added by hand waits there, unwatched, until an
admin opens its setup page and signs in with their own switch account: the monitor backs the config up, shows the
lines of the template (PLAN.md 4.1) the switch lacks, types them once the admin agrees (undoing them all if one fails),
and starts monitoring it. "Save" (`write memory`) is a separate step. It needs `MONITOR_ADDRESS`, the address the
switches see the monitor at; in production the `ntp` service is the switches' time source (`NTP_UPSTREAM` optional).

Each fetch also reads `show startup-config`. A switch whose running-config differs from it has changes a reload would
lose: `/configs` marks it "Not saved", its page shows those changes as a diff against the startup-config, and the
nightly fetch sends a reminder for it (`config_unsaved`). The first fetch that works pins the switch's SSH host key
(trust on first use; shown on its page as `SHA256:…`, as `ssh-keygen -l` prints it). A switch that later offers another
key isn't read: one `ssh_host_key_changed` alert per new key, and its page shows both keys with a button that trusts the
new one.

`/availability` shows how long each device was up in a month of the reader's calendar (Jalali in Persian, Gregorian in
English), worst first: uptime, downtime, outages, the longest one, and a strip of the month's days. It counts a
device's own outages only; time it was unreachable behind a switch that was down isn't held against it.

Admins also get `/settings/topology`: where the switches' CDP neighbours disagree with the links (a link on another
port, a connection the map lacks, a neighbour nobody listed, a link CDP doesn't confirm). Accept a difference to change
the map, or ignore it.

`/tv?token=<TV_TOKEN>` shows every building's map on a wall screen without signing in, read-only; add `&rotate=30` to
show one building at a time, 30 s each. It is off while `TV_TOKEN` is empty, and changing the token revokes every link
handed out (`openssl rand -hex 24` makes one).

## Layout

```text
PLAN.md                            what is being built, and in which order
src/
  routes.ts, styles.css            virtual route config (set in tsr.config.json), theme tokens
  router.tsx, server.ts, client.tsx  router + QueryClient, server entry (tracing, logs), browser entry
  routes/__root.tsx                root route: document shell, global providers
  routes/<slice>/                  one flat folder per route (docs/frontend/architecture.md)
  components/primitive/            this app's shadcn components (docs/frontend/components.md)
  components/shared/               app-made components used by several routes
  components/ui/                   untouched shadcn source, reference only
  collector.server.ts, collector/  the collector process: pinger and device states, heartbeat (PLAN.md 3.1)
  sim/                             the simulated network for development (README → Simulated Network)
  orpc/                            the API, one folder per feature (docs/backend/architecture.md)
  lib/                             auth, viewer query, jobs, logger, helpers
  db/                              Drizzle schema, client, seeds (admin, topology file)
  paraglide/                       generated message functions (gitignored, docs/frontend/i18n.md)
messages/, project.inlang/         the text per locale; Paraglide settings and config
drizzle/                           SQL migrations (generated, committed)
deploy/                            deploy.sh (the deploy tool's binary in bin/), Caddyfile, production jobs, steps/
tools/deploy/, tools/error-viewer/ the deploy tool's Go source (docs/deploy-tool.md), the error viewer
topology/, field-data/             the network as drawn and as found on the switches (PLAN.md 3.9)
scripts/windows/                   development helpers that run on the Windows host (syslog relay)
docs/                              start at backend-flow.md or frontend-flow.md
```
