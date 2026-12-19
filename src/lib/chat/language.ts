import { detect } from "tinyld";
import { LANGUAGE_POLICY } from "@/config/assistant";

/**
 * Whether a question is in a supported language. Short questions (under
 * LANGUAGE_POLICY.minWords words) and ones whose language can't be told
 * count as supported: a wrong refusal is worse than a short English answer.
 */
export function isSupportedLanguage(question: string, policy: { supported: readonly string[]; minWords: number } = LANGUAGE_POLICY): boolean {
  const words = question.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length < policy.minWords) return true;
  const lang = detect(question);
  return !lang || policy.supported.includes(lang);
}
