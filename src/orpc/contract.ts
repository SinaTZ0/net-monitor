import { sessionContract } from "#/orpc/session/contract";
import { siteContract } from "#/orpc/site/contract";

/*===== API Contract =====*/
// Source of truth for the API. The browser client is typed from this, never from the router.
export const contract = {
  session: sessionContract,
  site: siteContract,
};
