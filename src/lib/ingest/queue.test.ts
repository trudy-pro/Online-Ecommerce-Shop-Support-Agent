import { describe, expect, it } from "vitest";
import { DEMO_INGEST, INGEST, VERCEL_MAX_DURATION_S } from "@/config/assistant";
import { ingestTiming } from "./queue";

describe("upload timing", () => {
  it("in the demo, all attempts and waits fit in one Vercel Hobby function call, with margin", () => {
    const t = ingestTiming("demo");
    const worst = INGEST.maxAttempts * t.budgetMs + t.delaysMs.slice(0, INGEST.maxAttempts - 1).reduce((a, b) => a + b, 0);
    expect(worst + DEMO_INGEST.marginMs).toBeLessThanOrEqual(VERCEL_MAX_DURATION_S * 1000);
    expect(t.delaysMs).toHaveLength(INGEST.maxAttempts - 1);
  });

  it("keeps the longer local budget elsewhere", () => {
    expect(ingestTiming("local")).toEqual({ budgetMs: INGEST.workerBudgetMs, delaysMs: INGEST.localRetryDelaysMs });
  });

  it("the upload route asks Vercel for exactly the Hobby limit", async () => {
    const { readFile } = await import("node:fs/promises");
    const src = await readFile("src/app/api/ingest/route.ts", "utf8");
    expect(src).toContain(`export const maxDuration = ${VERCEL_MAX_DURATION_S};`);
  });
});
