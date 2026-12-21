import { describe, expect, it } from "vitest";
import { isSupportedLanguage, languageText } from "./language";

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

  it.each([
    "Please cancel order BK-7QH2M9XC for the customer.",
    "Can you refund order BK-7QH2M9XC?",
    "What is the status of BK-3F8KD2PQ?",
    "What is the status of BK-ABCDEFGH please?",
    "Is ISBN 978-3-16-148410-0 in stock?",
  ])("order numbers and other codes don't make English look foreign: %s", (q) =>
    expect(isSupportedLanguage(q)).toBe(true),
  );

  it.each([
    "Bitte storniere die Bestellung BK-7QH2M9XC für den Kunden.",
    "Wie lange dauert die Lieferung von BK-7QH2M9XC nach Bern?",
  ])("German with an order number is still refused: %s", (q) => expect(isSupportedLanguage(q)).toBe(false));

  it("languageText drops words with digits and all-capital codes, keeps the rest", () => {
    expect(languageText("Please cancel order BK-7QH2M9XC for the customer.")).toBe("Please cancel order for the customer.");
    expect(languageText("Is delivery free from CHF 99.99?")).toBe("Is delivery free from");
    expect(languageText("Can I return an e-book?")).toBe("Can I return an e-book?");
  });

  it("follows the policy: adding German lets German through", () => {
    const q = "Wie lange dauert die Lieferung nach Deutschland?";
    expect(isSupportedLanguage(q, { supported: ["en"], minWords: 4 })).toBe(false);
    expect(isSupportedLanguage(q, { supported: ["en", "de"], minWords: 4 })).toBe(true);
  });
});
