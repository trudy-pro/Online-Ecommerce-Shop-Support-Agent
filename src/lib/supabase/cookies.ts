import type { CookieOptionsWithName } from "@supabase/ssr";

/**
 * Session cookies: not readable from page scripts (httpOnly), sent only over
 * HTTPS outside local, and not sent on cross-site requests other than plain
 * links (sameSite lax). The app never needs the session in the browser: every
 * Supabase call happens on the server.
 */
export function sessionCookieOptions(appEnv: string): CookieOptionsWithName {
  return { path: "/", httpOnly: true, secure: appEnv !== "local", sameSite: "lax" };
}
