import { availabilityRangeProcedure } from "#/orpc/availability/procedure";
import {
  buildingCreateAreaProcedure,
  buildingCreateProcedure,
  buildingRemoveAreaProcedure,
  buildingRemoveProcedure,
  buildingRenameProcedure,
  buildingUpdateAreaProcedure,
} from "#/orpc/building/procedure";
import { collectorStatusProcedure } from "#/orpc/collector/procedure";
import {
  configDevicesProcedure,
  configDiffProcedure,
  configFetchAllProcedure,
  configFetchNowProcedure,
  configFetchSomeProcedure,
  configOverviewProcedure,
  configTextProcedure,
  configTrustHostKeyProcedure,
} from "#/orpc/config/procedure";
import {
  deviceAddRangeProcedure,
  deviceAllProcedure,
  deviceAddOtherProcedure,
  deviceAddSwitchProcedure,
  deviceConfirmKindProcedure,
  deviceSetStageProcedure,
  deviceDetailProcedure,
  deviceEditOptionsProcedure,
  deviceListProcedure,
  deviceMoveProcedure,
  deviceRemoveProcedure,
  deviceUpdateProcedure,
} from "#/orpc/device/procedure";
import { eventExportProcedure, eventListProcedure } from "#/orpc/event/procedure";
import { implementer } from "#/orpc/implementer.server";
import {
  jackClockProcedure,
  jackNameProcedure,
  jackPlacesProcedure,
  jackScopeProcedure,
  jackWatchProcedure,
} from "#/orpc/jack/procedure";
import { hubListProcedure, hubNoteProcedure, hubReadProcedure } from "#/orpc/hub/procedure";
import { portsErrorsProcedure, portsUnusedProcedure } from "#/orpc/ports/procedure";
import { loopListProcedure } from "#/orpc/loop/procedure";
import { hostFindProcedure, hostReadProcedure } from "#/orpc/host/procedure";
import { conflictListProcedure, conflictNoteProcedure } from "#/orpc/conflict/procedure";
import {
  mapAddLinkProcedure,
  mapCampusProcedure,
  mapRemoveLinkProcedure,
  mapSavePositionsProcedure,
  mapSnapshotProcedure,
} from "#/orpc/map/procedure";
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
import { terminalInputProcedure, terminalOpenProcedure, terminalResizeProcedure } from "#/orpc/terminal/procedure";
import {
  topologyAcceptProcedure,
  topologyDriftProcedure,
  topologyIgnoreProcedure,
  topologyRestoreProcedure,
  topologyTreeProcedure,
} from "#/orpc/topology/procedure";
import { trafficLinkProcedure, trafficPortProcedure } from "#/orpc/traffic/procedure";
import { tvViewProcedure } from "#/orpc/tv/procedure";
import {
  setupActivateProcedure,
  setupCheckManyProcedure,
  setupDeviceProcedure,
  setupSettingsProcedure,
  setupPrepareProcedure,
  setupRunProcedure,
  setupSaveProcedure,
} from "#/orpc/setup/procedure";

/*===== API Router =====*/
// Assembled with the undecorated implementer (see `implementer.server.ts`).
export const router = implementer.router({
  collector: {
    status: collectorStatusProcedure,
  },
  availability: { range: availabilityRangeProcedure },
  building: {
    create: buildingCreateProcedure,
    rename: buildingRenameProcedure,
    remove: buildingRemoveProcedure,
    createArea: buildingCreateAreaProcedure,
    updateArea: buildingUpdateAreaProcedure,
    removeArea: buildingRemoveAreaProcedure,
  },
  config: {
    devices: configDevicesProcedure,
    overview: configOverviewProcedure,
    diff: configDiffProcedure,
    text: configTextProcedure,
    fetchNow: configFetchNowProcedure,
    trustHostKey: configTrustHostKeyProcedure,
    fetchAll: configFetchAllProcedure,
    fetchSome: configFetchSomeProcedure,
  },
  setup: {
    settings: setupSettingsProcedure,
    device: setupDeviceProcedure,
    prepare: setupPrepareProcedure,
    run: setupRunProcedure,
    save: setupSaveProcedure,
    activate: setupActivateProcedure,
    checkMany: setupCheckManyProcedure,
  },
  device: {
    detail: deviceDetailProcedure,
    all: deviceAllProcedure,
    list: deviceListProcedure,
    addSwitch: deviceAddSwitchProcedure,
    confirmKind: deviceConfirmKindProcedure,
    setStage: deviceSetStageProcedure,
    addOther: deviceAddOtherProcedure,
    addRange: deviceAddRangeProcedure,
    remove: deviceRemoveProcedure,
    move: deviceMoveProcedure,
    editOptions: deviceEditOptionsProcedure,
    update: deviceUpdateProcedure,
  },
  event: {
    list: eventListProcedure,
    export: eventExportProcedure,
  },
  jack: {
    places: jackPlacesProcedure,
    clock: jackClockProcedure,
    scope: jackScopeProcedure,
    watch: jackWatchProcedure,
    name: jackNameProcedure,
  },
  hub: {
    list: hubListProcedure,
    read: hubReadProcedure,
    note: hubNoteProcedure,
  },
  ports: {
    unused: portsUnusedProcedure,
    errors: portsErrorsProcedure,
  },
  loop: {
    list: loopListProcedure,
  },
  host: {
    find: hostFindProcedure,
    read: hostReadProcedure,
  },
  conflict: {
    list: conflictListProcedure,
    note: conflictNoteProcedure,
  },
  map: {
    campus: mapCampusProcedure,
    snapshot: mapSnapshotProcedure,
    savePositions: mapSavePositionsProcedure,
    addLink: mapAddLinkProcedure,
    removeLink: mapRemoveLinkProcedure,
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
  terminal: {
    open: terminalOpenProcedure,
    input: terminalInputProcedure,
    resize: terminalResizeProcedure,
  },
  topology: {
    tree: topologyTreeProcedure,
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
