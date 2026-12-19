import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RateLimitBucket } from "@/config/assistant";
import { messages } from "@/config/messages";

/**
 * Per-person limits, checked by the database (check_rate_limit) with the
 * signed-in user's own session, so one user's count can never be used up by
 * another. An allowed call is counted straight away; a refused one isn't.
 */
export async function checkRateLimit(
  db: SupabaseClient,
  bucket: RateLimitBucket,
): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> {
  const { data, error } = await db.rpc("check_rate_limit", { p_bucket: bucket });
  if (error) throw new Error(`rate_limit_check_failed:${error.code ?? "unknown"}`);
  const wait = Number(data);
  return wait > 0 ? { allowed: false, retryAfterSeconds: wait } : { allowed: true };
}

/** 429 with Retry-After and a friendly message saying when to try again. */
export function rateLimitedResponse(bucket: RateLimitBucket, retryAfterSeconds: number): Response {
  const message = messages.rateLimit[bucket](messages.rateLimit.wait(retryAfterSeconds));
  return Response.json(
    { error: "rate_limited", message, retryAfterSeconds },
    { status: 429, headers: { "retry-after": String(retryAfterSeconds) } },
  );
}
