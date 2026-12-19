import { getServerEnv } from "@/lib/env";
import { isCronRequest } from "@/lib/deploy/cron-auth";
import { sweepUploads } from "@/lib/ingest/sweeper";
import { logger } from "@/lib/observability/logger";
import { withRoute } from "@/lib/observability/with-route";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * GET, called once a day by Vercel Cron (vercel.json) in the demo: deletes
 * raw uploads no longer needed and marks abandoned upload jobs failed (the
 * same rules as `npm run uploads:sweep`). Only requests carrying CRON_SECRET
 * are accepted; anyone else gets 401 and no work is done. Logs counts only.
 * Its daily database use also keeps a Supabase Free project from pausing.
 */
export const GET = withRoute("/api/internal/cleanup-uploads", async (request: Request) => {
  if (!isCronRequest(request.headers.get("authorization"), getServerEnv().CRON_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await sweepUploads(createSupabaseAdminClient());
  logger.info("uploads.swept", { kept: result.kept, deleted: result.deleted, staleJobs: result.staleJobs });
  return Response.json(result);
});
