import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { messages } from "@/config/messages";
import { answerQuestion, type ChatDeps } from "./pipeline";
import { loadHistory, saveTurn, searchDocuments } from "./store";

/**
 * Runs against the local Supabase stack (npm run test:integration), with the
 * users' own sessions so row level security applies. Embeddings and answers
 * are faked: nothing goes to Google. Users and documents are made up.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, noSession);
const created: string[] = [];
const FILE = `it-chat-${randomUUID().slice(0, 8)}.txt`;

/** A unit vector pointing along one axis: similarity 1 with itself, 0 with others. */
const axis = (i: number) => Array.from({ length: 768 }, (_, k) => (k === i ? 1 : 0));

async function staffSession(): Promise<{ id: string; db: SupabaseClient }> {
  const email = `it-chat-${randomUUID().slice(0, 8)}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  created.push(data.user.id);
  const db = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, noSession);
  const signIn = await db.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, db };
}

let alice: { id: string; db: SupabaseClient };
let bob: { id: string; db: SupabaseClient };

beforeAll(async () => {
  alice = await staffSession();
  bob = await staffSession();
  const { error } = await admin.from("documents").insert({
    file_name: FILE,
    uploaded_at: "2026-12-01T10:00:00Z",
    chunk_index: 0,
    content: "Made-up fact: parcels to Switzerland take 2 working days.",
    embedding: JSON.stringify(axis(7)),
  });
  if (error) throw error;
});

afterAll(async () => {
  await admin.from("documents").delete().eq("file_name", FILE);
  for (const id of created) await admin.auth.admin.deleteUser(id); // their chats go with them
});

describe("memory", () => {
  it("uses only the caller's own turns, even with the same conversation id", async () => {
    const conv = randomUUID();
    await saveTurn(alice.db, { conversationId: conv, question: "Alice's made-up question", answer: "A1", sources: [] });
    await saveTurn(bob.db, { conversationId: conv, question: "Bob's made-up question", answer: "B1", sources: [] });

    expect(await loadHistory(bob.db, bob.id, conv)).toEqual([{ question: "Bob's made-up question", answer: "B1" }]);
    // Asking for Alice's turns with Bob's session returns nothing (row level security).
    expect(await loadHistory(bob.db, alice.id, conv)).toEqual([]);
  });

  it("keeps the last 6 turns, oldest first", async () => {
    const conv = randomUUID();
    for (let i = 1; i <= 8; i++) await saveTurn(alice.db, { conversationId: conv, question: `q${i}`, answer: `a${i}`, sources: [] });
    expect((await loadHistory(alice.db, alice.id, conv)).map((t) => t.question)).toEqual(["q3", "q4", "q5", "q6", "q7", "q8"]);
  });

  it("a user can't save a turn as someone else", async () => {
    const { error } = await bob.db.from("chat_history").insert({ user_id: alice.id, conversation_id: randomUUID(), question: "x", answer: "y" });
    expect(error).not.toBeNull();
  });
});

describe("search and the whole pipeline", () => {
  const deps = (who: { id: string; db: SupabaseClient }): ChatDeps => ({
    embedQuery: async () => axis(7),
    search: (e) => searchDocuments(who.db, e),
    loadHistory: (c) => loadHistory(who.db, who.id, c),
    generate: vi.fn(async () => "Parcels to Switzerland take 2 working days."),
    save: (row) => saveTurn(who.db, row),
  });

  it("staff find the document, the answer cites it, and the turn is saved", async () => {
    const conv = randomUUID();
    const r = await answerQuestion({ conversationId: conv, question: "How long do parcels to Switzerland take?" }, deps(alice));
    expect(r.outcome).toBe("answered");
    expect(r.sources).toEqual([{ file_name: FILE, uploaded_at: expect.stringMatching(/^2026-12-01T10:00:00/) }]);
    const { data } = await alice.db.from("chat_history").select("question, answer, sources").eq("id", r.id).single();
    expect(data).toMatchObject({ question: "How long do parcels to Switzerland take?", answer: r.answer });
  });

  it("an unrelated question finds nothing and gets the exact reply", async () => {
    const d = deps(alice);
    d.embedQuery = async () => axis(300);
    const r = await answerQuestion({ conversationId: randomUUID(), question: "What colour is the shop logo?" }, d);
    expect(r).toMatchObject({ answer: messages.replies.notFound, sources: [], outcome: "not_found" });
    expect(d.generate).not.toHaveBeenCalled();
  });

  it("a card number is stored only as removed", async () => {
    const r = await answerQuestion({ conversationId: randomUUID(), question: "Paid with 4111 1111 1111 1111 yesterday" }, deps(bob));
    const { data } = await bob.db.from("chat_history").select("question").eq("id", r.id).single();
    expect(data!.question).toBe("Paid with [card number removed] yesterday");
  });

  it("a deleted document is never used or cited again", async () => {
    const before = await answerQuestion({ conversationId: randomUUID(), question: "How long do parcels take?" }, deps(alice));
    expect(before.sources.map((s) => s.file_name)).toContain(FILE);

    await admin.from("documents").delete().eq("file_name", FILE);
    const d = deps(alice);
    const after = await answerQuestion({ conversationId: randomUUID(), question: "How long do parcels take?" }, d);
    expect(after).toMatchObject({ answer: messages.replies.notFound, sources: [] });
    expect(d.generate).not.toHaveBeenCalled();
  });
});
