import "server-only";
import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const inviteRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  admin: z.boolean().default(false),
});

export type InviteResult =
  /** `link` is set only with INVITE_DELIVERY=link: a one-time sign-in link for the admin to pass on. */
  | { ok: true; userId: string; link?: string }
  | { ok: false; reason: "already_registered" | "failed"; errorCode: string };

/** The same address the invite email links to (supabase/templates/invite.html). */
export function inviteLink(appUrl: string, hashedToken: string): string {
  const url = new URL("/auth/confirm", appUrl);
  url.searchParams.set("token_hash", hashedToken);
  url.searchParams.set("type", "invite");
  return url.toString();
}

/**
 * Invites someone and, if asked, makes the new user an admin.
 * With INVITE_DELIVERY=email (default) Supabase sends the invite email. With
 * "link" (local and demo only) no email is sent: Supabase creates the account
 * and a one-time link, which the admin passes on. The link is a credential:
 * it's returned once and never logged or stored.
 * The role goes into app_metadata, which only the secret key can write.
 * (The invite's own `data` option would land in user_metadata, which the user
 * can edit, so it is not used for roles.)
 */
export async function inviteUser(email: string, admin: boolean): Promise<InviteResult> {
  const env = getServerEnv();
  const supabase = createSupabaseAdminClient();
  if (env.INVITE_DELIVERY === "link") {
    const { data, error } = await supabase.auth.admin.generateLink({ type: "invite", email });
    const token = data?.properties?.hashed_token;
    if (error || !data?.user || !token) return failure(error);
    if (admin) await setAdminRole(data.user.id, true);
    return { ok: true, userId: data.user.id, link: inviteLink(env.APP_URL ?? "http://localhost:3000", token) };
  }
  const { data, error } = await supabase.auth.admin.inviteUserByEmail(email);
  if (error || !data.user) return failure(error);
  if (admin) await setAdminRole(data.user.id, true);
  return { ok: true, userId: data.user.id };
}

function failure(error: { code?: string; status?: number } | null): InviteResult {
  const errorCode = error?.code ?? "unknown";
  if (errorCode === "email_exists" || error?.status === 422) {
    return { ok: false, reason: "already_registered", errorCode };
  }
  return { ok: false, reason: "failed", errorCode };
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
