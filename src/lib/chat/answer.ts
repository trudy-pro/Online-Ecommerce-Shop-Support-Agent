import { messages } from "@/config/messages";
import { NOT_FOUND_TOKEN, type MatchedChunk } from "./prompt";

export type Source = { file_name: string; uploaded_at: string };

const DONT_KNOW = [
  /\bnot in the knowledge base\b/i,
  /\bnot_found\b/i,
  /\bI (?:do not|don't|cannot|can't) (?:know|find|answer)\b/i,
  /\b(?:the )?(?:documents?|knowledge base) (?:do(?:es)? not|don't|doesn't) (?:contain|mention|say|cover|include)\b/i,
  /\bno (?:relevant )?information (?:about|on|in)\b/i,
];

/**
 * Turns the model's raw reply into what staff see. A reply that is, or
 * contains, a fixed reply or a "don't know" becomes the exact fixed reply.
 */
export function normalizeAnswer(raw: string): { kind: "not_found" | "fixed" | "answer"; text: string } {
  const text = raw.trim();
  const { notFound, language, paymentData } = messages.replies;
  if (!text || text === NOT_FOUND_TOKEN || DONT_KNOW.some((re) => re.test(text))) return { kind: "not_found", text: notFound };
  for (const fixed of [language, paymentData]) if (text.includes(fixed)) return { kind: "fixed", text: fixed };
  return { kind: "answer", text };
}

/** File name and upload date of each file used, once, in order of relevance. Built by code, never by the model. */
export function sourcesOf(chunks: MatchedChunk[]): Source[] {
  const seen = new Set<string>();
  const out: Source[] = [];
  for (const c of chunks) {
    if (seen.has(c.file_name)) continue;
    seen.add(c.file_name);
    out.push({ file_name: c.file_name, uploaded_at: c.uploaded_at });
  }
  return out;
}
