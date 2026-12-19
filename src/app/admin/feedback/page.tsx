import { Suspense } from "react";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { RATINGS, type Rating } from "@/lib/chat/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const WEEKS = 12;
const weekFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

type Row = { week: string; rating: Rating; total: number };

async function FeedbackTable() {
  const m = messages.feedback;
  // Counts only, from a function that checks for an admin itself.
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("feedback_weekly", { p_weeks: WEEKS });
  if (error) throw new Error(`feedback_weekly_failed:${error.code ?? "unknown"}`);
  const rows = (data ?? []) as Row[];
  if (rows.length === 0) return <p className={ui.muted}>{m.empty}</p>;

  const weeks = new Map<string, Record<Rating, number>>();
  for (const r of rows) {
    const counts = weeks.get(r.week) ?? { used: 0, edited: 0, wrong: 0 };
    counts[r.rating] = r.total;
    weeks.set(r.week, counts);
  }

  return (
    <table className="w-full text-left text-sm" aria-label={m.tableLabel}>
      <thead className="text-zinc-600 dark:text-zinc-400">
        <tr>
          <th className="py-2 font-medium">{m.week}</th>
          {RATINGS.map((r) => (
            <th key={r} className="py-2 text-right font-medium">
              {m[r]}
            </th>
          ))}
          <th className="py-2 text-right font-medium">{m.total}</th>
        </tr>
      </thead>
      <tbody>
        {[...weeks.entries()].map(([week, counts]) => {
          const total = counts.used + counts.edited + counts.wrong;
          return (
            <tr key={week} className="border-t border-zinc-200 dark:border-zinc-800">
              <td className="py-2 pr-4">{weekFormat.format(new Date(`${week}T00:00:00Z`))}</td>
              <td className="py-2 text-right">{counts.used}</td>
              <td className="py-2 text-right">{counts.edited}</td>
              <td className="py-2 text-right">
                {counts.wrong}
                <span className={`ml-1 ${ui.muted}`}>({Math.round((counts.wrong / total) * 100)}%)</span>
              </td>
              <td className="py-2 text-right font-medium">{total}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

async function FeedbackAdmin() {
  await requireAdmin();
  const m = messages.feedback;
  return (
    <section className={ui.card}>
      <h1 className={ui.title}>{m.title}</h1>
      <p className={`mt-1 mb-6 ${ui.muted}`}>{m.intro}</p>
      <FeedbackTable />
    </section>
  );
}

export default function FeedbackPage() {
  return (
    <main className={ui.widePage}>
      <Suspense fallback={null}>
        <FeedbackAdmin />
      </Suspense>
    </main>
  );
}
