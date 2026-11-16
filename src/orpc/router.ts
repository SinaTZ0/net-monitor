import { collectorStatusProcedure } from "#/orpc/collector/procedure";
import { deviceDetailProcedure } from "#/orpc/device/procedure";
import { implementer } from "#/orpc/implementer.server";
import { mapCampusProcedure, mapSavePositionsProcedure, mapSnapshotProcedure } from "#/orpc/map/procedure";
import { viewerProcedure } from "#/orpc/session/procedure";
import { siteOriginProcedure } from "#/orpc/site/procedure";
import {
  topologyAcceptProcedure,
  topologyDriftProcedure,
  topologyIgnoreProcedure,
  topologyRestoreProcedure,
} from "#/orpc/topology/procedure";
import { trafficLinkProcedure, trafficPortProcedure } from "#/orpc/traffic/procedure";
import { tvViewProcedure } from "#/orpc/tv/procedure";

/*===== API Router =====*/
// Assembled with the undecorated implementer (see `implementer.server.ts`).
export const router = implementer.router({
  collector: {
    status: collectorStatusProcedure,
  },
  device: {
    detail: deviceDetailProcedure,
  },
  map: {
    campus: mapCampusProcedure,
    snapshot: mapSnapshotProcedure,
    savePositions: mapSavePositionsProcedure,
  },
  session: {
    viewer: viewerProcedure,
  },
  site: {
    origin: siteOriginProcedure,
  },
  topology: {
    drift: topologyDriftProcedure,
    accept: topologyAcceptProcedure,
    ignore: topologyIgnoreProcedure,
    restore: topologyRestoreProcedure,
  },
  traffic: {
    link: trafficLinkProcedure,
    port: trafficPortProcedure,
  },
  tv: {
    view: tvViewProcedure,
  },
});
