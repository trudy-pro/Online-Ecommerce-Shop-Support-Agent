import { messages } from "@/config/messages";
import { normalizeAnswer, sourcesOf, type Source } from "./answer";
import { isSupportedLanguage } from "./language";
import { removeCardNumbers } from "./payment";
import { buildPrompt, type MatchedChunk, type Turn } from "./prompt";

/**
 * One staff question, start to finish:
 *   card numbers removed > language check > search > (nothing found: fixed
 *   reply) > earlier turns > answer model > fixed replies kept exact >
 *   sources from code > saved
 *
 * Fixed replies make no search and no model call where they can be decided
 * first. Everything is injected, so tests can see which steps ran.
 */

export type ChatDeps = {
  embedQuery: (question: string) => Promise<number[]>;
  search: (embedding: number[]) => Promise<MatchedChunk[]>;
  loadHistory: (conversationId: string) => Promise<Turn[]>;
  generate: (prompt: ReturnType<typeof buildPrompt>) => Promise<string>;
  save: (row: { conversationId: string; question: string; answer: string; sources: Source[] }) => Promise<string>;
};

export type ChatOutcome = "answered" | "not_found" | "language" | "payment_data";

export type ChatResult = { id: string; answer: string; sources: Source[]; outcome: ChatOutcome };

export async function answerQuestion(input: { conversationId: string; question: string }, deps: ChatDeps): Promise<ChatResult> {
  const { conversationId } = input;
  const replies = messages.replies;

  const finish = async (question: string, answer: string, sources: Source[], outcome: ChatOutcome): Promise<ChatResult> => {
    const id = await deps.save({ conversationId, question, answer, sources });
    return { id, answer, sources, outcome };
  };

  // 1. Card numbers never go further than this line.
  const { text: question, removed } = removeCardNumbers(input.question.trim());
  if (removed) return finish(question, replies.paymentData, [], "payment_data");

  // 2. Language.
  if (!isSupportedLanguage(question)) return finish(question, replies.language, [], "language");

  // 3. Search, with the signed-in user's own rights.
  const chunks = await deps.search(await deps.embedQuery(question));
  if (chunks.length === 0) return finish(question, replies.notFound, [], "not_found");

  // 4–5. Earlier turns of this conversation, then the answer model.
  const history = await deps.loadHistory(conversationId);
  const reply = normalizeAnswer(await deps.generate(buildPrompt(question, chunks, history)));
  if (reply.kind !== "answer") return finish(question, reply.text, [], reply.kind === "not_found" ? "not_found" : "language");

  // 6. Sources come from the chunks found, never from the model.
  return finish(question, reply.text, sourcesOf(chunks), "answered");
}
