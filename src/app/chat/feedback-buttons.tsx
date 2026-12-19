"use client";

import { useState } from "react";
import { messages } from "@/config/messages";
import type { Rating } from "@/lib/chat/store";

const RATINGS: Rating[] = ["used", "edited", "wrong"];

/** Used / Edited / Wrong under an answer. The choice can be changed at any time. */
export function FeedbackButtons({ chatHistoryId, initial }: { chatHistoryId: string; initial: Rating | null }) {
  const m = messages.feedback;
  const [rating, setRating] = useState<Rating | null>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  async function choose(next: Rating) {
    if (saving || next === rating) return;
    const previous = rating;
    setRating(next);
    setSaving(true);
    setError(false);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chatHistoryId, rating: next }),
      });
      if (!res.ok) throw new Error("feedback");
    } catch {
      setRating(previous);
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label={m.groupLabel} className="flex gap-1">
        {RATINGS.map((r) => (
          <button
            key={r}
            type="button"
            title={m.hint[r]}
            aria-pressed={rating === r}
            disabled={saving}
            onClick={() => choose(r)}
            className={`rounded-full border px-3 py-0.5 text-xs font-medium transition-colors disabled:opacity-60 ${
              rating === r
                ? r === "wrong"
                  ? "border-red-700 bg-red-700 text-white"
                  : "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                : "border-zinc-300 text-zinc-700 hover:bg-zinc-200 dark:border-zinc-600 dark:text-zinc-300 dark:hover:bg-zinc-700"
            }`}
          >
            {m[r]}
          </button>
        ))}
      </div>
      {error && (
        <span role="alert" className="text-xs text-red-700 dark:text-red-300">
          {m.failed}
        </span>
      )}
    </div>
  );
}
