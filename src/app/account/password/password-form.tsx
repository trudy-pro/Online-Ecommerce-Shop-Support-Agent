"use client";

import { useActionState } from "react";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { setPassword, type PasswordState } from "./actions";

export function PasswordForm({ minLength }: { minLength: number }) {
  const [state, action, pending] = useActionState<PasswordState, FormData>(setPassword, {});
  const m = messages.password;
  return (
    <form action={action} aria-label={m.title} className="flex flex-col gap-4">
      {state.error && (
        <p role="alert" className={ui.error}>
          {state.error}
        </p>
      )}
      <label className="flex flex-col gap-1">
        <span className={ui.label}>{m.newPassword}</span>
        <input name="password" type="password" autoComplete="new-password" required minLength={minLength} className={ui.input} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={ui.label}>{m.confirm}</span>
        <input name="confirm" type="password" autoComplete="new-password" required minLength={minLength} className={ui.input} />
      </label>
      <button type="submit" disabled={pending} className={ui.button}>
        {pending ? m.submitting : m.submit}
      </button>
    </form>
  );
}
