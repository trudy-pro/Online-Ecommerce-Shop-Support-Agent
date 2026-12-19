import { z } from "zod";

/**
 * Threshold evaluation (plan PR 12): pure scoring and metrics, no AI calls.
 * Matching mirrors match_documents in the database: keep chunks with
 * similarity >= threshold, order by similarity, take the top K.
 */

/** One evaluation question. `expected_file: null` means the right reply is "Not in the knowledge base". */
export const evalQuestionsSchema = z
  .array(
    z
      .object({
        question: z.string().trim().min(1).max(2000),
        expected_file: z.string().trim().min(1).nullable(),
      })
      .strict(),
  )
  .min(1)
  .max(200);
export type EvalQuestion = z.infer<typeof evalQuestionsSchema>[number];

export type EvalChunk = { fileName: string; embedding: number[] };
export type Scored = { fileName: string; similarity: number };

/** Sweep range from the plan: 0.30 to 0.90 in steps of 0.025. */
export const SWEEP = { from: 0.3, to: 0.9, step: 0.025 } as const;

export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) throw new Error("vector_length_mismatch");
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) throw new Error("zero_vector");
  return dot / Math.sqrt(na * nb);
}

/** Every chunk's similarity to the question, best first. */
export function scoreQuestion(query: number[], chunks: EvalChunk[]): Scored[] {
  return chunks
    .map((c) => ({ fileName: c.fileName, similarity: cosine(query, c.embedding) }))
    .sort((x, y) => y.similarity - x.similarity);
}

/** The chunks the chat would use at this threshold (same rule as match_documents). */
export function matchesAt(scored: Scored[], threshold: number, topK: number): Scored[] {
  return scored.filter((s) => s.similarity >= threshold).slice(0, topK);
}

export type Outcome =
  /** Answerable, and the expected file is among the matches. */
  | "hit"
  /** Answerable, but nothing matched: the chat would say "Not in the knowledge base". */
  | "missed_fallback"
  /** Answerable, but only other files matched. */
  | "wrong_file"
  /** Not answerable, and nothing matched: the right fixed reply. */
  | "fallback_ok"
  /** Not answerable, but something matched: the model would be asked anyway. */
  | "false_match";

export function outcomeAt(q: EvalQuestion, scored: Scored[], threshold: number, topK: number): Outcome {
  const matches = matchesAt(scored, threshold, topK);
  if (q.expected_file === null) return matches.length === 0 ? "fallback_ok" : "false_match";
  if (matches.some((m) => m.fileName === q.expected_file)) return "hit";
  return matches.length === 0 ? "missed_fallback" : "wrong_file";
}

export type ThresholdReport = {
  threshold: number;
  hits: number;
  answerable: number;
  /** Share of answerable questions whose expected file is in the top K above the threshold; null if there are none. */
  hitRate: number | null;
  fallbacksOk: number;
  unanswerable: number;
  /** Share of "not in the knowledge base" questions with no match; null if there are none. */
  fallbackAccuracy: number | null;
  /** Share of all questions handled right. */
  accuracy: number;
  /** Indexes into the question list, with what went wrong. */
  failing: { index: number; outcome: Exclude<Outcome, "hit" | "fallback_ok"> }[];
};

/** Thresholds from `from` to `to` inclusive, without floating-point drift. */
export function thresholds(range: SweepRange = SWEEP): number[] {
  const n = Math.round((range.to - range.from) / range.step);
  return Array.from({ length: n + 1 }, (_, i) => Math.round((range.from + i * range.step) * 1000) / 1000);
}

export function reportAt(questions: EvalQuestion[], scored: Scored[][], threshold: number, topK: number): ThresholdReport {
  if (questions.length !== scored.length) throw new Error("question_count_mismatch");
  let hits = 0;
  let fallbacksOk = 0;
  const failing: ThresholdReport["failing"] = [];
  questions.forEach((q, index) => {
    const outcome = outcomeAt(q, scored[index], threshold, topK);
    if (outcome === "hit") hits++;
    else if (outcome === "fallback_ok") fallbacksOk++;
    else failing.push({ index, outcome });
  });
  const answerable = questions.filter((q) => q.expected_file !== null).length;
  const unanswerable = questions.length - answerable;
  return {
    threshold,
    hits,
    answerable,
    hitRate: answerable ? hits / answerable : null,
    fallbacksOk,
    unanswerable,
    fallbackAccuracy: unanswerable ? fallbacksOk / unanswerable : null,
    accuracy: (hits + fallbacksOk) / questions.length,
    failing,
  };
}

export type SweepRange = { from: number; to: number; step: number };

export function sweep(questions: EvalQuestion[], scored: Scored[][], topK: number, range: SweepRange = SWEEP): ThresholdReport[] {
  return thresholds(range).map((t) => reportAt(questions, scored, t, topK));
}

/**
 * A starting point for the discussion, not a decision: the best accuracy,
 * and among equally good thresholds the middle one, which leaves the most
 * room either side.
 */
export function suggest(reports: ThresholdReport[]): ThresholdReport {
  if (reports.length === 0) throw new Error("no_reports");
  const best = Math.max(...reports.map((r) => r.accuracy));
  const tied = reports.filter((r) => r.accuracy === best);
  return tied[Math.floor((tied.length - 1) / 2)];
}

/** Per question: the best similarity of the expected file, and of any other file. */
export function closestScores(q: EvalQuestion, scored: Scored[]): { expected: number | null; other: number | null } {
  const expected = q.expected_file === null ? null : (scored.find((s) => s.fileName === q.expected_file)?.similarity ?? null);
  const other = scored.find((s) => s.fileName !== q.expected_file)?.similarity ?? null;
  return { expected, other };
}

const pct = (v: number | null) => (v === null ? "  n/a" : `${(v * 100).toFixed(0).padStart(4)}%`);
const num = (v: number | null) => (v === null ? "   -  " : v.toFixed(3).padStart(6));

/** Plain-text report for the terminal. Question text is made up and printed only by this local script. */
export function formatReport(
  questions: EvalQuestion[],
  scored: Scored[][],
  reports: ThresholdReport[],
  current: number,
): string {
  const out: string[] = [];
  out.push("Per question (best similarity of the expected file / of any other file):");
  questions.forEach((q, i) => {
    const c = closestScores(q, scored[i]);
    const label = q.expected_file ?? "(not in the knowledge base)";
    out.push(`  ${String(i + 1).padStart(2)}. ${num(c.expected)} / ${num(c.other)}  ${label}  ${q.question.slice(0, 70)}`);
  });
  out.push("");
  out.push("Threshold  Hit rate  Fallback  Overall  Failing questions");
  for (const r of reports) {
    const mark = Math.abs(r.threshold - current) < 1e-9 ? " <- current" : "";
    const failing = r.failing.map((f) => `${f.index + 1}${f.outcome === "false_match" ? "!" : f.outcome === "wrong_file" ? "?" : ""}`).join(" ");
    out.push(`  ${r.threshold.toFixed(3)}     ${pct(r.hitRate)}     ${pct(r.fallbackAccuracy)}    ${pct(r.accuracy)}   ${failing || "-"}${mark}`);
  }
  out.push("");
  out.push("Failing: N = expected file not matched (or nothing matched), N? = only other files matched, N! = matched when it should say not found.");
  const s = suggest(reports);
  out.push(`Suggested starting point: ${s.threshold.toFixed(3)} (overall ${pct(s.accuracy).trim()}). Current MATCH_THRESHOLD: ${current}.`);
  return out.join("\n");
}
