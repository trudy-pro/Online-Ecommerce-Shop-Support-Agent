"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { ACCEPTED_FILE_TYPES, MAX_UPLOAD_BYTES } from "@/config/assistant";
import { messages } from "@/config/messages";
import { ui } from "@/components/ui";
import { uploadErrorMessage } from "@/lib/ingest/error-message";
import { fileKindFromName } from "@/lib/ingest/file-kind";

// False in the server HTML, true once React runs in the browser. Until then a
// click would submit the form natively and lose the file, so the button waits.
const noSubscribe = () => () => {};
function useHydrated() {
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}

type Phase =
  | { kind: "idle" }
  | { kind: "uploading"; percent: number }
  | { kind: "checking" }
  | { kind: "job"; status: "queued" | "processing" | "retrying"; attempt: number }
  | { kind: "done"; chunkCount: number }
  | { kind: "error"; message: string };

type JobStatus = {
  status: "queued" | "processing" | "retrying" | "done" | "failed";
  attempt: number;
  chunkCount: number | null;
  message: string | null;
};

const POLL_MS = 1500;
const ACCEPT = Object.keys(ACCEPTED_FILE_TYPES).map((ext) => `.${ext}`).join(",");

/** Uploads straight to storage with a one-time URL, reporting progress. */
function putFile(url: string, file: File, contentType: string, onProgress: (percent: number) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", contentType);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => reject(new Error("upload_failed"));
    xhr.send(file);
  });
}

async function postJson(url: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

export function UploadForm({ requireMadeUp }: { requireMadeUp: boolean }) {
  const m = messages.upload;
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [jobId, setJobId] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Poll the job until it is done or failed.
  useEffect(() => {
    if (!jobId) return;
    let stopped = false;
    let failures = 0;
    async function poll() {
      while (!stopped) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if (stopped) return;
        try {
          const res = await fetch(`/api/ingest/${jobId}`, { cache: "no-store" });
          if (!res.ok) throw new Error("status");
          failures = 0;
          const job = (await res.json()) as JobStatus;
          if (job.status === "done") {
            setPhase({ kind: "done", chunkCount: job.chunkCount ?? 0 });
          } else if (job.status === "failed") {
            setPhase({ kind: "error", message: job.message ?? uploadErrorMessage("unexpected") });
          } else {
            setPhase({ kind: "job", status: job.status, attempt: job.attempt });
            continue;
          }
          setJobId(null);
          router.refresh();
          return;
        } catch {
          if (++failures >= 5) {
            setPhase({ kind: "error", message: m.errors.status_failed });
            setJobId(null);
            return;
          }
        }
      }
    }
    void poll();
    return () => {
      stopped = true;
    };
  }, [jobId, router, m.errors.status_failed]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get("file");
    const madeUp = data.get("madeUp") === "on";
    const fail = (code: string) => setPhase({ kind: "error", message: uploadErrorMessage(code) });

    // Convenience checks only: the server checks everything again.
    if (!(file instanceof File) || file.size === 0 && file.name === "") return fail("no_file");
    if (requireMadeUp && !madeUp) return fail("not_made_up");
    const kind = fileKindFromName(file.name);
    if (!kind) return fail("wrong_type");
    if (file.size === 0) return fail("file_empty");
    if (file.size > MAX_UPLOAD_BYTES) return fail("file_too_large");

    try {
      setPhase({ kind: "uploading", percent: 0 });
      const sign = await postJson("/api/upload/sign", { fileName: file.name, size: file.size, madeUp });
      if (sign.status !== 200) return setPhase({ kind: "error", message: String(sign.json.message ?? m.errors.unexpected) });

      const stored = await putFile(String(sign.json.signedUrl), file, ACCEPTED_FILE_TYPES[kind], (percent) =>
        setPhase({ kind: "uploading", percent }),
      );
      if (stored === 413) return fail("file_too_large");
      if (stored === 415 || stored === 400) return fail("wrong_type");
      if (stored < 200 || stored >= 300) return fail("upload_failed");

      setPhase({ kind: "checking" });
      const ingest = await postJson("/api/ingest", { path: sign.json.path, fileName: file.name, madeUp });
      if (ingest.status !== 202) return setPhase({ kind: "error", message: String(ingest.json.message ?? m.errors.unexpected) });
      setPhase({ kind: "job", status: "queued", attempt: 0 });
      setJobId(String(ingest.json.jobId));
      router.refresh();
    } catch {
      fail("upload_failed");
    }
  }

  const busy = phase.kind === "uploading" || phase.kind === "checking" || phase.kind === "job";
  const finished = phase.kind === "done" || phase.kind === "error";
  const hydrated = useHydrated();

  return (
    <form ref={formRef} onSubmit={onSubmit} aria-label={m.formLabel} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className={ui.label}>{m.file}</span>
        <input
          name="file"
          type="file"
          accept={ACCEPT}
          required
          disabled={busy}
          onChange={() => finished && setPhase({ kind: "idle" })}
          className="text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-100 file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-zinc-200 dark:file:bg-zinc-800"
        />
      </label>
      {requireMadeUp && (
        <label className="flex items-start gap-2">
          <input name="madeUp" type="checkbox" className="mt-1" disabled={busy} />
          <span>
            <span className={ui.label}>{m.madeUp}</span>
            <span className={`block ${ui.muted}`}>{m.madeUpHint}</span>
          </span>
        </label>
      )}
      <button type="submit" disabled={busy || !hydrated} className={`${ui.button} self-start`}>
        {m.submit}
      </button>
      <Progress phase={phase} />
    </form>
  );
}

function Progress({ phase }: { phase: Phase }) {
  const s = messages.upload.status;
  switch (phase.kind) {
    case "idle":
      return null;
    case "error":
      return (
        <p role="alert" className={ui.error}>
          <span className="font-medium">{s.failed}</span> {phase.message}
        </p>
      );
    case "done":
      return (
        <p role="status" className={ui.success}>
          {s.done(phase.chunkCount)}
        </p>
      );
  }
  const percent = phase.kind === "uploading" ? phase.percent : null;
  const text =
    phase.kind === "uploading"
      ? s.uploading(phase.percent)
      : phase.kind === "checking"
        ? s.checking
        : phase.status === "retrying"
          ? s.retrying(phase.attempt)
          : s[phase.status];
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-2">
      <p className={`text-sm ${phase.kind === "job" && phase.status === "retrying" ? "text-amber-800 dark:text-amber-300" : ""}`}>
        {text}
      </p>
      <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
        {percent !== null ? (
          <div className="h-full rounded-full bg-zinc-900 transition-all dark:bg-zinc-100" style={{ width: `${percent}%` }} />
        ) : (
          <div className="h-full w-1/3 animate-pulse rounded-full bg-zinc-500" />
        )}
      </div>
    </div>
  );
}
