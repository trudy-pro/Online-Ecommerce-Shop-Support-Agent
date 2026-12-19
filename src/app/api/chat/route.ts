import { z } from "zod";
import { CHAT } from "@/config/assistant";
import { messages } from "@/config/messages";
import { EmbeddingError, embedQuery } from "@/lib/ai/embeddings";
import { requireApiUser } from "@/lib/auth/session";
import { AnswerError, generateAnswer } from "@/lib/chat/generate";
import { answerQuestion } from "@/lib/chat/pipeline";
import { loadHistory, saveTurn, searchDocuments } from "@/lib/chat/store";
import { notJson } from "@/lib/ingest/api";
import { logger } from "@/lib/observability/logger";
import { withRoute } from "@/lib/observability/with-route";
import { checkRateLimit, rateLimitedResponse } from "@/lib/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({
  conversationId: z.uuid(),
  question: z.string().trim().min(1),
});

/**
 * POST {conversationId, question} (any signed-in staff member): answers from
 * the shop documents and returns {id, answer, sources}. Question and answer
 * text are never logged: only ids, the outcome, counts and the duration.
 */
export const POST = withRoute("/api/chat", async (request: Request) => {
  const user = await requireApiUser();
  const wrongType = notJson(request);
  if (wrongType) return wrongType;

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "invalid_request", message: messages.chat.failed }, { status: 400 });
  }
  const { conversationId, question } = parsed.data;
  if (question.length > CHAT.maxQuestionChars) {
    return Response.json({ error: "question_too_long", message: messages.chat.tooLong(CHAT.maxQuestionChars) }, { status: 400 });
  }

  const db = await createSupabaseServerClient();
  // Before any work: no search, no AI call, nothing saved when over the limit.
  const limit = await checkRateLimit(db, "chat");
  if (!limit.allowed) {
    logger.info("chat.rate_limited", { userId: user.id, conversationId });
    return rateLimitedResponse("chat", limit.retryAfterSeconds);
  }
  const started = Date.now();
  try {
    const result = await answerQuestion(
      { conversationId, question },
      {
        embedQuery: (q) => embedQuery(q),
        search: (embedding) => searchDocuments(db, embedding),
        loadHistory: (id) => loadHistory(db, user.id, id),
        generate: (prompt) => generateAnswer(prompt),
        save: (row) => saveTurn(db, row),
      },
    );
    logger.info("chat.answered", {
      userId: user.id,
      conversationId,
      outcome: result.outcome,
      chunkCount: result.sources.length,
      durationMs: Date.now() - started,
    });
    return Response.json({ id: result.id, answer: result.answer, sources: result.sources });
  } catch (error) {
    if (error instanceof EmbeddingError || error instanceof AnswerError) {
      logger.warn("chat.unavailable", {
        userId: user.id,
        conversationId,
        errorCode: error.code,
        ...(error.httpStatus ? { httpStatus: error.httpStatus } : {}),
      });
      return Response.json({ error: "unavailable", message: messages.chat.unavailable }, { status: 503 });
    }
    throw error;
  }
});
