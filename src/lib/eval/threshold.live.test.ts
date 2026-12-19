import { existsSync } from "node:fs";
import { loadEnvConfig } from "@next/env";
import { describe, expect, it } from "vitest";

/**
 * Opt-in guard for MATCH_THRESHOLD (plan PR 12):
 *   npm run test:live
 * Embeds the evaluation set for real (your eval/questions.json +
 * eval/documents/ if present, otherwise the committed made-up sample set) and
 * fails if, at the current MATCH_THRESHOLD, the hit rate or fallback accuracy
 * drop below these floors. Raise them when the threshold is agreed.
 */
const FLOORS = { hitRate: 0.9, fallbackAccuracy: 0.6 };

const live = process.env.RUN_LIVE_EVAL === "1";

describe.skipIf(!live)("live: threshold guard", () => {
  it("keeps hit rate and fallback accuracy above the floors at MATCH_THRESHOLD", { timeout: 180_000 }, async () => {
    const env_ = process.env as Record<string, string | undefined>;
    const nodeEnv = env_.NODE_ENV;
    env_.NODE_ENV = "development";
    loadEnvConfig(process.cwd(), true, { info: () => {}, error: () => {} }, true);
    env_.NODE_ENV = nodeEnv;
    const { MATCH_THRESHOLD, TOP_K } = await import("@/config/assistant");
    const { OWN_SET, SAMPLE_SET, runEval } = await import("./run");
    const { reportAt } = await import("./threshold");

    const set = existsSync(OWN_SET.questionsPath) && existsSync(OWN_SET.docsDir) ? OWN_SET : SAMPLE_SET;
    const data = await runEval(set);
    const r = reportAt(data.questions, data.scored, MATCH_THRESHOLD, TOP_K);
    // Numbers only in the failure message; run `npm run eval:threshold` for details.
    const summary = `hit rate ${r.hitRate}, fallback ${r.fallbackAccuracy}, failing ${r.failing.map((f) => f.index + 1).join(" ") || "none"}`;
    expect((r.hitRate ?? 1) >= FLOORS.hitRate, summary).toBe(true);
    expect((r.fallbackAccuracy ?? 1) >= FLOORS.fallbackAccuracy, summary).toBe(true);
  });
});
