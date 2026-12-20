import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { DEMO_SETTINGS, MAX_UPLOAD_BYTES } from "@/config/assistant";
import { checkDemoDeployment, expectedDemoLimits, hasDemoLimits, type DeploymentReport } from "./check";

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
  missing_grants: [],
  anon_grants: [],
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
        missing_grants: ["service_role INSERT on public.ingest_jobs"],
        anon_grants: ["public.zz_forgotten()"],
      },
    );
    for (const part of ["APP_ENV", "Fake AI", "APP_URL", "sign-up", "documents", "paused: purge-chat-history", "missing: purge-rate-limit-events", "Rate limits", "retention", "private", "10 MB", "service_role INSERT on public.ingest_jobs", "Anonymous visitors can use: public.zz_forgotten()"]) {
      expect(problems.join("\n")).toContain(part);
    }
  });

  it("fails safe on a database without the role-grants migration (the hosted demo before the fix)", () => {
    const { missing_grants: _m, anon_grants: _a, ...old } = good;
    expect(checkDemoDeployment(env, { disable_signup: true }, old)).toEqual([
      "Database rights can't be checked: the role-grants migration is missing (run supabase db push).",
    ]);
  });

  it("accepts the limits as Postgres really sends them (jsonb puts \"max\" before \"bucket\")", () => {
    // Exactly what the hosted demo's deployment_report() returned on 2026-12-20.
    const fromPostgres = JSON.parse(
      '[{"max":10,"bucket":"chat","window_seconds":60},{"max":50,"bucket":"chat","window_seconds":86400},{"max":5,"bucket":"upload","window_seconds":86400}]',
    );
    expect(checkDemoDeployment(env, { disable_signup: true }, { ...good, rate_limits: fromPostgres })).toEqual([]);
    expect(hasDemoLimits([...fromPostgres].reverse())).toBe(true);
  });

  it.each([
    ["a different upload limit", [{ bucket: "chat", max: 10, window_seconds: 60 }, { bucket: "chat", max: 50, window_seconds: 86_400 }, { bucket: "upload", max: 5, window_seconds: 3_600 }]],
    ["a missing rule", [{ bucket: "chat", max: 10, window_seconds: 60 }, { bucket: "upload", max: 5, window_seconds: 86_400 }]],
    ["an extra rule", [...expectedDemoLimits(), { bucket: "upload", max: 20, window_seconds: 3_600 }]],
    ["the normal (non-demo) limits", [{ bucket: "chat", max: 20, window_seconds: 60 }, { bucket: "chat", max: 300, window_seconds: 86_400 }, { bucket: "upload", max: 20, window_seconds: 3_600 }]],
  ])("still catches %s", (_name, rows) => {
    expect(hasDemoLimits(rows)).toBe(false);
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

describe("docs/deploy-demo.md", () => {
  it("states the same demo limits and retention as DEMO_SETTINGS", async () => {
    const doc = await readFile("docs/deploy-demo.md", "utf8");
    const { chat, upload } = DEMO_SETTINGS.rateLimits;
    expect(chat.map((r) => r.windowSeconds)).toEqual([60, 86_400]);
    expect(upload.map((r) => r.windowSeconds)).toEqual([86_400]);
    expect(doc).toContain(`chat ${chat[0].max}/minute and ${chat[1].max}/day, uploads ${upload[0].max}/day`);
    expect(doc).toContain(`${chat[1].max} questions and ${upload[0].max} uploads a day`);
    expect(doc).toContain(`| Chat retention | ${DEMO_SETTINGS.chatRetentionDays} days |`);
    expect(doc).not.toMatch(/uploads \d+\/hour/);
  });

  it("asks for the Vercel address only after the Vercel project exists", async () => {
    const doc = await readFile("docs/deploy-demo.md", "utf8");
    const steps = doc.slice(doc.indexOf("## Steps for you"), doc.indexOf("## What could cost money"));
    const created = steps.indexOf("**Read the address:**");
    expect(created).toBeGreaterThan(0);
    for (const use of ["**Set the addresses:**", "**Add `APP_URL`:**"]) expect(steps.indexOf(use)).toBeGreaterThan(created);
  });
});
