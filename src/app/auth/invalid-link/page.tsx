import Link from "next/link";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";

export default function InvalidLinkPage() {
  const m = messages.invite;
  return (
    <main className={ui.page}>
      <div className={ui.card}>
        <h1 className={ui.title}>{m.linkInvalidTitle}</h1>
        <p className={`mt-2 ${ui.muted}`}>{m.linkInvalid}</p>
        <p className="mt-6">
          <Link href="/login" className={ui.link}>
            {m.backToSignIn}
          </Link>
        </p>
      </div>
    </main>
  );
}
