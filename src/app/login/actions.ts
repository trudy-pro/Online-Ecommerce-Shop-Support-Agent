"use server";

import { redirect } from "next/navigation";
import { messages } from "@/config/messages";
import { logger } from "@/lib/observability/logger";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type SignInState = { error?: string; email?: string };

/** Email and password sign-in. Never logs the email or the password. */
export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const m = messages.login;
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: m.failed, email };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    logger.info("auth.signin_failed", { errorCode: error.code ?? "unknown", httpStatus: error.status || undefined });
    if (error.status === 429) return { error: m.tooMany, email };
    if (!error.status || error.status >= 500) return { error: m.unavailable, email };
    return { error: m.failed, email };
  }
  redirect("/");
}
