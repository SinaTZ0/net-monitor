import { base } from "#/orpc/implementer.server";
import { requireRoleMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";
import {
  acceptTopologyChange,
  ignoreTopologyFinding,
  readTopologyDrift,
  restoreTopologyFinding,
} from "#/orpc/topology/service";

/*===== Topology Check =====*/
// Admins only: accepting a difference changes the map for everyone.
const noData = { data: { errors: [], fields: {} } };

export const topologyDriftProcedure = base.topology.drift
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(({ context }) => readTopologyDrift({ db: context.db }));

export const topologyAcceptProcedure = base.topology.accept
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await acceptTopologyChange({ db: context.db, key: input.key });
    if (result.kind === "not-found") throw errors.NOT_FOUND(noData);
    if (result.kind === "conflict") throw errors.CONFLICT(noData);
  });

export const topologyIgnoreProcedure = base.topology.ignore
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(async ({ context, input, errors }) => {
    const result = await ignoreTopologyFinding({
      db: context.db,
      key: input.key,
      summary: input.summary,
      userId: context.user.id,
    });
    if (result.kind === "not-found") throw errors.NOT_FOUND(noData);
  });

export const topologyRestoreProcedure = base.topology.restore
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(({ context, input }) => restoreTopologyFinding({ db: context.db, key: input.key }));
