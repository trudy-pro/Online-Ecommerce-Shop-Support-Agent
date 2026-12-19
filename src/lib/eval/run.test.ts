import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Fake embeddings: one direction per file name / question word, no AI call.
vi.mock("@/lib/ai/embeddings", () => ({
  embedDocument: vi.fn(async (_file: string, chunks: string[]) => chunks.map(() => [1, 0])),
  embedQuery: vi.fn(async () => [1, 0]),
}));

import { embedDocument, embedQuery } from "@/lib/ai/embeddings";
import { EvalSetError, loadChunks, loadQuestions, runEval, SAMPLE_SET } from "./run";
import { evalQuestionsSchema } from "./threshold";

async function tempSet(questions: unknown, files: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), "eval-"));
  const docs = join(dir, "docs");
  await (await import("node:fs/promises")).mkdir(docs);
  for (const [name, text] of Object.entries(files)) await writeFile(join(docs, name), text);
  const questionsPath = join(dir, "questions.json");
  await writeFile(questionsPath, typeof questions === "string" ? questions : JSON.stringify(questions));
  return { questionsPath, docsDir: docs };
}

beforeEach(() => vi.clearAllMocks());

describe("committed sample set", () => {
  it("is valid, made up, and every expected file exists in docs/sample-documents", async () => {
    const questions = await loadQuestions(SAMPLE_SET.questionsPath);
    expect(evalQuestionsSchema.safeParse(questions).success).toBe(true);
    expect(questions).toHaveLength(20);
    expect(questions.filter((q) => q.expected_file === null).length).toBeGreaterThanOrEqual(5);
    const files = (await loadChunks(SAMPLE_SET.docsDir)).map((f) => f.fileName);
    for (const q of questions) if (q.expected_file) expect(files).toContain(q.expected_file);
  });
});

describe("runEval", () => {
  it("embeds every chunk and question once, and scores each question", async () => {
    const set = await tempSet(
      [
        { question: "Made-up question one?", expected_file: "a.txt" },
        { question: "Made-up question two?", expected_file: null },
      ],
      { "a.txt": "Made-up text about parcels.", "b.txt": "Made-up text about e-books.", "notes.md": "ignored" },
    );
    const data = await runEval(set);
    expect(data).toMatchObject({ fileCount: 2, chunkCount: 2 });
    expect(data.scored).toHaveLength(2);
    expect(data.scored[0].map((x) => x.fileName).sort()).toEqual(["a.txt", "b.txt"]);
    expect(embedDocument).toHaveBeenCalledTimes(2);
    expect(embedQuery).toHaveBeenCalledTimes(2);
  });

  it("refuses an expected_file that isn't in the folder, before any AI call", async () => {
    const set = await tempSet([{ question: "Made-up?", expected_file: "typo.txt" }], { "a.txt": "Made-up text." });
    await expect(runEval(set)).rejects.toThrow(/typo\.txt/);
    expect(embedDocument).not.toHaveBeenCalled();
  });

  it("explains a broken questions file", async () => {
    const bad = await tempSet("{not json", { "a.txt": "Made-up text." });
    await expect(loadQuestions(bad.questionsPath)).rejects.toBeInstanceOf(EvalSetError);
    const wrong = await tempSet([{ question: "Made-up?" }], { "a.txt": "Made-up text." });
    await expect(loadQuestions(wrong.questionsPath)).rejects.toThrow(/first problem at 0\.expected_file/);
  });

  it("refuses an empty folder and an empty file", async () => {
    const none = await tempSet([{ question: "Made-up?", expected_file: null }], { "readme.md": "x" });
    await expect(loadChunks(none.docsDir)).rejects.toThrow(/No \.pdf/);
    const empty = await tempSet([{ question: "Made-up?", expected_file: null }], { "a.txt": "   " });
    await expect(loadChunks(empty.docsDir)).rejects.toThrow(/has no text/);
  });
});
