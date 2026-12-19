import { describe, expect, it } from "vitest";
import { createAiClient } from "./client";
import { documentText, embedDocument, embedQuery } from "./embeddings";
import { FAKE_ANSWER_PREFIX } from "./fake-mode";

const client = createAiClient({ AI_MODE: "fake", GOOGLE_CLOUD_PROJECT: undefined, GEMINI_API_KEY: undefined });
const noSleep = async () => {};
const cosine = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);

describe("fake AI mode", () => {
  it("search vectors: similar wording matches above the 0.6 threshold, unrelated text doesn't", async () => {
    const [doc] = await embedDocument("made-up.txt", ["Parcels to Switzerland take 2 working days."], { client, sleep: noSleep });
    const close = await embedQuery("Parcels to Switzerland take how many working days?", { client, sleep: noSleep });
    const far = await embedQuery("What colour is the shop logo?", { client, sleep: noSleep });
    expect(cosine(doc, close)).toBeGreaterThan(0.6);
    expect(cosine(doc, far)).toBeLessThan(0.3);
    expect(documentText("x", "y")).toContain("text: y");
  });

  it("answers by quoting the first document, and NOT_FOUND without one", async () => {
    const withDoc = await client.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [{ role: "user", parts: [{ text: '<document index="1" file="a.txt" uploaded="x">\nMade-up fact.\n</document>\n<question>\nq\n</question>' }] }],
    });
    expect(withDoc.text).toBe(`${FAKE_ANSWER_PREFIX} Made-up fact.`);
    const without = await client.models.generateContent({ model: "gemini-3.5-flash-lite", contents: "hello" });
    expect(without.text).toBe("NOT_FOUND");
  });
});
