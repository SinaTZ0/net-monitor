import { env } from "#/env.server";
import type { RateLimitPolicy } from "#/lib/rate-limit.server";
import { base } from "#/orpc/implementer.server";
import { provideDbMiddleware } from "#/orpc/middleware/db/db.middleware";
import { rateLimitMiddleware } from "#/orpc/middleware/rate-limit/rate-limit.middleware";
import { isTvToken, readTvView } from "#/orpc/tv/service";

/*===== View =====*/
// A screen polls every 10 s (6 a minute); a few screens behind one address stay well under this, while someone
// guessing keys gets 30 tries a minute at a 32-character key.
const TV_RATE_LIMIT: RateLimitPolicy = { name: "tv", limit: 30, windowMs: 60_000 };

export const tvViewProcedure = base.tv.view
  .use(rateLimitMiddleware(TV_RATE_LIMIT))
  .use(provideDbMiddleware)
  .handler(({ context, input, errors }) => {
    if (!isTvToken({ token: input.token, expected: env.TV_TOKEN })) {
      throw errors.UNAUTHORIZED({ data: { errors: [], fields: {} } });
    }
    return readTvView({ db: context.db });
  });
