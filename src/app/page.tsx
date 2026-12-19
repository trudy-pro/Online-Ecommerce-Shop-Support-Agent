import Link from "next/link";
import { Suspense } from "react";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";

async function Home() {
  const user = await requireUser();
  const m = messages.home;
  return (
    <div className={ui.card}>
      <h1 className={ui.title}>{m.title}</h1>
      <p className={`mt-2 ${ui.muted}`}>{m.intro}</p>
      <p className="mt-6">
        <Link href="/chat" className={ui.button}>
          {m.chatLink}
        </Link>
      </p>
      {user.isAdmin && (
        <p className="mt-6">
          <Link href="/admin/users" className={ui.link}>
            {m.adminLink}
          </Link>
        </p>
      )}
    </div>
  );
}

export default function HomePage() {
  return (
    <main className={ui.widePage}>
      <Suspense fallback={null}>
        <Home />
      </Suspense>
    </main>
  );
}
