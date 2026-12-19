import { z } from "zod";
import { messages } from "@/config/messages";
import { requireApiUser } from "@/lib/auth/session";
import { RATINGS, rateAnswer } from "@/lib/chat/store";
import { notJson } from "@/lib/ingest/api";
import { logger } from "@/lib/observability/logger";
import { withRoute } from "@/lib/observability/with-route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({ chatHistoryId: z.uuid(), rating: z.enum(RATINGS) });

/**
 * POST {chatHistoryId, rating} (any signed-in user): rates one of their own
 * answers as used, edited or wrong, or changes the rating. Someone else's
 * answer and an unknown one both get 404.
 */
export const POST = withRoute("/api/feedback", async (request: Request) => {
  const user = await requireApiUser();
  const wrongType = notJson(request);
  if (wrongType) return wrongType;

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "invalid_request", message: messages.feedback.failed }, { status: 400 });
  }
  const { chatHistoryId, rating } = parsed.data;

  const saved = await rateAnswer(await createSupabaseServerClient(), chatHistoryId, rating);
  if (!saved) return Response.json({ error: "not_found", message: messages.feedback.failed }, { status: 404 });

  logger.info("feedback.rated", { userId: user.id, outcome: rating });
  return Response.json({ rating });
});
