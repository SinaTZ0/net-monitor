import { availabilityContract } from "#/orpc/availability/contract";
import { buildingContract } from "#/orpc/building/contract";
import { collectorContract } from "#/orpc/collector/contract";
import { configContract } from "#/orpc/config/contract";
import { conflictContract } from "#/orpc/conflict/contract";
import { deviceContract } from "#/orpc/device/contract";
import { eventContract } from "#/orpc/event/contract";
import { hostContract } from "#/orpc/host/contract";
import { hubContract } from "#/orpc/hub/contract";
import { jackContract } from "#/orpc/jack/contract";
import { loopContract } from "#/orpc/loop/contract";
import { mapContract } from "#/orpc/map/contract";
import { notificationContract } from "#/orpc/notification/contract";
import { portsContract } from "#/orpc/ports/contract";
import { sessionContract } from "#/orpc/session/contract";
import { siteContract } from "#/orpc/site/contract";
import { terminalContract } from "#/orpc/terminal/contract";
import { topologyContract } from "#/orpc/topology/contract";
import { trafficContract } from "#/orpc/traffic/contract";
import { tvContract } from "#/orpc/tv/contract";
import { setupContract } from "#/orpc/setup/contract";

/*===== API Contract =====*/
// Source of truth for the API. The browser client is typed from this, never from the router.
export const contract = {
  availability: availabilityContract,
  building: buildingContract,
  collector: collectorContract,
  config: configContract,
  setup: setupContract,
  device: deviceContract,
  event: eventContract,
  jack: jackContract,
  hub: hubContract,
  loop: loopContract,
  host: hostContract,
  conflict: conflictContract,
  map: mapContract,
  notification: notificationContract,
  ports: portsContract,
  session: sessionContract,
  site: siteContract,
  terminal: terminalContract,
  topology: topologyContract,
  traffic: trafficContract,
  tv: tvContract,
};
