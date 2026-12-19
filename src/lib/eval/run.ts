import "server-only";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { CHUNK } from "@/config/assistant";
import { embedDocument, embedQuery } from "@/lib/ai/embeddings";
import { checkFile, fileKindFromName } from "@/lib/ingest/check";
import { chunkText } from "@/lib/ingest/chunk";
import { extractText } from "@/lib/ingest/parse";
import { evalQuestionsSchema, scoreQuestion, type EvalChunk, type EvalQuestion, type Scored } from "./threshold";

/**
 * Loads an evaluation set and embeds it, in memory only: nothing is written to
 * the database. Documents go through the same checks, parser, chunker and
 * embedding as a real upload, so the similarities match what the chat sees.
 */

export type EvalSet = { questionsPath: string; docsDir: string };

/** Your own set (git-ignored), and the made-up sample set that's committed. */
export const OWN_SET: EvalSet = { questionsPath: "eval/questions.json", docsDir: "eval/documents" };
export const SAMPLE_SET: EvalSet = { questionsPath: "eval/sample-questions.json", docsDir: "docs/sample-documents" };

export class EvalSetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EvalSetError";
  }
}

export async function loadQuestions(path: string): Promise<EvalQuestion[]> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw new EvalSetError(`Can't read ${path} as JSON.`);
  }
  const parsed = evalQuestionsSchema.safeParse(raw);
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join(".") || "(top level)";
    throw new EvalSetError(`${path} isn't a list of {question, expected_file} (first problem at ${where}).`);
  }
  return parsed.data;
}

export async function loadChunks(docsDir: string): Promise<{ chunks: string[]; fileName: string }[]> {
  const names = (await readdir(docsDir)).filter((n) => fileKindFromName(n) !== null).sort();
  if (names.length === 0) throw new EvalSetError(`No .pdf, .txt, .docx or .pptx files in ${docsDir}.`);
  const files = [];
  for (const fileName of names) {
    const bytes = new Uint8Array(await readFile(join(docsDir, fileName)));
    let chunks: string[];
    try {
      chunks = chunkText(await extractText(bytes, checkFile(bytes, fileName)), CHUNK);
    } catch (error) {
      // The same checks as an upload (type, size, readable text); say which file failed.
      const code = error instanceof Error && "code" in error ? String(error.code) : error instanceof Error ? error.message : "unknown";
      throw new EvalSetError(code === "no_text" ? `${fileName} has no text.` : `${fileName} can't be used (${code}).`);
    }
    if (chunks.length === 0) throw new EvalSetError(`${fileName} has no text.`);
    files.push({ fileName, chunks });
  }
  return files;
}

export type EvalData = { questions: EvalQuestion[]; scored: Scored[][]; fileCount: number; chunkCount: number };

export async function runEval(set: EvalSet, onProgress: (step: string) => void = () => {}): Promise<EvalData> {
  const questions = await loadQuestions(set.questionsPath);
  const files = await loadChunks(set.docsDir);
  const known = new Set(files.map((f) => f.fileName));
  const unknown = [...new Set(questions.map((q) => q.expected_file).filter((f): f is string => f !== null && !known.has(f)))];
  if (unknown.length) throw new EvalSetError(`expected_file not found in ${set.docsDir}: ${unknown.join(", ")}`);

  const chunks: EvalChunk[] = [];
  for (const f of files) {
    onProgress(`Embedding ${f.fileName} (${f.chunks.length} chunk(s))`);
    const vectors = await embedDocument(f.fileName, f.chunks);
    vectors.forEach((embedding) => chunks.push({ fileName: f.fileName, embedding }));
  }
  onProgress(`Embedding ${questions.length} question(s)`);
  const scored: Scored[][] = [];
  for (const q of questions) scored.push(scoreQuestion(await embedQuery(q.question), chunks));
  return { questions, scored, fileCount: files.length, chunkCount: chunks.length };
}
