import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { DEMO_SETTINGS, MAX_UPLOAD_BYTES } from "@/config/assistant";
import { checkDemoDeployment, expectedDemoLimits, type DeploymentReport } from "./check";

const env = { APP_ENV: "demo", AI_MODE: "gemini-api-key", APP_URL: "https://support-demo.example.com" } as const;
const good: DeploymentReport = {
  rls_disabled: [],
  cron_jobs: [
    { name: "purge-chat-history", schedule: "27 3 * * *", active: true },
    { name: "purge-rate-limit-events", schedule: "17 3 * * *", active: true },
  ],
  rate_limits: expectedDemoLimits(),
  chat_retention_days: DEMO_SETTINGS.chatRetentionDays,
  uploads_bucket: { public: false, file_size_limit: MAX_UPLOAD_BYTES, allowed_mime_types: ["text/plain"] },
};

describe("checkDemoDeployment", () => {
  it("passes a correctly set up demo", () => {
    expect(checkDemoDeployment(env, { disable_signup: true }, good)).toEqual([]);
  });

  it("catches each thing that can be wrong", () => {
    const problems = checkDemoDeployment(
      { APP_ENV: "prod", AI_MODE: "fake", APP_URL: "http://x.example.com" },
      { disable_signup: false },
      {
        rls_disabled: ["documents"],
        cron_jobs: [{ name: "purge-chat-history", schedule: "27 3 * * *", active: false }],
        rate_limits: [{ bucket: "chat", max: 20, window_seconds: 60 }],
        chat_retention_days: 30,
        uploads_bucket: { public: true, file_size_limit: null, allowed_mime_types: null },
      },
    );
    for (const part of ["APP_ENV", "Fake AI", "APP_URL", "sign-up", "documents", "paused: purge-chat-history", "missing: purge-rate-limit-events", "Rate limits", "retention", "private", "10 MB"]) {
      expect(problems.join("\n")).toContain(part);
    }
  });

  it("treats a missing sign-up setting as on (fails safe)", () => {
    expect(checkDemoDeployment(env, {}, good)).toHaveLength(1);
  });
});

describe("demo settings SQL", () => {
  it("sets exactly DEMO_SETTINGS (limits and retention)", async () => {
    const sql = await readFile("supabase/demo/demo-settings.sql", "utf8");
    const rows = [...sql.matchAll(/\('(\w+)',\s*(\d+),\s*(\d+)\)/g)]
      .map(([, bucket, max, w]) => ({ bucket, max: Number(max), window_seconds: Number(w) }))
      .sort((a, b) => a.bucket.localeCompare(b.bucket) || a.window_seconds - b.window_seconds);
    expect(rows).toEqual(expectedDemoLimits());
    expect(sql).toContain(`chat_retention_days = ${DEMO_SETTINGS.chatRetentionDays};`);
  });

  it("is lower than the normal limits", async () => {
    const { RATE_LIMITS } = await import("@/config/assistant");
    for (const [bucket, rules] of Object.entries(DEMO_SETTINGS.rateLimits)) {
      rules.forEach((r, i) => expect(r.max).toBeLessThan(RATE_LIMITS[bucket as keyof typeof RATE_LIMITS][i].max));
    }
  });
});
