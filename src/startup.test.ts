import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

/**
 * Runs the real server startup (src/instrumentation-node.ts) in a separate
 * process, as Next.js does when the server starts. All values are made up.
 */
const madeUp = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "made-up-publishable",
  SUPABASE_SECRET_KEY: "made-up-secret",
  GOOGLE_CLOUD_PROJECT: "made-up-project",
  GOOGLE_CLOUD_LOCATION: "eu",
  SENTRY_DSN: "https://k@o1.ingest.de.sentry.io/1",
};

function start(env: Record<string, string>) {
  const result = spawnSync("npx", ["tsx", "src/instrumentation-node.ts"], {
    env: { PATH: process.env.PATH!, HOME: process.env.HOME!, ...madeUp, ...env } as unknown as NodeJS.ProcessEnv,
    encoding: "utf8",
    timeout: 60_000,
  });
  return { code: result.status, output: `${result.stdout}${result.stderr}` };
}

describe("server startup with fake AI (AI_FAKE=1)", () => {
  it.each(["test", "prod"])("refuses to start when APP_ENV=%s", (APP_ENV) => {
    const { code, output } = start({ APP_ENV, AI_FAKE: "1" });
    expect(code).toBe(1);
    expect(output).toContain(`AI_FAKE: is not allowed when APP_ENV=${APP_ENV}`);
    expect(output).not.toContain("made-up-secret");
  });

  it("starts locally, and warns that AI answers are fake", () => {
    const { code, output } = start({ APP_ENV: "local", AI_FAKE: "1" });
    expect(code).toBe(0);
    expect(output).toContain("ai.fake_mode.no_real_answers");
  });
}, 120_000);
