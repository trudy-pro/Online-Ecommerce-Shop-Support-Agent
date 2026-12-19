import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHAT, MATCH_THRESHOLD, TOP_K } from "@/config/assistant";
import type { Source } from "./answer";
import type { MatchedChunk, Turn } from "./prompt";

/**
 * Database steps of the chat, always with the signed-in user's own session:
 * row level security decides what they can search and which chats they see.
 * Errors carry codes only.
 */

export async function searchDocuments(db: SupabaseClient, embedding: number[]): Promise<MatchedChunk[]> {
  const { data, error } = await db.rpc("match_documents", {
    query_embedding: JSON.stringify(embedding),
    match_threshold: MATCH_THRESHOLD,
    match_count: TOP_K,
  });
  if (error) throw new Error(`match_documents_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as MatchedChunk[];
}

/** The last CHAT.historyTurns turns of one of the user's own conversations, oldest first. */
export async function loadHistory(db: SupabaseClient, userId: string, conversationId: string): Promise<Turn[]> {
  const { data, error } = await db
    .from("chat_history")
    .select("question, answer")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(CHAT.historyTurns);
  if (error) throw new Error(`chat_history_read_failed:${error.code ?? "unknown"}`);
  return ((data ?? []) as Turn[]).reverse();
}

export async function saveTurn(
  db: SupabaseClient,
  row: { conversationId: string; question: string; answer: string; sources: Source[] },
): Promise<string> {
  const { data, error } = await db
    .from("chat_history")
    .insert({ conversation_id: row.conversationId, question: row.question, answer: row.answer, sources: row.sources })
    .select("id")
    .single();
  if (error || !data) throw new Error(`chat_history_write_failed:${error?.code ?? "unknown"}`);
  return data.id as string;
}

export type ConversationSummary = { id: string; title: string; lastAt: string };

/** The user's recent conversations, newest first, titled by their first question. */
export async function listConversations(db: SupabaseClient, userId: string, limit = 30): Promise<ConversationSummary[]> {
  const { data, error } = await db
    .from("chat_history")
    .select("conversation_id, question, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(`chat_history_read_failed:${error.code ?? "unknown"}`);
  const byId = new Map<string, ConversationSummary>();
  for (const row of data ?? []) {
    const existing = byId.get(row.conversation_id);
    // Rows come newest first, so the last one seen is the first question.
    if (existing) existing.title = row.question;
    else byId.set(row.conversation_id, { id: row.conversation_id, title: row.question, lastAt: row.created_at });
  }
  return [...byId.values()].slice(0, limit);
}

export type StoredTurn = { id: string; question: string; answer: string; sources: Source[]; created_at: string };

export async function loadConversation(db: SupabaseClient, userId: string, conversationId: string): Promise<StoredTurn[]> {
  const { data, error } = await db
    .from("chat_history")
    .select("id, question, answer, sources, created_at")
    .eq("user_id", userId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`chat_history_read_failed:${error.code ?? "unknown"}`);
  return (data ?? []) as StoredTurn[];
}
