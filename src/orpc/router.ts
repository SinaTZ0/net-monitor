import { availabilityRangeProcedure } from "#/orpc/availability/procedure";
import { collectorStatusProcedure } from "#/orpc/collector/procedure";
import {
  configDevicesProcedure,
  configDiffProcedure,
  configFetchAllProcedure,
  configFetchNowProcedure,
  configOverviewProcedure,
  configTextProcedure,
  configTrustHostKeyProcedure,
} from "#/orpc/config/procedure";
import { deviceDetailProcedure, deviceListProcedure } from "#/orpc/device/procedure";
import { eventExportProcedure, eventListProcedure } from "#/orpc/event/procedure";
import { implementer } from "#/orpc/implementer.server";
import { mapCampusProcedure, mapSavePositionsProcedure, mapSnapshotProcedure } from "#/orpc/map/procedure";
import {
  notificationCreateChannelProcedure,
  notificationDeleteChannelProcedure,
  notificationOverviewProcedure,
  notificationSetRuleProcedure,
  notificationSetThrottleProcedure,
  notificationTestProcedure,
  notificationUpdateChannelProcedure,
} from "#/orpc/notification/procedure";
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
  availability: { range: availabilityRangeProcedure },
  config: {
    devices: configDevicesProcedure,
    overview: configOverviewProcedure,
    diff: configDiffProcedure,
    text: configTextProcedure,
    fetchNow: configFetchNowProcedure,
    trustHostKey: configTrustHostKeyProcedure,
    fetchAll: configFetchAllProcedure,
  },
  device: {
    detail: deviceDetailProcedure,
    list: deviceListProcedure,
  },
  event: {
    list: eventListProcedure,
    export: eventExportProcedure,
  },
  map: {
    campus: mapCampusProcedure,
    snapshot: mapSnapshotProcedure,
    savePositions: mapSavePositionsProcedure,
  },
  notification: {
    overview: notificationOverviewProcedure,
    createChannel: notificationCreateChannelProcedure,
    updateChannel: notificationUpdateChannelProcedure,
    deleteChannel: notificationDeleteChannelProcedure,
    setRule: notificationSetRuleProcedure,
    setThrottle: notificationSetThrottleProcedure,
    test: notificationTestProcedure,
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
