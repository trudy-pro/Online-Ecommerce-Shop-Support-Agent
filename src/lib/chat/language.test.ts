import { describe, expect, it } from "vitest";
import { isSupportedLanguage } from "./language";

describe("isSupportedLanguage", () => {
  it.each([
    "Wie lange dauert die Lieferung nach Deutschland?",
    "Kann ich ein E-Book nach dem Herunterladen zurückgeben?",
    "Combien de temps prend la livraison en Suisse ?",
    "Est-ce que je peux retourner un livre abîmé ?",
  ])("refuses German and French: %s", (q) => expect(isSupportedLanguage(q)).toBe(false));

  it.each([
    "How long does delivery to Switzerland take?",
    "Can a customer return an e-book after downloading it?",
    "What do we do when a book arrives damaged?",
    "Is delivery free from CHF 99.99?",
  ])("accepts English: %s", (q) => expect(isSupportedLanguage(q)).toBe(true));

  it.each(["Lieferzeit Schweiz?", "Rückgabe?", "e-book refund", "Danke!"])(
    "short questions (under 4 words) count as English: %s",
    (q) => expect(isSupportedLanguage(q)).toBe(true),
  );

  it("follows the policy: adding German lets German through", () => {
    const q = "Wie lange dauert die Lieferung nach Deutschland?";
    expect(isSupportedLanguage(q, { supported: ["en"], minWords: 4 })).toBe(false);
    expect(isSupportedLanguage(q, { supported: ["en", "de"], minWords: 4 })).toBe(true);
  });
});
