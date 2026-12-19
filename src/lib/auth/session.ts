import "server-only";
import { io } from "next/cache";
import { forbidden, redirect } from "next/navigation";
import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ApiAuthError } from "./errors";
import { toAppUser, type AppUser } from "./user";

/**
 * The signed-in user, or null. Asks Supabase Auth on every request (getUser),
 * rather than trusting the token in the cookie, so a removed admin role or a
 * deleted account counts from the next request. Cached for one request only.
 */
export const getCurrentUser = cache(async (): Promise<AppUser | null> => {
  // Per-request work (Supabase reads the clock to check the session): keep it
  // out of anything Next.js prerenders.
  await io();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return toAppUser(data.user);
});

/** Pages and Server Actions: signed-in users only, others go to /login. */
export async function requireUser(): Promise<AppUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Pages and Server Actions: admins only, others get the 403 page. */
export async function requireAdmin(): Promise<AppUser> {
  const user = await requireUser();
  if (!user.isAdmin) forbidden();
  return user;
}

/** Route handlers (inside withRoute): 401 if not signed in. */
export async function requireApiUser(): Promise<AppUser> {
  const user = await getCurrentUser();
  if (!user) throw new ApiAuthError(401);
  return user;
}

/** Route handlers (inside withRoute): 401 if not signed in, 403 if not admin. */
export async function requireApiAdmin(): Promise<AppUser> {
  const user = await requireApiUser();
  if (!user.isAdmin) throw new ApiAuthError(403);
  return user;
}
