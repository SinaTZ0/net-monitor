import { eq } from "drizzle-orm";

import type { Database } from "#/db/client.server";
import { configFetch, device } from "#/db/schema";

/*===== Devices =====*/
/** The device to sign in to, with the SSH host key the config archive pinned for it (null before its first fetch). */
export async function findTerminalDevice({ db, deviceId }: { db: Database; deviceId: number }) {
  const [row] = await db
    .select({
      id: device.id,
      name: device.name,
      kind: device.kind,
      mgmtIp: device.mgmtIp,
      hostKey: configFetch.hostKey,
    })
    .from(device)
    .leftJoin(configFetch, eq(configFetch.deviceId, device.id))
    .where(eq(device.id, deviceId));
  return row;
}
