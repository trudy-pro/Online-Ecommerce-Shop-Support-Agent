import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { RATE_LIMITS } from "@/config/assistant";
import { messages } from "@/config/messages";
import { checkRateLimit, rateLimitedResponse } from "./rate-limit";

const db = (result: { data: unknown; error: unknown }) => ({ rpc: vi.fn().mockResolvedValue(result) }) as never;

describe("checkRateLimit", () => {
  it("0 means allowed; a positive number is the wait in seconds", async () => {
    expect(await checkRateLimit(db({ data: 0, error: null }), "chat")).toEqual({ allowed: true });
    expect(await checkRateLimit(db({ data: 37, error: null }), "chat")).toEqual({ allowed: false, retryAfterSeconds: 37 });
  });

  it("a database error is thrown as a code, never silently allowed", async () => {
    await expect(checkRateLimit(db({ data: null, error: { code: "08006" } }), "upload")).rejects.toThrow("rate_limit_check_failed:08006");
  });
});

describe("rateLimitedResponse", () => {
  it("is a 429 with Retry-After", async () => {
    const res = rateLimitedResponse("chat", 3 * 3600);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("10800");
    expect(await res.json()).toMatchObject({ error: "rate_limited", message: "You've asked a lot of questions in a short time. Please try again in about 3 hours." });
  });

  it.each([
    [30, "in about a minute"],
    [60, "in about a minute"],
    [600, "in 10 minutes"],
    [3300, "in about an hour"],
    [3599, "in about an hour"],
    [3600, "in about an hour"],
    [50_400, "in about 14 hours"],
  ])("%i seconds reads as %s", (s, text) => expect(messages.rateLimit.wait(s)).toBe(text));
});

describe("limits in the app match the database", () => {
  it("RATE_LIMITS equals the rules seeded by the migration", () => {
    const dir = join(process.cwd(), "supabase", "migrations");
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .join("\n");
    const block = /insert into public\.rate_limit_rules[^;]*;/i.exec(sql)![0];
    const fromDb = [...block.matchAll(/\('(\w+)',\s*(\d+),\s*(\d+)\)/g)]
      .map(([, bucket, max, w]) => `${bucket}:${max}/${w}`)
      .sort();
    const fromApp = Object.entries(RATE_LIMITS)
      .flatMap(([bucket, rules]) => rules.map((r) => `${bucket}:${r.max}/${r.windowSeconds}`))
      .sort();
    expect(fromDb).toEqual(fromApp);
  });
});
