/**
 * Invite people and change roles from the command line, e.g. for the first
 * admin, before anyone can use /admin/users.
 *
 *   npm run users -- invite you@example.com --admin
 *   npm run users -- invite you@example.com --admin --link   (no email: prints a one-time link)
 *   npm run users -- set-role someone@example.com staff     (or admin)
 *
 * Uses SUPABASE_SECRET_KEY and NEXT_PUBLIC_SUPABASE_URL from .env.local.
 * No password is ever set here: the invite email lets the person choose one.
 * A role change takes effect on the person's next request.
 */
import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";

loadEnvConfig(process.cwd());

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) fail("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local.");

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

async function findUserId(email: string): Promise<string> {
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (error) fail(`Couldn't list users (${error.code ?? error.status}).`);
    const match = data.users.find((u) => u.email?.toLowerCase() === email);
    if (match) return match.id;
    if (data.users.length < 200) fail("No user with that email address.");
  }
}

async function setRole(userId: string, admin: boolean): Promise<void> {
  const { error } = await supabase.auth.admin.updateUserById(userId, { app_metadata: { role: admin ? "admin" : null } });
  if (error) fail(`Couldn't change the role (${error.code ?? error.status}).`);
}

async function main() {
  const [command, rawEmail, ...rest] = process.argv.slice(2);
  const arg = rest[0];
  const asAdmin = rest.includes("--admin");
  const asLink = rest.includes("--link");
  const email = rawEmail?.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    fail("Usage:\n  npm run users -- invite <email> [--admin] [--link]\n  npm run users -- set-role <email> admin|staff");
  }
  console.log(`Supabase: ${new URL(url!).host}`);

  if (command === "invite" && asLink) {
    // No email: Supabase creates the account and a one-time sign-in link, printed
    // here once for you to open yourself or pass on privately. Never stored.
    const appUrl = process.env.APP_URL ?? "http://localhost:3000";
    const { data, error } = await supabase.auth.admin.generateLink({ type: "invite", email });
    const token = data?.properties?.hashed_token;
    if (error || !data?.user || !token) fail(`Couldn't create the invite (${error?.code ?? error?.status}).`);
    if (asAdmin) await setRole(data.user.id, true);
    const link = new URL("/auth/confirm", appUrl);
    link.searchParams.set("token_hash", token);
    link.searchParams.set("type", "invite");
    console.log(`Account created${asAdmin ? " (admin)" : ""}. One-time link (works once, expires as set in Supabase):\n${link}`);
    return;
  }
  if (command === "invite") {
    const { data, error } = await supabase.auth.admin.inviteUserByEmail(email);
    if (error || !data.user) fail(`Couldn't send the invite (${error?.code ?? error?.status}).`);
    if (asAdmin) await setRole(data.user.id, true);
    console.log(`Invite sent${asAdmin ? " (admin)" : ""}. Open the link in the email to choose a password.`);
    if (url!.includes("127.0.0.1") || url!.includes("localhost")) {
      console.log("Local Supabase doesn't send real email: read it at http://127.0.0.1:54324");
    }
    return;
  }
  if (command === "set-role" && (arg === "admin" || arg === "staff")) {
    await setRole(await findUserId(email), arg === "admin");
    console.log(`Role is now ${arg}. It applies from the person's next request.`);
    return;
  }
  fail("Usage:\n  npm run users -- invite <email> [--admin] [--link]\n  npm run users -- set-role <email> admin|staff");
}

void main();
