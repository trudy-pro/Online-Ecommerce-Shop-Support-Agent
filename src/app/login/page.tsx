import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { LoginForm } from "./login-form";

// No sign-up link: accounts exist only by invite (docs/plan.md, PR 4).
export default function LoginPage() {
  const m = messages.login;
  return (
    <main className={ui.page}>
      <div className={ui.card}>
        <h1 className={ui.title}>{m.title}</h1>
        <p className={`mt-1 mb-6 ${ui.muted}`}>{m.intro}</p>
        <LoginForm />
      </div>
      <p className={`text-center ${ui.muted}`}>{m.noAccount}</p>
    </main>
  );
}
