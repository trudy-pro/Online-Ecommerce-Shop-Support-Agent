"use client";

import { useActionState } from "react";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { signIn, type SignInState } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<SignInState, FormData>(signIn, {});
  const m = messages.login;
  return (
    <form action={action} aria-label={m.title} className="flex flex-col gap-4">
      {state.error && (
        <p role="alert" className={ui.error}>
          {state.error}
        </p>
      )}
      <label className="flex flex-col gap-1">
        <span className={ui.label}>{m.email}</span>
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
          defaultValue={state.email}
          className={ui.input}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className={ui.label}>{m.password}</span>
        <input name="password" type="password" autoComplete="current-password" required className={ui.input} />
      </label>
      <button type="submit" disabled={pending} className={ui.button}>
        {pending ? m.submitting : m.submit}
      </button>
    </form>
  );
}
