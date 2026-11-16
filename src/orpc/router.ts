import { collectorStatusProcedure } from "#/orpc/collector/procedure";
import { implementer } from "#/orpc/implementer.server";
import { mapCampusProcedure, mapSavePositionsProcedure, mapSnapshotProcedure } from "#/orpc/map/procedure";
import { viewerProcedure } from "#/orpc/session/procedure";
import { siteOriginProcedure } from "#/orpc/site/procedure";
import { tvViewProcedure } from "#/orpc/tv/procedure";

/*===== API Router =====*/
// Assembled with the undecorated implementer (see `implementer.server.ts`).
export const router = implementer.router({
  collector: {
    status: collectorStatusProcedure,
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
  tv: {
    view: tvViewProcedure,
  },
});
