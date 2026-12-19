"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { CHAT, TIME_ZONE } from "@/config/assistant";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import type { Rating } from "@/lib/chat/store";
import { FeedbackButtons } from "./feedback-buttons";

type Source = { file_name: string; uploaded_at: string };
type Turn = { id: string; question: string; answer: string | null; sources: Source[]; rating?: Rating | null };

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: TIME_ZONE });

export function ChatPanel({
  conversationId,
  initialTurns,
  isNew,
}: {
  conversationId: string;
  initialTurns: Turn[];
  isNew: boolean;
}) {
  const m = messages.chat;
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>(initialTurns);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Block body on purpose: newer browsers return a promise from
  // scrollIntoView(), and React would treat a returned value as a cleanup.
  useEffect(() => {
    void endRef.current?.scrollIntoView({ block: "end" });
  }, [turns]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const question = String(new FormData(form).get("question") ?? "").trim();
    if (!question || busy) return;
    if (question.length > CHAT.maxQuestionChars) return setError(m.tooLong(CHAT.maxQuestionChars));

    setError(null);
    setBusy(true);
    const pendingId = `pending-${Date.now()}`;
    setTurns((t) => [...t, { id: pendingId, question, answer: null, sources: [] }]);
    form.reset();
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId, question }),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; answer?: string; sources?: Source[]; message?: string };
      if (!res.ok || !body.answer) {
        setTurns((t) => t.filter((x) => x.id !== pendingId));
        setError(body.message ?? m.failed);
        return;
      }
      setTurns((t) => t.map((x) => (x.id === pendingId ? { id: body.id!, question, answer: body.answer!, sources: body.sources ?? [] } : x)));
      // A new conversation gets its own address, and the list on the left updates.
      if (isNew) router.replace(`/chat?c=${conversationId}`, { scroll: false });
      else router.refresh();
    } catch {
      setTurns((t) => t.filter((x) => x.id !== pendingId));
      setError(m.failed);
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      formRef.current?.requestSubmit();
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <ol className="flex flex-1 flex-col gap-5" aria-label={m.conversations}>
        {turns.length === 0 && <li className={ui.muted}>{m.empty}</li>}
        {turns.map((t) => (
          <li key={t.id} className="flex flex-col gap-2" data-testid="chat-turn">
            <div className="self-end rounded-2xl bg-zinc-900 px-4 py-2 text-sm whitespace-pre-wrap text-white dark:bg-zinc-100 dark:text-zinc-900">
              <span className="sr-only">{m.you}: </span>
              {t.question}
            </div>
            <div className="max-w-[90%] rounded-2xl bg-zinc-100 px-4 py-3 text-sm dark:bg-zinc-800" data-testid="chat-answer">
              <span className="sr-only">{m.assistant}: </span>
              {t.answer === null ? (
                <span className="animate-pulse text-zinc-500">{m.sending}</span>
              ) : (
                <p className="whitespace-pre-wrap">{t.answer}</p>
              )}
              {t.sources.length > 0 && (
                <div className="mt-3 border-t border-zinc-200 pt-2 dark:border-zinc-700">
                  <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">{m.sources}</p>
                  <ul className="mt-1 flex flex-col gap-0.5 text-xs text-zinc-600 dark:text-zinc-400" aria-label={m.sources}>
                    {t.sources.map((s) => (
                      <li key={s.file_name}>
                        {s.file_name} · {dateFormat.format(new Date(s.uploaded_at))}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            {t.answer !== null && <FeedbackButtons chatHistoryId={t.id} initial={t.rating ?? null} />}
          </li>
        ))}
      </ol>
      <div ref={endRef} />

      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}
      <form ref={formRef} onSubmit={onSubmit} aria-label={m.formLabel} className="flex items-end gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <label className="flex-1">
          <span className="sr-only">{m.question}</span>
          <textarea
            name="question"
            rows={2}
            required
            maxLength={CHAT.maxQuestionChars}
            placeholder={m.placeholder}
            onKeyDown={onKeyDown}
            className={`${ui.input} resize-none`}
          />
        </label>
        <button type="submit" disabled={busy} className={ui.button}>
          {busy ? m.sending : m.send}
        </button>
      </form>
    </div>
  );
}
