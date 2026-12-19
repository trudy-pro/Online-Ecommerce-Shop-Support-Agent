import "server-only";
import { ApiError, type GoogleGenAI } from "@google/genai";
import { CHAT } from "@/config/assistant";
import { getAiClient } from "@/lib/ai/client";
import { backoffMs } from "@/lib/ai/embeddings";
import { getServerEnv } from "@/lib/env";
import type { buildPrompt } from "./prompt";

/** Error codes only, never the prompt or the reply. */
export class AnswerError extends Error {
  constructor(readonly code: "answer_failed" | "answer_rejected", readonly httpStatus?: number) {
    super(code);
    this.name = "AnswerError";
  }
}

export type GenerateOptions = { client?: GoogleGenAI; model?: string; sleep?: (ms: number) => Promise<void> };

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const retryable = (e: unknown) => (e instanceof ApiError ? e.status === 429 || e.status >= 500 : e instanceof TypeError);

/**
 * One answer from the answer model (GEMINI_ANSWER_MODEL), through the same
 * guarded client as embeddings (Vertex AI `eu`, or the local-only modes).
 * No tools. A blocked or empty reply comes back as "" and is treated as "not
 * found" by the caller.
 */
export async function generateAnswer(prompt: ReturnType<typeof buildPrompt>, options: GenerateOptions = {}): Promise<string> {
  const client = options.client ?? getAiClient();
  const model = options.model ?? getServerEnv().GEMINI_ANSWER_MODEL;
  const sleep = options.sleep ?? realSleep;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await client.models.generateContent({
        model,
        contents: prompt.contents,
        config: {
          systemInstruction: prompt.systemInstruction,
          temperature: CHAT.temperature,
          maxOutputTokens: CHAT.maxOutputTokens,
        },
      });
      return res.text ?? "";
    } catch (error) {
      const status = error instanceof ApiError ? error.status : undefined;
      if (!retryable(error)) throw new AnswerError("answer_rejected", status);
      if (attempt >= CHAT.answerAttempts) throw new AnswerError("answer_failed", status);
      await sleep(backoffMs(attempt));
    }
  }
}
