import { randomUUID } from "node:crypto";
import { requireApiAdmin } from "@/lib/auth/session";
import { FILE_ERROR_STATUS, madeUpRequired, notJson, uploadError } from "@/lib/ingest/api";
import { checkSize, fileKindFromName } from "@/lib/ingest/check";
import { IngestError } from "@/lib/ingest/errors";
import { UPLOADS_BUCKET } from "@/lib/ingest/jobs";
import { signRequestSchema } from "@/lib/ingest/requests";
import { logger } from "@/lib/observability/logger";
import { withRoute } from "@/lib/observability/with-route";
import { checkRateLimit, rateLimitedResponse } from "@/lib/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * POST {fileName, size, madeUp?} (admins only): checks the type and declared
 * size, then returns a one-time URL the browser uploads the file to. The
 * bucket enforces the size and type again; /api/ingest checks the content.
 */
export const POST = withRoute("/api/upload/sign", async (request: Request) => {
  const actor = await requireApiAdmin();
  const wrongType = notJson(request);
  if (wrongType) return wrongType;

  const parsed = signRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return uploadError("file_name", 400);
  const { fileName, size, madeUp } = parsed.data;

  if (madeUpRequired(madeUp)) return uploadError("not_made_up", 400);
  const kind = fileKindFromName(fileName);
  if (!kind) return uploadError("wrong_type", 415);
  try {
    checkSize(size);
  } catch (error) {
    const code = (error as IngestError).code;
    return uploadError(code, FILE_ERROR_STATUS[code]);
  }

  // Counted with the admin's own session, before any storage work.
  const limit = await checkRateLimit(await createSupabaseServerClient(), "upload");
  if (!limit.allowed) {
    logger.info("upload.rate_limited", { userId: actor.id });
    return rateLimitedResponse("upload", limit.retryAfterSeconds);
  }

  const path = `${randomUUID()}.${kind}`;
  const { data, error } = await createSupabaseAdminClient().storage.from(UPLOADS_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    logger.warn("upload.sign_failed", { userId: actor.id, errorCode: "storage_failed" });
    return uploadError("storage_failed", 502);
  }
  logger.info("upload.signed", { userId: actor.id });
  return Response.json({ path, signedUrl: data.signedUrl }, { status: 200 });
});
