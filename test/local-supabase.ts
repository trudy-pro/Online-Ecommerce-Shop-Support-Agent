import { execFileSync } from "node:child_process";

export type LocalSupabase = { apiUrl: string; publishableKey: string; secretKey: string; mailpitUrl: string };

/**
 * Reads the local Supabase stack's URLs and keys from `supabase status`, so
 * tests never need keys in the repo. Returns null if the stack isn't running.
 */
export function readLocalSupabase(): LocalSupabase | null {
  try {
    const out = execFileSync("npx", ["supabase", "status", "-o", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 60_000,
    });
    const s = JSON.parse(out.slice(out.indexOf("{"))) as Record<string, string>;
    if (!s.API_URL || !s.PUBLISHABLE_KEY || !s.SECRET_KEY) return null;
    return {
      apiUrl: s.API_URL,
      publishableKey: s.PUBLISHABLE_KEY,
      secretKey: s.SECRET_KEY,
      mailpitUrl: s.MAILPIT_URL ?? "http://127.0.0.1:54324",
    };
  } catch {
    return null;
  }
}
