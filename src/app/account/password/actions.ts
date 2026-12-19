"use server";

import { redirect } from "next/navigation";
import { messages } from "@/config/messages";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { requireUser } from "@/lib/auth/session";
import { logger } from "@/lib/observability/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type PasswordState = { error?: string };

/** Sets the signed-in user's password (after accepting an invite). */
export async function setPassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const m = messages.password;
  const user = await requireUser();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password.length < MIN_PASSWORD_LENGTH) return { error: m.tooShort };
  if (password !== confirm) return { error: m.mismatch };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    logger.info("auth.password_failed", { userId: user.id, errorCode: error.code ?? "unknown" });
    if (error.code === "weak_password") return { error: m.weak };
    if (error.code === "same_password") return { error: m.samePassword };
    return { error: m.failed };
  }
  logger.info("auth.password_set", { userId: user.id });
  redirect("/");
}
