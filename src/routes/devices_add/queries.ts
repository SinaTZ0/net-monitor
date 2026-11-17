import { orpc } from "#/orpc/client";

/*===== Add Queries =====*/

/** The unfinished switch, with what the server's environment gives its set-up. */
export const addingSwitchQuery = (deviceId: number) => orpc.setup.device.queryOptions({ input: { deviceId } });

/** The monitor's account and address: whether a switch can be added and set up at all. */
export const setupSettingsQuery = () => orpc.setup.settings.queryOptions();
