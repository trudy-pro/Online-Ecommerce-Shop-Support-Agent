"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";

type State = { kind: "idle" } | { kind: "confirming" } | { kind: "deleting" } | { kind: "error"; message: string };

/** Delete with a confirmation step: the first click only asks. */
export function DeleteDocumentButton({ fileName }: { fileName: string }) {
  const m = messages.documents;
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "idle" });

  async function remove() {
    setState({ kind: "deleting" });
    try {
      const res = await fetch("/api/admin/documents/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fileName }),
      });
      if (res.ok) {
        router.refresh();
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setState({ kind: "error", message: body.message ?? m.failed });
    } catch {
      setState({ kind: "error", message: m.failed });
    }
  }

  if (state.kind === "idle" || state.kind === "error") {
    return (
      <div className="flex flex-col items-end gap-2">
        <button type="button" onClick={() => setState({ kind: "confirming" })} className={`${ui.link} text-red-700 dark:text-red-300`}>
          {m.delete}
        </button>
        {state.kind === "error" && (
          <p role="alert" className={ui.error}>
            {state.message}
          </p>
        )}
      </div>
    );
  }

  return (
    <div role="group" aria-label={m.confirmQuestion(fileName)} className="flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-left dark:border-red-900 dark:bg-red-950">
      <p className="text-sm font-medium text-red-900 dark:text-red-100">{m.confirmQuestion(fileName)}</p>
      <p className="text-xs text-red-800 dark:text-red-200">{m.confirmHint}</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={remove}
          disabled={state.kind === "deleting"}
          className="inline-flex items-center justify-center rounded-lg bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-600 disabled:opacity-60"
        >
          {state.kind === "deleting" ? m.deleting : m.confirm}
        </button>
        <button type="button" onClick={() => setState({ kind: "idle" })} disabled={state.kind === "deleting"} className={ui.link}>
          {m.cancel}
        </button>
      </div>
    </div>
  );
}
