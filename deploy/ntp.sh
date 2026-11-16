#!/bin/sh
# The switches' time source (PLAN.md 3.10): chrony, as the `ntp` service in `compose.prod.yaml`, from the app's image.
# It serves the time and never sets this server's clock (`-x`), so it needs no privileges: it runs as `node` (`-U`) and
# listens on an unprivileged port, which Compose publishes as UDP 123. With NTP_UPSTREAM it follows that server (a LAN
# one, such as a domain controller) and serves the time it learns; without one, or while it's unreachable, it serves
# this server's own clock. Either way every switch agrees with the monitor, which is what the logs and diffs need.
set -eu

conf=/tmp/chrony.conf
{
  if [ -n "${NTP_UPSTREAM:-}" ]; then
    echo "server ${NTP_UPSTREAM} iburst"
  fi
  # A low stratum, so a switch that also has another source prefers a better one.
  echo "local stratum 10 orphan"
  echo "allow all"
  echo "port 1123"
  # No control socket or command port: nothing administers it at run time.
  echo "cmdport 0"
  echo "bindcmdaddress /"
  echo "driftfile /tmp/chrony.drift"
  echo "pidfile /tmp/chronyd.pid"
} > "$conf"

exec chronyd -d -x -U -f "$conf"
