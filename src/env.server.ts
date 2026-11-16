import dotenv from "dotenv";
import { z } from "zod";

/*===== Load .env =====*/
// `quiet` suppresses dotenv's startup log. Existing process env vars win over .env values,
// so deploy-time config (Docker, CI) is never overridden by a stray local file.
dotenv.config({ quiet: true });

/*===== Process =====*/
// The collector (`src/collector.server.ts`) shares this loader but never signs anyone in, so it runs without the auth
// secrets: Compose gives each container only its own. Set by the collector's script and Compose service.
const isCollector = process.env.APP_PROCESS === "collector";

/*===== Schema =====*/
// Single source of truth for server env vars. Add new variables here, to `.env.example`, and to the `app` service in
// `compose.prod.yaml`. A value that differs per deployment also goes in `.env.production.example` and in the settings
// registry of the deploy tool (`tools/deploy/internal/settings/settings.go`), which must ask for it when it can't be
// generated (docs/deployment.md → Adding a Variable).
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  // A request or query at least this slow is logged as a warning with its timing breakdown (`src/lib/trace.server.ts`).
  // A slow request is also reported to `SENTRY_DSN`.
  LOG_SLOW_REQUEST_MS: z.coerce.number().int().positive().default(1000),
  LOG_SLOW_QUERY_MS: z.coerce.number().int().positive().default(200),
  // Logs a failed query's parameters instead of `(hidden)`. They can hold personal data, so keep it off in production
  // unless you are chasing a specific bug. `stringbool` reads "false" and "0" as false, unlike `z.coerce.boolean()`.
  LOG_QUERY_PARAMS: z.stringbool().default(false),
  // Where errors and slow requests are reported (the error viewer, docs/backend/logging.md). Unset or empty turns
  // reporting off. The client bundle reads the same variable at build time (`vite.config.ts`).
  SENTRY_DSN: z.preprocess((value) => (value === "" ? undefined : value), z.url().optional()),
  // Accept both URI schemes node-postgres understands; reject anything else early.
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Signs session cookies and tokens. Rotating it signs every user out.
  BETTER_AUTH_SECRET: isCollector ? z.string().default("") : z.string().min(32),
  // Public origin of the app. Better-Auth uses it for callbacks and trusted-origin checks.
  BETTER_AUTH_URL: isCollector ? z.string().default("") : z.url(),
  // Development without the switches (PLAN.md 6): the collector asks the simulated network (`src/sim/`) instead of
  // pinging. Refused in production, where it would show a made-up network as the real one.
  SIM_NETWORK: z.stringbool().default(false),
  // The collector's SNMPv3 user on every switch (PLAN.md 3.4, 4.1: `snmp-server user nmon MON v3 auth sha <auth> priv
  // aes 128 <priv>`). An empty key turns SNMP polling off: the map then shows reachability only. The simulated network
  // (`SIM_NETWORK`) answers to the same user. SNMPv3 needs keys of at least 8 characters.
  SNMP_USER: z.string().default("nmon"),
  SNMP_AUTH_KEY: z
    .string()
    .regex(/^(.{8,})?$/, "empty, or at least 8 characters")
    .default(""),
  SNMP_PRIV_KEY: z
    .string()
    .regex(/^(.{8,})?$/, "empty, or at least 8 characters")
    .default(""),
  // The read-only key in the wall screen's link (`/tv?token=…`, PLAN.md 3.7). Empty turns `/tv` off; changing it
  // revokes every link handed out. Letters, digits and `-._~`, so it fits in a URL as it is.
  TV_TOKEN: z
    .string()
    .regex(/^([A-Za-z0-9._~-]{32,})?$/, "empty, or at least 32 letters, digits or -._~")
    .default(""),
});

/*===== Validation =====*/
const parsed = envSchema.safeParse(process.env);

// Fail fast at startup instead of crashing later on first use of a missing variable.
if (!parsed.success) {
  throw new Error(`Invalid environment variables:\n${z.prettifyError(parsed.error)}`);
}
if (parsed.data.NODE_ENV === "production" && parsed.data.SIM_NETWORK) {
  throw new Error("SIM_NETWORK is for development only: unset it in production.");
}

/**
 * Validated, typed server environment.
 *
 * Server-only: the `.server` suffix makes Start's import protection fail the build if this module is imported into
 * client code, keeping secrets out of the browser bundle.
 */
export const env = parsed.data;

export type Env = z.infer<typeof envSchema>;
