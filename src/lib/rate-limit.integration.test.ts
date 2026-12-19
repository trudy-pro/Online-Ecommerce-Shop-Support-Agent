import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";
import { checkRateLimit } from "./rate-limit";

/**
 * Against the local Supabase stack, with real user sessions. Users are made
 * up; their events are deleted with them.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, noSession);
const created: string[] = [];

async function session(): Promise<{ id: string; db: SupabaseClient; email: string; password: string }> {
  const email = `it-limit-${randomUUID().slice(0, 8)}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  created.push(data.user.id);
  const db = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, noSession);
  const signIn = await db.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, db, email, password };
}

afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

describe("rate limits in the database", () => {
  it("30 questions at once from several connections: exactly 20 allowed (no race)", async () => {
    const user = await session();
    // Five separate signed-in clients, like requests on different server instances.
    const clients = [user.db];
    for (let i = 0; i < 4; i++) {
      const c = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, noSession);
      await c.auth.signInWithPassword({ email: user.email, password: user.password });
      clients.push(c);
    }
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => checkRateLimit(clients[i % clients.length], "chat")));
    expect(results.filter((r) => r.allowed)).toHaveLength(20);
    expect(results.filter((r) => !r.allowed).every((r) => !r.allowed && r.retryAfterSeconds > 0 && r.retryAfterSeconds <= 60)).toBe(true);
    const { count } = await admin.from("rate_limit_events").select("*", { count: "exact", head: true }).eq("user_id", user.id);
    expect(count).toBe(20);
  });

  it("people are counted separately", async () => {
    const a = await session();
    const b = await session();
    for (let i = 0; i < 20; i++) await checkRateLimit(a.db, "chat");
    expect((await checkRateLimit(a.db, "chat")).allowed).toBe(false);
    expect((await checkRateLimit(b.db, "chat")).allowed).toBe(true);
  });

  it("users can't read or add to anyone's events directly", async () => {
    const a = await session();
    expect((await a.db.from("rate_limit_events").select("*")).error).not.toBeNull();
    expect((await a.db.from("rate_limit_events").insert({ user_id: a.id, bucket: "chat" })).error).not.toBeNull();
  });
});
