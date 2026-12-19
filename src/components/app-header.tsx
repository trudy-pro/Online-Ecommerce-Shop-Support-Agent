import Link from "next/link";
import { signOut } from "@/app/actions";
import { messages } from "@/config/messages";
import { getCurrentUser } from "@/lib/auth/session";
import { ui } from "./ui";

/** Top bar with the signed-in user and sign-out. Empty when signed out. */
export async function AppHeader() {
  const user = await getCurrentUser();
  if (!user) return null;
  const m = messages.nav;
  return (
    <header className="border-b border-zinc-200 dark:border-zinc-800">
      <nav className="mx-auto flex w-full max-w-3xl items-center gap-6 px-6 py-3 text-sm">
        <Link href="/" className="font-semibold">
          {messages.appName}
        </Link>
        <Link href="/chat" className="hover:underline">
          {m.chat}
        </Link>
        {user.isAdmin && (
          <>
            <Link href="/admin/upload" className="hover:underline">
              {m.upload}
            </Link>
            <Link href="/admin/documents" className="hover:underline">
              {m.documents}
            </Link>
            <Link href="/admin/feedback" className="hover:underline">
              {m.feedback}
            </Link>
            <Link href="/admin/users" className="hover:underline">
              {m.users}
            </Link>
          </>
        )}
        <span className="ml-auto truncate text-zinc-600 dark:text-zinc-400" data-testid="signed-in-as">
          {m.signedInAs} {user.email}
        </span>
        <form action={signOut}>
          <button type="submit" className={ui.link}>
            {m.signOut}
          </button>
        </form>
      </nav>
    </header>
  );
}
