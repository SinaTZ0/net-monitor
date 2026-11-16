import type { ConfigTrigger } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";

/*===== Labels =====*/
/** Why a version was fetched, as the version list says it. */
export const CONFIG_TRIGGER_LABEL: Record<ConfigTrigger, () => string> = {
  syslog: m.configs_trigger_syslog,
  scheduled: m.configs_trigger_scheduled,
  manual: m.configs_trigger_manual,
  setup: m.configs_trigger_setup,
};
