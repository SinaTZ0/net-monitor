import { orpc } from "#/orpc/client";

/*===== Add Queries =====*/

/** The unfinished switch, with what the server's environment gives its set-up. */
export const addingSwitchQuery = (deviceId: number) => orpc.setup.device.queryOptions({ input: { deviceId } });

/** The monitor's account and address: whether a switch can be added and set up at all. */
export const setupSettingsQuery = () => orpc.setup.settings.queryOptions();

/** Every device: a range's switches, and where each one's add flow is. */
export const allSwitchesQuery = () => orpc.device.all.queryOptions();
