import { describe, expect, it } from "vitest";
import {
  closestScores,
  cosine,
  evalQuestionsSchema,
  formatReport,
  matchesAt,
  outcomeAt,
  reportAt,
  scoreQuestion,
  suggest,
  sweep,
  thresholds,
  type EvalQuestion,
  type Scored,
} from "./threshold";

// Synthetic set: similarities are given directly, so the metrics are checked
// without any AI call. File names and questions are made up.
const s = (fileName: string, similarity: number): Scored => ({ fileName, similarity });
const Q: EvalQuestion[] = [
  { question: "Made-up delivery question", expected_file: "delivery.txt" },
  { question: "Made-up returns question", expected_file: "returns.docx" },
  { question: "Made-up e-book question", expected_file: "ebooks.pptx" },
  { question: "Made-up off-topic question", expected_file: null },
  { question: "Another made-up off-topic question", expected_file: null },
];
const SCORED: Scored[][] = [
  [s("delivery.txt", 0.8), s("returns.docx", 0.55)],
  [s("returns.docx", 0.7), s("delivery.txt", 0.65)],
  [s("delivery.txt", 0.72), s("ebooks.pptx", 0.66)],
  [s("delivery.txt", 0.62)],
  [s("returns.docx", 0.5)],
];

describe("cosine and scoring", () => {
  it("gives 1 for the same direction, 0 for orthogonal, -1 for opposite", () => {
    expect(cosine([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosine([1, 0], [-1, 0])).toBeCloseTo(-1);
  });
  it("refuses vectors of different lengths and zero vectors", () => {
    expect(() => cosine([1], [1, 2])).toThrow("vector_length_mismatch");
    expect(() => cosine([0, 0], [1, 2])).toThrow("zero_vector");
  });
  it("orders chunks best first", () => {
    const out = scoreQuestion([1, 0], [
      { fileName: "far.txt", embedding: [0, 1] },
      { fileName: "near.txt", embedding: [1, 0.1] },
    ]);
    expect(out.map((x) => x.fileName)).toEqual(["near.txt", "far.txt"]);
  });
});

describe("matching follows match_documents", () => {
  const scored = [s("a", 0.9), s("b", 0.8), s("c", 0.7), s("d", 0.6)];
  it("keeps similarity >= threshold (inclusive), then the top K", () => {
    expect(matchesAt(scored, 0.7, 5).map((x) => x.fileName)).toEqual(["a", "b", "c"]);
    expect(matchesAt(scored, 0.5, 2).map((x) => x.fileName)).toEqual(["a", "b"]);
    expect(matchesAt(scored, 0.95, 5)).toEqual([]);
  });
  it("names each outcome", () => {
    expect(outcomeAt(Q[0], SCORED[0], 0.6, 5)).toBe("hit");
    expect(outcomeAt(Q[0], SCORED[0], 0.85, 5)).toBe("missed_fallback");
    expect(outcomeAt(Q[2], SCORED[2], 0.7, 5)).toBe("wrong_file");
    expect(outcomeAt(Q[2], SCORED[2], 0.6, 1)).toBe("wrong_file"); // the expected file is only 2nd
    expect(outcomeAt(Q[3], SCORED[3], 0.6, 5)).toBe("false_match");
    expect(outcomeAt(Q[3], SCORED[3], 0.65, 5)).toBe("fallback_ok");
  });
});

describe("metrics on a synthetic set", () => {
  it("counts hit rate, fallback accuracy, overall and failing questions", () => {
    const r = reportAt(Q, SCORED, 0.6, 5);
    expect(r).toMatchObject({ hits: 3, answerable: 3, hitRate: 1, fallbacksOk: 1, unanswerable: 2, fallbackAccuracy: 0.5, accuracy: 0.8 });
    expect(r.failing).toEqual([{ index: 3, outcome: "false_match" }]);

    const high = reportAt(Q, SCORED, 0.7, 5);
    expect(high).toMatchObject({ hits: 2, hitRate: 2 / 3, fallbacksOk: 2, fallbackAccuracy: 1, accuracy: 0.8 });
    expect(high.failing).toEqual([{ index: 2, outcome: "wrong_file" }]);
  });
  it("reports n/a rates when a kind of question is missing", () => {
    expect(reportAt([Q[0]], [SCORED[0]], 0.6, 5)).toMatchObject({ hitRate: 1, fallbackAccuracy: null });
    expect(reportAt([Q[3]], [SCORED[3]], 0.6, 5)).toMatchObject({ hitRate: null, fallbackAccuracy: 0 });
  });
  it("refuses mismatched lists", () => {
    expect(() => reportAt(Q, SCORED.slice(1), 0.6, 5)).toThrow("question_count_mismatch");
  });
});

describe("sweep and suggestion", () => {
  it("sweeps 0.30 to 0.90 in steps of 0.025, exactly", () => {
    const t = thresholds();
    expect(t).toHaveLength(25);
    expect(t[0]).toBe(0.3);
    expect(t.at(-1)).toBe(0.9);
    expect(t).toContain(0.625);
  });
  it("suggests the middle of the best thresholds", () => {
    const reports = sweep(Q, SCORED, 5, { from: 0.6, to: 0.7, step: 0.025 });
    // 0.625 and 0.65 handle everything; 0.6 lets the off-topic question match, 0.675+ loses the e-book file.
    expect(reports.map((r) => r.accuracy)).toEqual([0.8, 1, 1, 0.8, 0.8]);
    expect(suggest(reports).threshold).toBe(0.625);
    expect(() => suggest([])).toThrow("no_reports");
  });
  it("shows the closest expected and other similarities", () => {
    expect(closestScores(Q[1], SCORED[1])).toEqual({ expected: 0.7, other: 0.65 });
    expect(closestScores(Q[3], SCORED[3])).toEqual({ expected: null, other: 0.62 });
  });
  it("prints a table that marks the current threshold and the suggestion", () => {
    const text = formatReport(Q, SCORED, sweep(Q, SCORED, 5, { from: 0.6, to: 0.65, step: 0.025 }), 0.6);
    expect(text).toMatch(/0\.600 .* 4! <- current/);
    expect(text).toContain("Suggested starting point: 0.625");
  });
});

describe("question file format", () => {
  it("accepts questions with a file or null", () => {
    expect(evalQuestionsSchema.safeParse(Q).success).toBe(true);
  });
  it.each([
    [[]],
    [[{ question: "", expected_file: null }]],
    [[{ question: "Made-up?" }]],
    [[{ question: "Made-up?", expected_file: null, extra: 1 }]],
    [{ question: "Made-up?", expected_file: null }],
  ])("refuses %j", (raw) => {
    expect(evalQuestionsSchema.safeParse(raw).success).toBe(false);
  });
});
