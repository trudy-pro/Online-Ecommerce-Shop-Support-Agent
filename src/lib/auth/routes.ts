/**
 * Which paths anyone may open without signing in. Everything else needs a
 * session: pages redirect to /login, API routes answer 401.
 * This is only the first gate (in the proxy). Every page and handler checks
 * the user again itself.
 */
const PUBLIC_PATHS = new Set([
  "/login",
  "/auth/confirm",
  "/auth/invalid-link",
  // Called by Vercel Cron, not a person: the route checks CRON_SECRET itself.
  "/api/internal/cleanup-uploads",
]);

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname);
}

export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/** Supabase session cookies are named sb-<project>-auth-token(.0, .1, …). */
export function hasSessionCookie(cookieNames: string[]): boolean {
  return cookieNames.some((name) => /^sb-.+-auth-token(\.\d+)?$/.test(name));
}

/** Admin-only pages. The proxy answers 403 for non-admins before rendering. */
export function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}
