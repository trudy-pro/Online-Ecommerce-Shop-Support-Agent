import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { messages } from "@/config/messages";
import { hasSessionCookie, isAdminPath, isApiPath, isPublicPath } from "@/lib/auth/routes";
import { isAdminUser } from "@/lib/auth/user";
import { getServerEnv } from "@/lib/env";
import { sessionCookieOptions } from "@/lib/supabase/cookies";

/**
 * Runs before every page and API request:
 * 1. refreshes the Supabase session cookie when the token is close to expiry;
 * 2. sends visitors who aren't signed in to /login (pages) or answers 401 (API);
 * 3. answers 403 to non-admins on /admin/* pages, with a real 403 status (the
 *    pages stream, so by the time they check, the status is already sent).
 * This is a first gate only. Pages and handlers check requireUser/requireAdmin
 * themselves, so a mistake here can't open anything up.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const response = NextResponse.next({ request });

  // No session cookie: not signed in, no need to ask Supabase.
  let signedIn = false;
  let admin = false;
  if (hasSessionCookie(request.cookies.getAll().map((c) => c.name))) {
    const env = getServerEnv();
    const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
      cookieOptions: sessionCookieOptions(env.APP_ENV),
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet, headers) => {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
          for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
        },
      },
    });
    // Verifies the token (and refreshes it if needed). Role checks happen
    // later with getUser(), which asks Supabase Auth.
    const { data } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims?.sub);
    if (signedIn && isAdminPath(pathname)) {
      // Ask Supabase Auth for the current role, not the token, so a removed
      // admin role counts at once.
      const { data: fresh } = await supabase.auth.getUser();
      admin = Boolean(fresh.user && isAdminUser(fresh.user));
    }
  }

  if (signedIn && isAdminPath(pathname) && !admin) return forbiddenPage();
  if (signedIn || isPublicPath(pathname)) return response;

  if (isApiPath(pathname)) {
    return NextResponse.json({ error: "unauthorized", message: messages.errors.signInRequired }, { status: 401 });
  }
  const login = new URL("/login", request.url);
  login.search = "";
  return NextResponse.redirect(login);
}

/** A small, self-contained 403 page (no scripts, no data). */
function forbiddenPage(): NextResponse {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="robots" content="noindex"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${messages.appName}</title>
<style>body{font-family:ui-sans-serif,system-ui,sans-serif;background:#fafafa;color:#171717;display:grid;place-items:center;min-height:100vh;margin:0}
main{background:#fff;border:1px solid #e4e4e7;border-radius:12px;padding:24px;max-width:24rem}h1{font-size:1.5rem;margin:0 0 24px}
a{color:inherit;font-size:.875rem}@media(prefers-color-scheme:dark){body{background:#09090b;color:#ededed}main{background:#18181b;border-color:#27272a}}</style>
</head><body><main><h1>${messages.errors.forbidden}</h1><a href="/">${messages.nav.home}</a></main></body></html>`;
  return new NextResponse(html, {
    status: 403,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

export const config = {
  // Everything except Next's own files and the icon.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt).*)"],
};
