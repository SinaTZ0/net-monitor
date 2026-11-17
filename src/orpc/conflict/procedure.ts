import { listConflicts, noteConflict } from "#/orpc/conflict/service";
import { base } from "#/orpc/implementer.server";
import { requireRoleMiddleware, requireUserMiddleware } from "#/orpc/middleware/auth/auth.middleware";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";

/*===== IP Conflicts =====*/
// Every signed-in user may look (a read now of the ARP tables goes through `host.read`, open to all as well). Marking a
// conflict as known is shared with everyone and silences its alerts, so it is for admins.

export const conflictListProcedure = base.conflict.list
  .use(requireUserMiddleware)
  .use(provideDbMiddleware)
  .handler(({ context, input }) => listConflicts({ db: context.db, days: input.days }));

export const conflictNoteProcedure = base.conflict.note
  .use(requireRoleMiddleware("admin"))
  .use(provideDbMiddleware)
  .handler(({ context, input }) => noteConflict({ db: context.db, ...input, userId: context.user.id }));
