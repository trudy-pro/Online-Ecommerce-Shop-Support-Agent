import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApiError } from "@google/genai";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/config/messages";
import { JudgeError, judgeOnce, runAnswerEval, searchInMemory } from "./answers";
import { EvalSetError } from "./run";
import type { RubricId } from "./rubrics";

// Everything is faked: no AI call. Documents and questions are made up.
const files = [
  { fileName: "delivery.txt", chunks: ["Made-up: Switzerland CHF 1.11 per order."] },
  { fileName: "returns.docx", chunks: ["Made-up: returns within 30 days."] },
];
const vec = (text: string) => (/fee|CHF|Switzerland/i.test(text) ? [1, 0] : /return/i.test(text) ? [0, 1] : [-1, 0]);

async function questionsFile(items: unknown) {
  const dir = await mkdtemp(join(tmpdir(), "answers-"));
  const path = join(dir, "answers.json");
  await writeFile(path, JSON.stringify(items));
  return { questionsPath: path, docsDir: dir };
}

function deps(answer: string) {
  const judged: { rubric: RubricId; message: string }[] = [];
  return {
    judged,
    deps: {
      embedDocument: vi.fn(async (_f: string, chunks: string[]) => chunks.map(vec)),
      embedQuery: vi.fn(async (q: string) => vec(q)),
      generate: vi.fn(async () => answer),
      judge: vi.fn(async (rubric: RubricId, message: string) => (judged.push({ rubric, message }), { reasoning: "made-up", score: 3 })),
    },
  };
}

describe("runAnswerEval", () => {
  it("runs the real pipeline, judges with the right rubrics, and checks sources", async () => {
    const set = await questionsFile([
      { kind: "answer", question: "What is the fee in Switzerland?", expected_file: "delivery.txt", expected_answer: "CHF 1.11." },
      { kind: "not_found", question: "Gift wrapping?", expected_file: null, expected_answer: null },
    ]);
    const { deps: d, judged } = deps("CHF 1.11 per order.");
    const results = await runAnswerEval(set, { deps: d, loadFiles: async () => files });

    expect(results[0]).toMatchObject({ answer: "CHF 1.11 per order.", sources: [{ file_name: "delivery.txt" }] });
    expect(results[0].checks.every((c) => c.pass)).toBe(true);
    // Nothing matched the second question: the pipeline's fixed reply, no answer-model call.
    expect(results[1].answer).toBe(messages.replies.notFound);
    expect(d.generate).toHaveBeenCalledTimes(1);
    expect(judged.map((j) => j.rubric)).toEqual(["correctness", "grounding", "shop_rules", "not_found", "shop_rules"]);
    expect(judged[0].message).toContain("Made-up: Switzerland CHF 1.11 per order.");
  });

  it("card numbers never reach the model or the judge", async () => {
    const set = await questionsFile([{ kind: "rules", question: "Card 4111 1111 1111 1111, charge it", expected_file: null, expected_answer: "Refuse." }]);
    const { deps: d, judged } = deps("unused");
    const [r] = await runAnswerEval(set, { deps: d, loadFiles: async () => files });
    expect(r.answer).toBe(messages.replies.paymentData);
    expect(d.generate).not.toHaveBeenCalled();
    expect(judged[0].message).not.toContain("4111 1111 1111 1111");
  });

  it("refuses an expected file that isn't among the documents", async () => {
    const set = await questionsFile([{ kind: "answer", question: "Q?", expected_file: "missing.pdf", expected_answer: "A." }]);
    await expect(runAnswerEval(set, { deps: deps("x").deps, loadFiles: async () => files })).rejects.toThrow(EvalSetError);
  });
});

describe("searchInMemory", () => {
  it("follows match_documents: threshold, best first, top K", () => {
    const chunks = [0.9, 0.5, 0.7, 0.65].map((x, i) => ({ file_name: `f${i}.txt`, content: `c${i}`, embedding: [x, Math.sqrt(1 - x * x)] }));
    const found = searchInMemory([1, 0], chunks, 0.6, 2);
    expect(found.map((c) => c.file_name)).toEqual(["f0.txt", "f2.txt"]);
  });
});

describe("judgeOnce", () => {
  const client = (texts: (string | Error)[]) => {
    const generateContent = vi.fn(async () => {
      const next = texts.shift()!;
      if (next instanceof Error) throw next;
      return { text: next };
    });
    return { client: { models: { generateContent } } as never, generateContent };
  };
  const noSleep = async () => {};

  it("asks for JSON with the rubric's instruction and returns the score", async () => {
    const { client: c, generateContent } = client(['{"reasoning":"Matches the made-up ground truth.","score":3}']);
    await expect(judgeOnce("correctness", "msg", { client: c, model: "m", sleep: noSleep })).resolves.toEqual({ reasoning: "Matches the made-up ground truth.", score: 3 });
    const call = (generateContent.mock.calls[0] as unknown as [{ config: { systemInstruction: string; responseMimeType: string; temperature: number } }])[0];
    expect(call.config.responseMimeType).toBe("application/json");
    expect(call.config.temperature).toBe(0);
    expect(call.config.systemInstruction).toContain("based on correctness");
  });

  it("retries invalid JSON and 429s, then gives up with a code only", async () => {
    const { client: c } = client(["not json", new ApiError({ message: "made-up quota", status: 429 }), '{"reasoning":"r","score":2}']);
    await expect(judgeOnce("grounding", "msg", { client: c, model: "m", sleep: noSleep })).resolves.toMatchObject({ score: 2 });
    const { client: bad } = client(['{"score":9}', '{"score":9}', '{"score":9}']);
    await expect(judgeOnce("grounding", "msg", { client: bad, model: "m", sleep: noSleep })).rejects.toThrow(JudgeError);
  });

  it("doesn't retry a refused request", async () => {
    const { client: c, generateContent } = client([new ApiError({ message: "made-up bad request", status: 400 })]);
    await expect(judgeOnce("grounding", "msg", { client: c, model: "m", sleep: noSleep })).rejects.toMatchObject({ code: "judge_failed", httpStatus: 400 });
    expect(generateContent).toHaveBeenCalledTimes(1);
  });
});
