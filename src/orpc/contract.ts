import { collectorContract } from "#/orpc/collector/contract";
import { sessionContract } from "#/orpc/session/contract";
import { siteContract } from "#/orpc/site/contract";

/*===== API Contract =====*/
// Source of truth for the API. The browser client is typed from this, never from the router.
export const contract = {
  collector: collectorContract,
  session: sessionContract,
  site: siteContract,
};
