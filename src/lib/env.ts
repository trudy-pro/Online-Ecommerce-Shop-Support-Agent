import { z } from "zod";

/**
 * Server environment, validated once at startup (see src/instrumentation.ts).
 *
 * APP_ENV is our deployment environment (local | test | prod). It is separate
 * from NODE_ENV, which Next.js and the test runners manage.
 */

export const APP_ENVS = ["local", "test", "prod"] as const;
export type AppEnv = (typeof APP_ENVS)[number];

/**
 * Vertex AI location for every Gemini call: the EU multi-region endpoint
 * (aiplatform.eu.rep.googleapis.com), which keeps ML processing in EU member
 * states. "global" or a missing location (which the SDK turns into "global")
 * has no residency guarantee, so nothing else is accepted.
 */
export const VERTEX_LOCATION = "eu";

// Treat "" like "not set", so an empty line in .env behaves as missing.
const blankToUndefined = (v: unknown) =>
  typeof v === "string" && v.trim() === "" ? undefined : v;
const optionalString = z.preprocess(blankToUndefined, z.string().optional());
const requiredString = z.preprocess(
  (v) => (typeof v === "string" ? v.trim() : v),
  z.string().min(1, "is required"),
);

const schema = z
  .object({
    APP_ENV: z.enum(APP_ENVS).default("local"),

    // Supabase
    NEXT_PUBLIC_SUPABASE_URL: z.url(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: requiredString,
    SUPABASE_SECRET_KEY: requiredString,

    // Gemini through Vertex AI. Credentials come from the runtime service
    // account on Cloud Run, or `gcloud auth application-default login` locally.
    GOOGLE_CLOUD_PROJECT: optionalString,
    GOOGLE_CLOUD_LOCATION: optionalString,
    GEMINI_ANSWER_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),

    // Local only: Gemini Developer API key, for made-up documents only.
    // Same models and settings, but no EU residency, so test and prod refuse it.
    GEMINI_API_KEY: optionalString,

    // Error alerts. Optional locally, required in test and prod.
    SENTRY_DSN: optionalString.pipe(z.url().optional()),
  })
  .superRefine((env, ctx) => {
    const problem = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });

    if (env.APP_ENV !== "local" && !env.SENTRY_DSN) {
      problem("SENTRY_DSN", `is required when APP_ENV=${env.APP_ENV}`);
    }

    if (env.GEMINI_API_KEY) {
      if (env.APP_ENV !== "local") {
        problem("GEMINI_API_KEY", `is not allowed when APP_ENV=${env.APP_ENV}; use Vertex AI`);
      }
      // Key mode never touches Vertex, so project and location are not needed.
      return;
    }

    if (!env.GOOGLE_CLOUD_PROJECT) problem("GOOGLE_CLOUD_PROJECT", "is required");
    if (env.GOOGLE_CLOUD_LOCATION !== VERTEX_LOCATION) {
      problem(
        "GOOGLE_CLOUD_LOCATION",
        `must be "${VERTEX_LOCATION}" (EU multi-region); "global" and single regions are not allowed`,
      );
    }
  });

type ParsedEnv = z.infer<typeof schema>;

/** How the app reaches Gemini. "gemini-api-key" exists only when APP_ENV=local. */
export type AiMode = "vertex" | "gemini-api-key";

export type ServerEnv = ParsedEnv & { AI_MODE: AiMode };

export class EnvError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid environment:\n  - ${problems.join("\n  - ")}`);
    this.name = "EnvError";
  }
}

/** Pure parser, so tests can pass any input. Reports names only, never values. */
export function parseEnv(raw: Record<string, string | undefined>): ServerEnv {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    );
  }
  const env = result.data;
  return { ...env, AI_MODE: env.GEMINI_API_KEY ? "gemini-api-key" : "vertex" };
}

let cached: ServerEnv | undefined;

/** Validated server env. Throws on the first call if anything is wrong. */
export function getServerEnv(): ServerEnv {
  cached ??= parseEnv(process.env);
  return cached;
}
