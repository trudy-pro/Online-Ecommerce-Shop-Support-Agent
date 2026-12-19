import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CHUNK } from "@/config/assistant";
import { chunkText, chunkWithBodies, normalizeText } from "./chunk";

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const sentence = (i: number) => `Made-up sentence number ${i} about parcels and returns. `;

function expectValid(text: string) {
  const { chunks, bodies } = chunkWithBodies(text);
  for (const c of chunks) {
    expect(c.length).toBeLessThanOrEqual(CHUNK.maxChars);
    expect(c.trim()).toBe(c);
    expect(c.length).toBeGreaterThan(0);
    expect(c).not.toMatch(LONE_SURROGATE);
  }
  // No text lost: the chunks without their overlap are the whole text.
  expect(bodies.join("")).toBe(normalizeText(text));
  return { chunks, bodies };
}

describe("chunkText", () => {
  it("empty or blank input gives no chunks", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText(" \n\n\t ")).toEqual([]);
  });

  it("short text is one chunk", () => {
    expect(chunkText("Delivery takes 2 days.")).toEqual(["Delivery takes 2 days."]);
  });

  it("splits on paragraphs first", () => {
    const para = (n: number) => Array.from({ length: 8 }, (_, i) => sentence(n * 10 + i)).join("").trim();
    const text = [para(1), para(2), para(3)].join("\n\n");
    const { bodies } = expectValid(text);
    expect(bodies.length).toBeGreaterThan(1);
    // Every body but the last ends exactly at a paragraph break.
    for (const b of bodies.slice(0, -1)) expect(b.endsWith("\n\n")).toBe(true);
  });

  it("text with no blank lines splits on lines", () => {
    const text = Array.from({ length: 40 }, (_, i) => `Line ${i}: ${"x".repeat(70)}`).join("\n");
    const { bodies } = expectValid(text);
    expect(bodies.length).toBeGreaterThan(1);
    for (const b of bodies.slice(0, -1)) expect(b.endsWith("\n")).toBe(true);
  });

  it("a single long paragraph splits on sentences", () => {
    const text = Array.from({ length: 60 }, (_, i) => sentence(i)).join("").trim();
    const { bodies } = expectValid(text);
    expect(bodies.length).toBeGreaterThan(1);
    for (const b of bodies.slice(0, -1)) expect(b).toMatch(/returns\. $/);
  });

  it("5,000 characters with no spaces or punctuation split on characters", () => {
    const { chunks, bodies } = expectValid("a".repeat(5000));
    expect(bodies.map((b) => b.length)).toEqual([900, 900, 900, 900, 900, 500]);
    expect(Math.max(...chunks.map((c) => c.length))).toBe(1000);
  });

  it("never breaks an emoji or other two-part character", () => {
    expectValid("📚".repeat(3000));
    expectValid(`${"a".repeat(899)}📚${"b".repeat(2000)}`);
    expectValid(`${"😀 ".repeat(1500)}`);
  });

  it("each chunk after the first starts with the end of the previous body", () => {
    const text = Array.from({ length: 60 }, (_, i) => sentence(i)).join("").trim();
    const { chunks, bodies } = chunkWithBodies(text);
    for (let i = 1; i < chunks.length; i++) {
      const overlap = chunks[i].slice(0, chunks[i].length - bodies[i].trim().length);
      expect(overlap.length).toBeGreaterThan(0);
      expect(overlap.length).toBeLessThanOrEqual(CHUNK.overlap + 1);
      expect(bodies[i - 1]).toContain(overlap.trim());
    }
  });

  it("normalizes line endings and drops NUL characters", () => {
    expect(chunkText("one\r\ntwo\rthree\u0000")).toEqual(["one\ntwo\nthree"]);
  });

  it("property: any text gives chunks of at most 1,000 characters, and no text is lost", () => {
    const piece = fc.oneof(
      fc.string({ unit: "grapheme", maxLength: 300 }),
      fc.constantFrom("\n", "\n\n", " ", ". ", "📚", "é", "\r\n"),
      fc.string({ unit: fc.constantFrom("a", "b", " ", "."), minLength: 500, maxLength: 3000 }),
    );
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 40 }), (parts) => {
        expectValid(parts.join(""));
      }),
      { numRuns: 300 },
    );
  });
});
