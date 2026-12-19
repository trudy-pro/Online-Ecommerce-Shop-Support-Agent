import { randomUUID } from "node:crypto";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { listConversations, loadConversation } from "@/lib/chat/store";
import { UUID } from "@/lib/ingest/requests";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ChatPanel } from "./chat-panel";

async function Chat({ searchParams }: { searchParams: PageProps<"/chat">["searchParams"] }) {
  const user = await requireUser();
  await connection();
  const m = messages.chat;
  const requested = (await searchParams).c;
  const conversationId = typeof requested === "string" && UUID.test(requested) ? requested : randomUUID();

  // The user's own session: row level security shows only their own chats.
  const db = await createSupabaseServerClient();
  const [conversations, turns] = await Promise.all([
    listConversations(db, user.id),
    loadConversation(db, user.id, conversationId),
  ]);

  return (
    <div className="grid gap-6 md:grid-cols-[14rem_1fr]">
      <aside className="flex flex-col gap-3" aria-label={m.conversations}>
        <Link href="/chat" className={`${ui.button} w-full`}>
          {m.newConversation}
        </Link>
        <h2 className={`${ui.label} mt-2 text-zinc-600 dark:text-zinc-400`}>{m.conversations}</h2>
        {conversations.length === 0 ? (
          <p className={ui.muted}>{m.noConversations}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {conversations.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/chat?c=${c.id}`}
                  aria-current={c.id === conversationId ? "page" : undefined}
                  className={`block truncate rounded-lg px-3 py-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 ${
                    c.id === conversationId ? "bg-zinc-100 font-medium dark:bg-zinc-800" : ""
                  }`}
                >
                  {c.title}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <section className={`${ui.card} flex min-h-[32rem] flex-col`}>
        <h1 className={ui.title}>{m.title}</h1>
        <p className={`mt-1 mb-4 ${ui.muted}`}>{m.intro}</p>
        <ChatPanel key={conversationId} conversationId={conversationId} initialTurns={turns} isNew={turns.length === 0} />
      </section>
    </div>
  );
}

export default function ChatPage(props: PageProps<"/chat">) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-6 py-10">
      <Suspense fallback={null}>
        <Chat searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
