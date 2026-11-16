import { collectorContract } from "#/orpc/collector/contract";
import { mapContract } from "#/orpc/map/contract";
import { sessionContract } from "#/orpc/session/contract";
import { siteContract } from "#/orpc/site/contract";
import { trafficContract } from "#/orpc/traffic/contract";
import { tvContract } from "#/orpc/tv/contract";

/*===== API Contract =====*/
// Source of truth for the API. The browser client is typed from this, never from the router.
export const contract = {
  collector: collectorContract,
  map: mapContract,
  session: sessionContract,
  site: siteContract,
  traffic: trafficContract,
  tv: tvContract,
};
