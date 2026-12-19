import Link from "next/link";
import { messages } from "@/config/messages";
import { ui } from "./ui";

export function NoAccess() {
  return (
    <main className={ui.page}>
      <div className={ui.card}>
        <h1 className={ui.title}>{messages.errors.forbidden}</h1>
        <p className="mt-6">
          <Link href="/" className={ui.link}>
            {messages.nav.home}
          </Link>
        </p>
      </div>
    </main>
  );
}
