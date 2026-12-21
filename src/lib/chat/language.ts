import { detect } from "tinyld";
import { LANGUAGE_POLICY } from "@/config/assistant";

/** Words with a digit: order numbers, ISBNs, prices, dates. */
const HAS_DIGIT = /\S*\d\S*/gu;
/** Words in capitals only: codes and abbreviations such as BK-ABCDEFGH, CHF, ISBN. */
const ALL_CAPS = /(?<!\p{L})\p{Lu}[\p{Lu}-]*\p{Lu}(?!\p{L})/gu;

/**
 * The words that say something about the language. Codes are dropped first:
 * the detector reads an order number such as BK-7QH2M9XC as Esperanto or
 * Klingon and would refuse a plain English question.
 */
export function languageText(question: string): string {
  return question.replace(HAS_DIGIT, " ").replace(ALL_CAPS, " ").replace(/\s+/g, " ").trim();
}

/**
 * Whether a question is in a supported language. Short questions (under
 * LANGUAGE_POLICY.minWords words, codes not counted) and ones whose language
 * can't be told count as supported: a wrong refusal is worse than a short
 * English answer.
 */
export function isSupportedLanguage(question: string, policy: { supported: readonly string[]; minWords: number } = LANGUAGE_POLICY): boolean {
  const text = languageText(question);
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length < policy.minWords) return true;
  const lang = detect(text);
  return !lang || policy.supported.includes(lang);
}
