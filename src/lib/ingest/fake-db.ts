import type { SupabaseClient } from "@supabase/supabase-js";
import type { IngestJob } from "./jobs";

/**
 * Test helper: just enough of the Supabase client for the upload worker, in
 * memory. The real database rules are tested by pgTAP and the integration
 * tests; this one makes worker unit tests fast.
 */
export function fakeDb(job: Partial<IngestJob> & { bytes?: Uint8Array | null }) {
  const state = {
    job: {
      id: "5f0c4f8e-1111-4222-8333-944455556666",
      file_name: "made-up.txt",
      storage_path: "5f0c4f8e-aaaa-4bbb-8ccc-dddddddddddd.txt",
      status: "queued",
      attempt: 0,
      error_code: null,
      chunk_count: null,
      lease_until: null,
      created_by: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...job,
    } as IngestJob,
    file: job.bytes === undefined ? new Uint8Array() : job.bytes,
    stored: null as { content: string; embedding: number[] }[] | null,
    removed: [] as string[],
    failReplace: false,
  };

  const db = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === "claim_ingest_job") {
        const j = state.job;
        const attempt = args.p_attempt as number;
        // Same rule as the database's claim_ingest_job.
        const free = attempt >= 1 && (j.status === "queued" || (j.status === "retrying" && attempt > j.attempt));
        if (!free) return { data: [], error: null };
        Object.assign(j, { status: "processing", attempt, error_code: null, lease_until: new Date(Date.now() + 9e5).toISOString() });
        return { data: [{ ...j }], error: null };
      }
      if (name === "replace_document_for_job") {
        if (state.failReplace) return { data: null, error: { code: "08006", message: "made-up connection error" } };
        state.stored = args.p_chunks as typeof state.stored;
        return { data: state.stored!.length, error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    },
    storage: {
      from: () => ({
        download: async () =>
          state.file === null
            ? { data: null, error: { status: 400, message: "Object not found" } }
            : { data: new Blob([state.file as Uint8Array<ArrayBuffer>]), error: null },
        remove: async (paths: string[]) => {
          state.removed.push(...paths);
          state.file = null;
          return { data: paths.map((name) => ({ name })), error: null };
        },
      }),
    },
    from: () => ({
      update: (values: Partial<IngestJob>) => {
        const filters: [string, unknown][] = [];
        const builder = {
          eq(column: string, value: unknown) {
            filters.push([column, value]);
            return builder;
          },
          async select() {
            const matches = filters.every(([c, v]) => state.job[c as keyof IngestJob] === v);
            if (matches) Object.assign(state.job, values);
            return { data: matches ? [{ id: state.job.id }] : [], error: null };
          },
        };
        return builder;
      },
    }),
  };
  return { db: db as unknown as SupabaseClient, state };
}
