import { describe, expect, it } from "vitest";
import { CARD_PLACEHOLDER, passesLuhn, removeCardNumbers } from "./payment";

// Standard test card numbers published by card networks: not real cards.
const VISA_TEST = "4111111111111111";
const MC_TEST = "5555 5555 5555 4444";
const AMEX_TEST = "3782-822463-10005";

describe("removeCardNumbers", () => {
  it.each([VISA_TEST, MC_TEST, AMEX_TEST])("removes the made-up test card %s", (card) => {
    const { text, removed } = removeCardNumbers(`Customer paid with ${card}, expiry 12/29.`);
    expect(removed).toBe(true);
    expect(text).toBe(`Customer paid with ${CARD_PLACEHOLDER}, expiry 12/29.`);
    expect(text.replace(/\D/g, "")).not.toContain(card.replace(/\D/g, "").slice(0, 8));
  });

  it.each([
    "Order BK-7QH2M9XC was sent on 2026-12-01.",
    "ISBN 978-3-16-148410-0 is out of print.",
    "Call 0041 44 000 00 00 for help.",
    "Delivery costs CHF 1.11 and is free from 99.99.",
    "Number 4111111111111112 fails the Luhn check.",
  ])("leaves other numbers alone: %s", (s) => {
    expect(removeCardNumbers(s)).toEqual({ text: s, removed: false });
  });

  it("checks Luhn correctly", () => {
    expect(passesLuhn(VISA_TEST)).toBe(true);
    expect(passesLuhn("4111111111111112")).toBe(false);
  });
});
