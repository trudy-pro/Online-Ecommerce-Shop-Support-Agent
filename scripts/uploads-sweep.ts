/**
 * Deletes raw uploads that are no longer needed and marks abandoned upload
 * jobs as failed (see src/lib/ingest/sweeper.ts for the rules).
 *
 *   npm run uploads:sweep
 *
 * Uses SUPABASE_SECRET_KEY and NEXT_PUBLIC_SUPABASE_URL from .env.local.
 * Prints counts only.
 */
import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { sweepUploads } from "../src/lib/ingest/sweeper";

loadEnvConfig(process.cwd());

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local.");
  process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
sweepUploads(db)
  .then((r) => console.log(`Kept ${r.kept} file(s), deleted ${r.deleted}, marked ${r.staleJobs} stale job(s) as failed.`))
  .catch((error: Error) => {
    console.error(`Sweep failed: ${error.message}`);
    process.exit(1);
  });
