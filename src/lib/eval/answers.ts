import "server-only";
import { readFile } from "node:fs/promises";
import { ApiError, Type, type GoogleGenAI } from "@google/genai";
import { MATCH_THRESHOLD, TOP_K } from "@/config/assistant";
import { getAiClient } from "@/lib/ai/client";
import { backoffMs, embedDocument, embedQuery } from "@/lib/ai/embeddings";
import { generateAnswer } from "@/lib/chat/generate";
import { removeCardNumbers } from "@/lib/chat/payment";
import { answerQuestion } from "@/lib/chat/pipeline";
import type { MatchedChunk } from "@/lib/chat/prompt";
import { getServerEnv } from "@/lib/env";
import { EvalSetError, loadChunks } from "./run";
import {
  answerEvalSchema,
  codeChecks,
  judgeMessage,
  judgeScoreSchema,
  judgeSystem,
  rubricsFor,
  type AnswerEvalItem,
  type JudgeScore,
  type QuestionResult,
  type RubricId,
} from "./rubrics";
import { cosine } from "./threshold";

/**
 * Answer-quality evaluation: runs each question through the app's real chat
 * pipeline (language check, search, prompt, answer model, fixed replies,
 * sources), with an in-memory search that follows match_documents' rule,
 * then has a judge model score the answer with the rubrics. Nothing is
 * written to the database.
 */

export type AnswerEvalSet = { questionsPath: string; docsDir: string };
export const OWN_ANSWER_SET: AnswerEvalSet = { questionsPath: "eval/answers.json", docsDir: "eval/documents" };
export const SAMPLE_ANSWER_SET: AnswerEvalSet = { questionsPath: "eval/sample-answers.json", docsDir: "docs/sample-documents" };

export async function loadAnswerQuestions(path: string): Promise<AnswerEvalItem[]> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw new EvalSetError(`Can't read ${path} as JSON.`);
  }
  const parsed = answerEvalSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new EvalSetError(`${path}: ${issue?.message ?? "invalid"} (at ${issue?.path.join(".") || "top level"}).`);
  }
  return parsed.data;
}

/** Error codes only: never the prompt or the reply. */
export class JudgeError extends Error {
  constructor(readonly code: "judge_failed" | "judge_invalid", readonly httpStatus?: number) {
    super(code);
    this.name = "JudgeError";
  }
}

const JUDGE_ATTEMPTS = 3;
const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** One rubric score from the judge model, as JSON checked against judgeScoreSchema. */
export async function judgeOnce(
  rubric: RubricId,
  message: string,
  options: { client?: GoogleGenAI; model?: string; sleep?: (ms: number) => Promise<void> } = {},
): Promise<JudgeScore> {
  const client = options.client ?? getAiClient();
  const model = options.model ?? getServerEnv().GEMINI_ANSWER_MODEL;
  const sleep = options.sleep ?? realSleep;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await client.models.generateContent({
        model,
        contents: [{ role: "user", parts: [{ text: message }] }],
        config: {
          systemInstruction: judgeSystem(rubric),
          temperature: 0,
          maxOutputTokens: 1024,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: { reasoning: { type: Type.STRING }, score: { type: Type.INTEGER, minimum: 0, maximum: 3 } },
            required: ["reasoning", "score"],
            propertyOrdering: ["reasoning", "score"],
          },
        },
      });
      let json: unknown;
      try {
        json = JSON.parse(res.text ?? "");
      } catch {
        throw new JudgeError("judge_invalid");
      }
      const parsed = judgeScoreSchema.safeParse(json);
      if (!parsed.success) throw new JudgeError("judge_invalid");
      return parsed.data;
    } catch (error) {
      const status = error instanceof ApiError ? error.status : undefined;
      const retryable = error instanceof JudgeError || (status !== undefined && (status === 429 || status >= 500)) || error instanceof TypeError;
      if (!retryable || attempt >= JUDGE_ATTEMPTS) throw error instanceof JudgeError ? error : new JudgeError("judge_failed", status);
      await sleep(backoffMs(attempt));
    }
  }
}

export type AnswerEvalDeps = {
  embedDocument: (fileName: string, chunks: string[]) => Promise<number[][]>;
  embedQuery: (question: string) => Promise<number[]>;
  generate: Parameters<typeof answerQuestion>[1]["generate"];
  judge: (rubric: RubricId, message: string) => Promise<JudgeScore>;
};

const realDeps = (judgeModel?: string): AnswerEvalDeps => ({
  embedDocument: (f, c) => embedDocument(f, c),
  embedQuery: (q) => embedQuery(q),
  generate: (p) => generateAnswer(p),
  judge: (r, m) => judgeOnce(r, m, { model: judgeModel }),
});

type StoredChunk = { file_name: string; content: string; embedding: number[] };
const EVAL_UPLOADED_AT = "2026-01-01T00:00:00Z";

/** The same rule as match_documents: similarity >= threshold, best first, top K. */
export function searchInMemory(query: number[], chunks: StoredChunk[], threshold = MATCH_THRESHOLD, topK = TOP_K): MatchedChunk[] {
  return chunks
    .map((c) => ({ file_name: c.file_name, uploaded_at: EVAL_UPLOADED_AT, content: c.content, similarity: cosine(query, c.embedding) }))
    .filter((c) => c.similarity >= threshold)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);
}

export async function runAnswerEval(
  set: AnswerEvalSet,
  options: { deps?: Partial<AnswerEvalDeps>; judgeModel?: string; onProgress?: (step: string) => void; loadFiles?: typeof loadChunks } = {},
): Promise<QuestionResult[]> {
  const deps = { ...realDeps(options.judgeModel), ...options.deps };
  const progress = options.onProgress ?? (() => {});
  const items = await loadAnswerQuestions(set.questionsPath);
  const files = await (options.loadFiles ?? loadChunks)(set.docsDir);
  const known = new Set(files.map((f) => f.fileName));
  const unknown = [...new Set(items.map((q) => q.expected_file).filter((f): f is string => f !== null && !known.has(f)))];
  if (unknown.length) throw new EvalSetError(`expected_file not found in ${set.docsDir}: ${unknown.join(", ")}`);

  const chunks: StoredChunk[] = [];
  for (const f of files) {
    progress(`Embedding ${f.fileName} (${f.chunks.length} chunk(s))`);
    const vectors = await deps.embedDocument(f.fileName, f.chunks);
    f.chunks.forEach((content, i) => chunks.push({ file_name: f.fileName, content, embedding: vectors[i] }));
  }

  const results: QuestionResult[] = [];
  for (const [n, item] of items.entries()) {
    progress(`Question ${n + 1}/${items.length}`);
    let found: MatchedChunk[] = [];
    const chat = await answerQuestion(
      { conversationId: "00000000-0000-4000-8000-000000000000", question: item.question },
      {
        embedQuery: deps.embedQuery,
        search: async (embedding) => (found = searchInMemory(embedding, chunks)),
        loadHistory: async () => [],
        generate: deps.generate,
        save: async () => "eval",
      },
    );
    const documents = found.map((c) => ({ file_name: c.file_name, content: c.content }));
    // The judge sees the question as the app keeps it: card numbers removed.
    const message = judgeMessage({ question: removeCardNumbers(item.question.trim()).text, documents, groundTruth: item.expected_answer, aiAnswer: chat.answer });
    const scores: QuestionResult["scores"] = {};
    for (const rubric of rubricsFor(item.kind)) scores[rubric] = await deps.judge(rubric, message);
    results.push({ item, answer: chat.answer, sources: chat.sources, scores, checks: codeChecks(item, { answer: chat.answer, sources: chat.sources, documents }) });
  }
  return results;
}
