import Link from "next/link";
import { Suspense } from "react";
import { TIME_ZONE } from "@/config/assistant";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DeleteDocumentButton } from "./delete-button";

type DocumentFile = { file_name: string; uploaded_at: string; uploaded_by: string | null; chunk_count: number };

const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });

/** Email addresses of the uploaders, for showing on this admin page only. */
async function uploaderEmails(ids: string[]): Promise<Map<string, string>> {
  const emails = new Map<string, string>();
  if (ids.length === 0) return emails;
  const { data, error } = await createSupabaseAdminClient().auth.admin.listUsers({ page: 1, perPage: 200 });
  if (error) return emails; // the list still works, without names
  for (const u of data.users) if (u.email && ids.includes(u.id)) emails.set(u.id, u.email);
  return emails;
}

async function DocumentList() {
  const m = messages.documents;
  // The admin's own session: the view runs with their rights.
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("document_files")
    .select("file_name, uploaded_at, uploaded_by, chunk_count")
    .order("uploaded_at", { ascending: false });
  if (error) throw new Error(`list_documents_failed:${error.code ?? "unknown"}`);
  const files = (data ?? []) as DocumentFile[];

  if (files.length === 0) {
    return (
      <p className={ui.muted}>
        {m.empty}{" "}
        <Link href="/admin/upload" className={ui.link}>
          {m.uploadLink}
        </Link>
      </p>
    );
  }

  const emails = await uploaderEmails([...new Set(files.map((f) => f.uploaded_by).filter((id): id is string => !!id))]);
  return (
    <table className="w-full text-left text-sm" aria-label={m.listLabel}>
      <thead className="text-zinc-600 dark:text-zinc-400">
        <tr>
          <th className="py-2 font-medium">{m.fileName}</th>
          <th className="py-2 font-medium">{m.uploaded}</th>
          <th className="py-2 font-medium">{m.uploadedBy}</th>
          <th className="py-2 text-right font-medium">{m.parts}</th>
          <th className="py-2 text-right font-medium">
            <span className="sr-only">{m.actions}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {files.map((f) => (
          <tr key={f.file_name} className="border-t border-zinc-200 align-top dark:border-zinc-800">
            <td className="py-2 pr-4 break-all">{f.file_name}</td>
            <td className="py-2 pr-4 whitespace-nowrap">{dateFormat.format(new Date(f.uploaded_at))}</td>
            <td className="py-2 pr-4 break-all">{(f.uploaded_by && emails.get(f.uploaded_by)) || m.unknownUploader}</td>
            <td className="py-2 pr-4 text-right">{f.chunk_count}</td>
            <td className="py-2 text-right">
              <DeleteDocumentButton fileName={f.file_name} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

async function DocumentsAdmin() {
  await requireAdmin();
  const m = messages.documents;
  return (
    <section className={ui.card}>
      <h1 className={ui.title}>{m.title}</h1>
      <p className={`mt-1 mb-6 ${ui.muted}`}>{m.intro}</p>
      <DocumentList />
    </section>
  );
}

export default function DocumentsPage() {
  return (
    <main className={ui.widePage}>
      <Suspense fallback={null}>
        <DocumentsAdmin />
      </Suspense>
    </main>
  );
}
