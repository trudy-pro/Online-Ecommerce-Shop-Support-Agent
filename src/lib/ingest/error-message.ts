import { messages } from "@/config/messages";

/** The admin-facing message for an upload error code. Unknown codes get the generic one. */
export function uploadErrorMessage(code: string | null | undefined, chunkCount?: number | null): string {
  const m = messages.upload.errors;
  if (code === "too_many_chunks") return m.too_many_chunks(chunkCount ?? 0);
  const text = code && Object.hasOwn(m, code) ? m[code as keyof typeof m] : m.unexpected;
  return typeof text === "string" ? text : m.unexpected;
}
