import { describe, expect, it } from "vitest";
import { EnvError, parseEnv } from "./env";

const base = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  SUPABASE_SECRET_KEY: "sb_secret_test",
  GOOGLE_CLOUD_PROJECT: "support-assistant-local",
  GOOGLE_CLOUD_LOCATION: "eu",
};

function problems(raw: Record<string, string | undefined>): string[] {
  try {
    parseEnv(raw);
  } catch (e) {
    if (e instanceof EnvError) return e.problems;
    throw e;
  }
  return [];
}

describe("parseEnv", () => {
  it("accepts a local env without a Sentry DSN", () => {
    const env = parseEnv({ ...base, APP_ENV: "local" });
    expect(env.APP_ENV).toBe("local");
    expect(env.SENTRY_DSN).toBeUndefined();
  });

  it("defaults APP_ENV to local", () => {
    expect(parseEnv(base).APP_ENV).toBe("local");
  });

  it("treats an empty SENTRY_DSN as not set locally", () => {
    expect(parseEnv({ ...base, SENTRY_DSN: "" }).SENTRY_DSN).toBeUndefined();
  });

  it.each(["test", "prod"])("requires SENTRY_DSN when APP_ENV=%s", (appEnv) => {
    expect(problems({ ...base, APP_ENV: appEnv })).toEqual([
      `SENTRY_DSN: is required when APP_ENV=${appEnv}`,
    ]);
    expect(problems({ ...base, APP_ENV: appEnv, SENTRY_DSN: "  " })).toHaveLength(1);
  });

  it("accepts prod with a Sentry DSN", () => {
    const env = parseEnv({
      ...base,
      APP_ENV: "prod",
      SENTRY_DSN: "https://key@o1.ingest.de.sentry.io/1",
    });
    expect(env.SENTRY_DSN).toBe("https://key@o1.ingest.de.sentry.io/1");
  });

  it("rejects a malformed SENTRY_DSN", () => {
    expect(problems({ ...base, SENTRY_DSN: "not a url" })[0]).toMatch(/^SENTRY_DSN:/);
  });

  it.each(["SUPABASE_SECRET_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_URL"])(
    "fails when %s is missing",
    (key) => {
      const raw: Record<string, string | undefined> = { ...base };
      delete raw[key];
      expect(problems(raw).some((p) => p.startsWith(`${key}:`))).toBe(true);
    },
  );

  it("fails when a Supabase key is blank", () => {
    expect(problems({ ...base, SUPABASE_SECRET_KEY: "   " })).toEqual([
      "SUPABASE_SECRET_KEY: is required",
    ]);
  });

  it("rejects an unknown APP_ENV", () => {
    expect(problems({ ...base, APP_ENV: "staging" })[0]).toMatch(/^APP_ENV:/);
  });

  it("never puts secret values in the error message", () => {
    const secret = "sb_secret_DO_NOT_LEAK";
    try {
      parseEnv({ ...base, SUPABASE_SECRET_KEY: secret, APP_ENV: "prod" });
      expect.unreachable();
    } catch (e) {
      expect(String((e as Error).message)).not.toContain(secret);
    }
  });

  it("defaults the answer model", () => {
    expect(parseEnv(base).GEMINI_ANSWER_MODEL).toBe("gemini-3.5-flash-lite");
  });

  describe("Vertex location", () => {
    it("accepts the EU multi-region", () => {
      const env = parseEnv(base);
      expect(env.GOOGLE_CLOUD_LOCATION).toBe("eu");
      expect(env.AI_MODE).toBe("vertex");
    });

    it.each(["global", "europe-west6", "europe-west4", "us", "EU"])("rejects %s", (location) => {
      expect(problems({ ...base, GOOGLE_CLOUD_LOCATION: location })).toEqual([
        'GOOGLE_CLOUD_LOCATION: must be "eu" (EU multi-region); "global" and single regions are not allowed',
      ]);
    });

    it("rejects a missing location (the SDK would silently use global)", () => {
      const raw: Record<string, string | undefined> = { ...base };
      delete raw.GOOGLE_CLOUD_LOCATION;
      expect(problems(raw)[0]).toMatch(/^GOOGLE_CLOUD_LOCATION: must be "eu"/);
    });

    it("requires a project in Vertex mode", () => {
      const raw: Record<string, string | undefined> = { ...base };
      delete raw.GOOGLE_CLOUD_PROJECT;
      expect(problems(raw)).toEqual(["GOOGLE_CLOUD_PROJECT: is required"]);
    });
  });

  describe("Gemini API key (local only)", () => {
    const keyOnly = {
      NEXT_PUBLIC_SUPABASE_URL: base.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: base.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      SUPABASE_SECRET_KEY: base.SUPABASE_SECRET_KEY,
      GEMINI_API_KEY: "local-dev-key",
    };

    it("is allowed locally without Vertex settings", () => {
      const env = parseEnv({ ...keyOnly, APP_ENV: "local" });
      expect(env.AI_MODE).toBe("gemini-api-key");
      expect(env.GEMINI_ANSWER_MODEL).toBe("gemini-3.5-flash-lite");
    });

    it.each(["test", "prod"])("is refused when APP_ENV=%s, even with Vertex set", (appEnv) => {
      expect(
        problems({ ...base, ...keyOnly, APP_ENV: appEnv, SENTRY_DSN: "https://k@o1.ingest.de.sentry.io/1" }),
      ).toEqual([`GEMINI_API_KEY: is not allowed when APP_ENV=${appEnv}; use Vertex AI`]);
    });

    it("an empty key means Vertex mode", () => {
      expect(parseEnv({ ...base, GEMINI_API_KEY: "" }).AI_MODE).toBe("vertex");
    });

    it("never puts the key in the error message", () => {
      try {
        parseEnv({ ...base, GEMINI_API_KEY: "AIza_DO_NOT_LEAK", APP_ENV: "prod" });
        expect.unreachable();
      } catch (e) {
        expect(String((e as Error).message)).not.toContain("AIza_DO_NOT_LEAK");
      }
    });
  });
});

describe("AI_FAKE (made-up vectors, local tests only)", () => {
  it("is accepted locally, without Google settings, and sets AI_MODE to fake", () => {
    const env = parseEnv({ ...base, GOOGLE_CLOUD_PROJECT: undefined, GOOGLE_CLOUD_LOCATION: undefined, AI_FAKE: "1" });
    expect(env.AI_MODE).toBe("fake");
  });

  it.each(["test", "prod"])("is refused when APP_ENV=%s", (APP_ENV) => {
    expect(problems({ ...base, APP_ENV, SENTRY_DSN: "https://k@o1.ingest.de.sentry.io/1", AI_FAKE: "1" })).toContainEqual(
      expect.stringMatching(/^AI_FAKE: is not allowed/),
    );
  });

  it("accepts only the value 1", () => {
    expect(problems({ ...base, AI_FAKE: "yes" })).toContainEqual(expect.stringMatching(/^AI_FAKE/));
  });
});

describe("parseEnv: demo (Vercel Hobby, made-up data only)", () => {
  const demo = {
    NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnop.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SUPABASE_SECRET_KEY: "sb_secret_test",
    APP_ENV: "demo",
    APP_URL: "https://support-demo.example.com",
    CRON_SECRET: "x".repeat(32),
    GEMINI_API_KEY: "made-up-key",
  };

  it("accepts a Gemini API key, no Sentry DSN and link invites", () => {
    const env = parseEnv({ ...demo, INVITE_DELIVERY: "link" });
    expect(env).toMatchObject({ APP_ENV: "demo", AI_MODE: "gemini-api-key", INVITE_DELIVERY: "link" });
    expect(env.SENTRY_DSN).toBeUndefined();
  });

  it("refuses fake AI", () => {
    expect(problems({ ...demo, AI_FAKE: "1" })).toContain("AI_FAKE: is not allowed when APP_ENV=demo");
  });

  it("needs an https app address, an https Supabase address and a long cron secret", () => {
    expect(problems({ ...demo, APP_URL: undefined })).toEqual(["APP_URL: must be an https:// address when APP_ENV=demo"]);
    expect(problems({ ...demo, APP_URL: "http://support-demo.example.com" })).toHaveLength(1);
    expect(problems({ ...demo, CRON_SECRET: "short" })).toEqual(["CRON_SECRET: must be at least 32 characters when APP_ENV=demo"]);
    expect(problems({ ...demo, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" })).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL: must be https:// when APP_ENV=demo",
    ]);
  });

  it("without a key, follows the Vertex rules (eu only)", () => {
    expect(problems({ ...demo, GEMINI_API_KEY: undefined, GOOGLE_CLOUD_PROJECT: "p", GOOGLE_CLOUD_LOCATION: "global" })[0]).toMatch(
      /^GOOGLE_CLOUD_LOCATION:/,
    );
  });
});

describe("parseEnv: test and prod rules are unchanged by the demo", () => {
  const prod = { ...base, SENTRY_DSN: "https://key@o1.ingest.de.sentry.io/1" };
  it.each(["test", "prod"])("%s still refuses a Gemini API key, fake AI and link invites", (appEnv) => {
    expect(problems({ ...prod, APP_ENV: appEnv, GEMINI_API_KEY: "k" })).toEqual([
      `GEMINI_API_KEY: is not allowed when APP_ENV=${appEnv}; use Vertex AI`,
    ]);
    expect(problems({ ...prod, APP_ENV: appEnv, AI_FAKE: "1" })).toEqual([`AI_FAKE: is not allowed when APP_ENV=${appEnv}`]);
    expect(problems({ ...prod, APP_ENV: appEnv, INVITE_DELIVERY: "link" })).toEqual([
      `INVITE_DELIVERY: "link" is not allowed when APP_ENV=${appEnv}`,
    ]);
  });
  it("invites by email by default", () => {
    expect(parseEnv(base).INVITE_DELIVERY).toBe("email");
  });
});
