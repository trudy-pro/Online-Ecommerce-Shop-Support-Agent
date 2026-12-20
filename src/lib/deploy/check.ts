import { DEMO_SETTINGS, MAX_UPLOAD_BYTES } from "@/config/assistant";
import type { ServerEnv } from "@/lib/env";

/** What deployment_report() returns (supabase/migrations/…_deployment_report.sql). */
export type DeploymentReport = {
  rls_disabled: string[];
  cron_jobs: { name: string; schedule: string; active: boolean }[];
  rate_limits: { bucket: string; max: number; window_seconds: number }[];
  chat_retention_days: number | null;
  uploads_bucket: { public: boolean; file_size_limit: number | null; allowed_mime_types: string[] | null } | null;
  /** Rights the app needs but the database lacks, e.g. "service_role INSERT on public.ingest_jobs" (…_role_grants.sql). */
  missing_grants?: string[];
  /** Public tables, views, sequences and functions anonymous visitors could use. Must be empty. */
  anon_grants?: string[];
};

/** The public part of Supabase Auth's settings (GET /auth/v1/settings). */
export type AuthSettings = { disable_signup?: boolean };

export const REQUIRED_CRON_JOBS = ["purge-chat-history", "purge-rate-limit-events"] as const;

/**
 * Rate-limit rows as plain text for comparing, by value: bucket, max, window.
 * Postgres jsonb reorders object keys (shorter first: "max" before "bucket"),
 * so comparing JSON text would fail even when every value matches.
 */
function limitKey(rows: readonly { bucket: string; max: number; window_seconds: number }[]): string[] {
  return rows.map((r) => `${r.bucket} ${Number(r.max)}/${Number(r.window_seconds)}s`).sort();
}

/** True when the report's limits are exactly the demo's, whatever the key or row order. */
export function hasDemoLimits(rows: DeploymentReport["rate_limits"]): boolean {
  return JSON.stringify(limitKey(rows)) === JSON.stringify(limitKey(expectedDemoLimits()));
}

/** The demo's rate limits as rows, sorted like deployment_report(). */
export function expectedDemoLimits() {
  return Object.entries(DEMO_SETTINGS.rateLimits)
    .flatMap(([bucket, rules]) => rules.map((r) => ({ bucket, max: r.max, window_seconds: r.windowSeconds })))
    .sort((a, b) => a.bucket.localeCompare(b.bucket) || a.window_seconds - b.window_seconds);
}

/**
 * Everything that must hold before the demo is used. Returns problems as
 * plain sentences (no secrets, no values from env).
 */
export function checkDemoDeployment(env: Pick<ServerEnv, "APP_ENV" | "AI_MODE" | "APP_URL">, auth: AuthSettings, report: DeploymentReport): string[] {
  const problems: string[] = [];
  if (env.APP_ENV !== "demo") problems.push("APP_ENV must be demo.");
  if (env.AI_MODE === "fake") problems.push("Fake AI must be off.");
  if (!env.APP_URL?.startsWith("https://")) problems.push("APP_URL must be the https:// address of the demo.");

  if (auth.disable_signup !== true) problems.push("Supabase Auth: public sign-up is on. Turn off 'Allow new users to sign up'.");

  if (report.rls_disabled.length) problems.push(`Row level security is off on: ${report.rls_disabled.join(", ")}.`);
  for (const job of REQUIRED_CRON_JOBS) {
    const found = report.cron_jobs.find((j) => j.name === job);
    if (!found) problems.push(`Scheduled database job missing: ${job} (run the migrations).`);
    else if (!found.active) problems.push(`Scheduled database job is paused: ${job}.`);
  }
  if (!hasDemoLimits(report.rate_limits)) problems.push("Rate limits aren't the demo's: run supabase/demo/demo-settings.sql.");
  if (report.chat_retention_days !== DEMO_SETTINGS.chatRetentionDays) {
    problems.push(`Chat retention must be ${DEMO_SETTINGS.chatRetentionDays} days: run supabase/demo/demo-settings.sql.`);
  }
  if (!report.missing_grants || !report.anon_grants) {
    problems.push("Database rights can't be checked: the role-grants migration is missing (run supabase db push).");
  } else {
    if (report.missing_grants.length) {
      problems.push(`Database rights missing (run supabase db push): ${report.missing_grants.join(", ")}.`);
    }
    if (report.anon_grants.length) {
      problems.push(`Anonymous visitors can use: ${report.anon_grants.join(", ")}. Revoke these.`);
    }
  }
  const bucket = report.uploads_bucket;
  if (!bucket) problems.push("Storage bucket 'uploads' is missing (run the migrations).");
  else {
    if (bucket.public) problems.push("Storage bucket 'uploads' must be private.");
    if (bucket.file_size_limit !== MAX_UPLOAD_BYTES) problems.push("Storage bucket 'uploads' must have the 10 MB file size limit.");
  }
  return problems;
}
