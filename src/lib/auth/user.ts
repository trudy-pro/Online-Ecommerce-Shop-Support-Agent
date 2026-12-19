import type { User } from "@supabase/supabase-js";

export type AppUser = { id: string; email: string; isAdmin: boolean };

/**
 * The only place that decides who is an admin in app code: app_metadata.role,
 * which only our server (with the secret key) can set. user_metadata is
 * editable by the user and is ignored. The database's is_admin() applies the
 * same rule.
 */
export function isAdminUser(user: Pick<User, "app_metadata">): boolean {
  return user.app_metadata?.role === "admin";
}

export function toAppUser(user: Pick<User, "id" | "email" | "app_metadata">): AppUser {
  return { id: user.id, email: user.email ?? "", isAdmin: isAdminUser(user) };
}
