"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";

type Status =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent" }
  /** Link mode (local and demo only): the one-time link to pass on, shown once. */
  | { kind: "link"; link: string; copied: boolean }
  | { kind: "error"; message: string };

export function InviteForm() {
  const m = messages.users;
  const router = useRouter();
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setStatus({ kind: "sending" });
    try {
      const res = await fetch("/api/admin/invite", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: data.get("email"), admin: data.get("admin") === "on" }),
      });
      if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as { link?: string };
        form.reset();
        setStatus(body.link ? { kind: "link", link: body.link, copied: false } : { kind: "sent" });
        router.refresh();
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setStatus({ kind: "error", message: body.message ?? messages.errors.generic });
    } catch {
      setStatus({ kind: "error", message: messages.errors.generic });
    }
  }

  return (
    <form onSubmit={onSubmit} aria-label={m.formLabel} className="flex flex-col gap-4">
      {status.kind === "error" && (
        <p role="alert" className={ui.error}>
          {status.message}
        </p>
      )}
      {status.kind === "sent" && (
        <p role="status" className={ui.success}>
          {m.sent}
        </p>
      )}
      {status.kind === "link" && (
        <div role="status" className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          <p className="font-medium">{m.linkCreated}</p>
          <label className="flex flex-col gap-1">
            <span className={ui.label}>{m.linkLabel}</span>
            <input readOnly value={status.link} onFocus={(e) => e.currentTarget.select()} className={`${ui.input} font-mono text-xs`} />
          </label>
          <p className="text-xs">{m.linkHint}</p>
          <button
            type="button"
            className={`${ui.button} self-start`}
            onClick={async () => {
              await navigator.clipboard.writeText(status.link).catch(() => undefined);
              setStatus({ ...status, copied: true });
            }}
          >
            {status.copied ? m.copied : m.copy}
          </button>
        </div>
      )}
      <label className="flex flex-col gap-1">
        <span className={ui.label}>{m.email}</span>
        <input name="email" type="email" required autoComplete="off" className={ui.input} />
      </label>
      <label className="flex items-start gap-2">
        <input name="admin" type="checkbox" className="mt-1" />
        <span>
          <span className={ui.label}>{m.makeAdmin}</span>
          <span className={`block ${ui.muted}`}>{m.makeAdminHint}</span>
        </span>
      </label>
      <button type="submit" disabled={status.kind === "sending"} className={`${ui.button} self-start`}>
        {status.kind === "sending" ? m.submitting : m.submit}
      </button>
    </form>
  );
}
