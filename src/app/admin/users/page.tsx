import { Suspense } from "react";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { isAdminUser } from "@/lib/auth/user";
import { requireAdmin } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { InviteForm } from "./invite-form";

async function UserList() {
  const m = messages.users;
  const { data, error } = await createSupabaseAdminClient().auth.admin.listUsers({ page: 1, perPage: 200 });
  if (error) throw new Error(`list_users_failed:${error.code ?? "unknown"}`);
  const users = [...data.users].sort((a, b) => (a.email ?? "").localeCompare(b.email ?? ""));
  if (users.length === 0) return <p className={ui.muted}>{m.empty}</p>;
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-zinc-600 dark:text-zinc-400">
        <tr>
          <th className="py-2 font-medium">{m.email}</th>
          <th className="py-2 font-medium">{m.role}</th>
          <th className="py-2 font-medium">{m.status}</th>
        </tr>
      </thead>
      <tbody>
        {users.map((u) => (
          <tr key={u.id} className="border-t border-zinc-200 dark:border-zinc-800">
            <td className="py-2 pr-4 break-all">{u.email}</td>
            <td className="py-2 pr-4">{isAdminUser(u) ? m.roleAdmin : m.roleStaff}</td>
            <td className="py-2">{u.last_sign_in_at ? m.statusActive : m.statusInvited}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

async function UsersAdmin() {
  await requireAdmin();
  const m = messages.users;
  return (
    <>
      <section className={ui.card}>
        <h1 className={ui.title}>{m.title}</h1>
        <p className={`mt-1 mb-6 ${ui.muted}`}>{m.intro}</p>
        <InviteForm />
      </section>
      <section className={ui.card}>
        <h2 className={`${ui.subtitle} mb-4`}>{m.listTitle}</h2>
        <UserList />
      </section>
    </>
  );
}

export default function UsersPage() {
  return (
    <main className={ui.widePage}>
      <Suspense fallback={null}>
        <UsersAdmin />
      </Suspense>
    </main>
  );
}
