import "server-only";
import { messages } from "@/config/messages";
import { getServerEnv } from "@/lib/env";
import { uploadErrorMessage } from "./error-message";

/** JSON error reply with a code and the admin-facing message. */
export function uploadError(code: string, status: number, chunkCount?: number): Response {
  return Response.json({ error: code, message: uploadErrorMessage(code, chunkCount) }, { status });
}

/** Status for each permanent file problem. */
export const FILE_ERROR_STATUS: Record<string, number> = {
  file_empty: 400,
  file_too_large: 413,
  wrong_type: 415,
};

/** Whether each upload must be confirmed as made up: in Gemini API key mode, and always in the demo. */
export function madeUpConfirmationNeeded(): boolean {
  const env = getServerEnv();
  return env.AI_MODE === "gemini-api-key" || env.APP_ENV === "demo";
}

/** True when the upload must be refused because it wasn't confirmed as made up. */
export function madeUpRequired(madeUp: boolean | undefined): boolean {
  return madeUpConfirmationNeeded() && madeUp !== true;
}

export const notJson = (request: Request) =>
  !request.headers.get("content-type")?.startsWith("application/json")
    ? Response.json({ error: "unsupported_media_type", message: messages.errors.generic }, { status: 415 })
    : null;
