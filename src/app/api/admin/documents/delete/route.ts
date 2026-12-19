import { z } from "zod";
import { messages } from "@/config/messages";
import { requireApiAdmin } from "@/lib/auth/session";
import { notJson } from "@/lib/ingest/api";
import { logger } from "@/lib/observability/logger";
import { withRoute } from "@/lib/observability/with-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({ fileName: z.string().min(1).max(200) });

/**
 * POST {fileName} (admins only): deletes every chunk of one document.
 * The file name travels in the body, never in the URL, so it can't end up in
 * access logs. The database checks for an admin again (delete_document), with
 * the admin's own session.
 */
export const POST = withRoute("/api/admin/documents/delete", async (request: Request) => {
  const actor = await requireApiAdmin();
  const wrongType = notJson(request);
  if (wrongType) return wrongType;

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "invalid_request", message: messages.documents.failed }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("delete_document", { p_file_name: parsed.data.fileName });
  if (error) {
    if (error.code === "42501") {
      return Response.json({ error: "forbidden", message: messages.errors.forbiddenApi }, { status: 403 });
    }
    throw new Error(`delete_document_failed:${error.code ?? "unknown"}`);
  }
  const chunkCount = data as number;
  if (chunkCount === 0) {
    return Response.json({ error: "not_found", message: messages.documents.notFound }, { status: 404 });
  }
  logger.info("documents.deleted", { userId: actor.id, chunkCount });
  return Response.json({ deleted: chunkCount });
});
