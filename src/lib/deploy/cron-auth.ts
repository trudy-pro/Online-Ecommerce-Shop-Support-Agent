import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`. Compares in constant
 * time (hashing first, so different lengths don't leak through timing either).
 * With no secret configured, nothing is accepted.
 */
export function isCronRequest(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || !authorization?.startsWith("Bearer ")) return false;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(authorization.slice("Bearer ".length)), digest(secret));
}
