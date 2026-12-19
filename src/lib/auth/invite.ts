import "server-only";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const inviteRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  admin: z.boolean().default(false),
});

export type InviteResult =
  | { ok: true; userId: string }
  | { ok: false; reason: "already_registered" | "failed"; errorCode: string };

/**
 * Sends a Supabase invite email and, if asked, makes the new user an admin.
 * The role goes into app_metadata, which only the secret key can write.
 * (The invite's own `data` option would land in user_metadata, which the user
 * can edit, so it is not used for roles.)
 */
export async function inviteUser(email: string, admin: boolean): Promise<InviteResult> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.auth.admin.inviteUserByEmail(email);
  if (error || !data.user) {
    const errorCode = error?.code ?? "unknown";
    if (errorCode === "email_exists" || error?.status === 422) {
      return { ok: false, reason: "already_registered", errorCode };
    }
    return { ok: false, reason: "failed", errorCode };
  }
  if (admin) await setAdminRole(data.user.id, true);
  return { ok: true, userId: data.user.id };
}

/**
 * Grants or removes the admin role. Takes effect on the user's next request:
 * the app asks Supabase Auth for the user on every request, and the database's
 * is_admin() reads the user record, not the sign-in token.
 */
export async function setAdminRole(userId: string, admin: boolean): Promise<void> {
  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.auth.admin.updateUserById(userId, {
    app_metadata: { role: admin ? "admin" : null },
  });
  if (error) throw new Error(`set_admin_role_failed:${error.code ?? "unknown"}`);
}
