/**
 * Checks a deployed demo before anyone uses it (docs/deploy-demo.md):
 *
 *   npm run deploy:check        reads .env.demo (git-ignored), the demo's settings
 *
 * - environment: APP_ENV=demo, no fake AI, https APP_URL, CRON_SECRET (via env.ts)
 * - Supabase Auth: public sign-up off
 * - database: RLS on every table, purge jobs scheduled, demo rate limits and
 *   retention, private 10 MB uploads bucket (deployment_report())
 * Prints problems only, never keys. Exits 1 if anything is wrong.
 */
import { createClient } from "@supabase/supabase-js";

async function main() {
  const { parseEnv, EnvError } = await import("../src/lib/env");
  const { checkDemoDeployment } = await import("../src/lib/deploy/check");
  let env;
  try {
    env = parseEnv(process.env);
  } catch (error) {
    if (error instanceof EnvError) {
      console.error(`Environment problems:\n  - ${error.problems.join("\n  - ")}`);
      process.exit(1);
    }
    throw error;
  }
  console.log(`Checking ${new URL(env.APP_URL ?? "http://unset").host} with Supabase ${new URL(env.NEXT_PUBLIC_SUPABASE_URL).host}`);

  const authRes = await fetch(new URL("/auth/v1/settings", env.NEXT_PUBLIC_SUPABASE_URL), {
    headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
  });
  if (!authRes.ok) throw new Error(`auth_settings_${authRes.status}`);
  const auth = (await authRes.json()) as { disable_signup?: boolean };

  const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc("deployment_report");
  if (error) throw new Error(`deployment_report_${error.code ?? "failed"}`);

  const problems = checkDemoDeployment(env, auth, data);
  if (problems.length) {
    console.error(`Not ready:\n  - ${problems.join("\n  - ")}`);
    process.exit(1);
  }
  console.log("All checks passed.");
}

main().catch((error: Error) => {
  console.error(`Check failed: ${error.message}`);
  process.exit(1);
});
