/**
 * Removes card numbers from chat text before it is stored, logged or sent to
 * any model. A card number is 13 to 19 digits, optionally grouped with spaces
 * or dashes, that passes the Luhn check (so order numbers and dates survive).
 */
export const CARD_PLACEHOLDER = "[card number removed]";

const CANDIDATE = /(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g;

export function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export function removeCardNumbers(text: string): { text: string; removed: boolean } {
  let removed = false;
  const cleaned = text.replace(CANDIDATE, (match) => {
    const digits = match.replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19 || !passesLuhn(digits)) return match;
    removed = true;
    return CARD_PLACEHOLDER;
  });
  return { text: cleaned, removed };
}
