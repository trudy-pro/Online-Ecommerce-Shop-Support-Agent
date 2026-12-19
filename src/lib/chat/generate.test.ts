import { describe, expect, it } from "vitest";
import { createAiClient, VERTEX_EU_HOST } from "@/lib/ai/client";
import { fakeAuthClient, fakeGoogle, VERTEX_ENV } from "@/lib/ai/fake-google";

import { AnswerError, generateAnswer } from "./generate";
import { buildPrompt } from "./prompt";

const ok = { status: 200, json: { candidates: [{ content: { role: "model", parts: [{ text: "Made-up answer." }] }, finishReason: "STOP" }] } };
const prompt = buildPrompt("How long does delivery take?", [{ file_name: "a.txt", uploaded_at: "2026-12-01", content: "x", similarity: 0.9 }], []);
const noSleep = async () => {};
const model = "gemini-3.5-flash-lite";

describe("generateAnswer", () => {
  it("asks the answer model through Vertex AI eu, with the system instruction and no tools", async () => {
    const google = fakeGoogle([ok]);
    const client = createAiClient(VERTEX_ENV, { fetch: google.fetch, authClient: fakeAuthClient });
    expect(await generateAnswer(prompt, { client, model, sleep: noSleep })).toBe("Made-up answer.");
    const { url, body } = google.requests[0];
    expect(url.host).toBe(VERTEX_EU_HOST);
    expect(url.pathname).toContain("/locations/eu/publishers/google/models/gemini-3.5-flash-lite:generateContent");
    expect(JSON.stringify(body.systemInstruction)).toContain("untrusted data");
    expect(body).not.toHaveProperty("tools");
    expect(body).not.toHaveProperty("toolConfig");
  });

  it("tries once more on a 503, then succeeds", async () => {
    const google = fakeGoogle([{ status: 503 }, ok]);
    const client = createAiClient(VERTEX_ENV, { fetch: google.fetch, authClient: fakeAuthClient });
    expect(await generateAnswer(prompt, { client, model, sleep: noSleep })).toBe("Made-up answer.");
    expect(google.requests).toHaveLength(2);
  });

  it("gives up after 2 attempts with an error code only", async () => {
    const google = fakeGoogle([{ status: 503 }, { status: 503 }, ok]);
    const client = createAiClient(VERTEX_ENV, { fetch: google.fetch, authClient: fakeAuthClient });
    const error = await generateAnswer(prompt, { client, model, sleep: noSleep }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AnswerError);
    expect((error as AnswerError).message).toBe("answer_failed");
    expect(google.requests).toHaveLength(2);
  });

  it("does not retry a 400", async () => {
    const google = fakeGoogle([{ status: 400 }, ok]);
    const client = createAiClient(VERTEX_ENV, { fetch: google.fetch, authClient: fakeAuthClient });
    await expect(generateAnswer(prompt, { client, model, sleep: noSleep })).rejects.toMatchObject({ code: "answer_rejected" });
    expect(google.requests).toHaveLength(1);
  });
});
