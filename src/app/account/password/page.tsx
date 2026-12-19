import { Suspense } from "react";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { PasswordForm } from "./password-form";

async function PasswordCard() {
  await requireUser();
  const m = messages.password;
  return (
    <div className={ui.card}>
      <h1 className={ui.title}>{m.title}</h1>
      <p className={`mt-1 mb-6 ${ui.muted}`}>{m.intro}</p>
      <PasswordForm minLength={MIN_PASSWORD_LENGTH} />
    </div>
  );
}

export default function PasswordPage() {
  return (
    <main className={ui.page}>
      <Suspense fallback={null}>
        <PasswordCard />
      </Suspense>
    </main>
  );
}
