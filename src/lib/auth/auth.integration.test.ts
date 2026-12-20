import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";
import { MIN_PASSWORD_LENGTH } from "./password";
import { toAppUser } from "./user";

/**
 * Runs against the local Supabase stack (npm run test:integration). Users are
 * made up (example.com) and passwords are random, created during the test.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, noSession);
const asVisitor = () => createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, noSession);

const created: string[] = [];
const madeUpEmail = () => `it-${randomUUID()}@example.com`;
const randomPassword = () => randomBytes(18).toString("base64url");

afterAll(async () => {
  await admin.from("documents").delete().like("file_name", "it-%");
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

async function createUser(role?: "admin") {
  const email = madeUpEmail();
  const password = randomPassword();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: role ? { role } : {},
  });
  if (error) throw error;
  created.push(data.user.id);
  return { id: data.user.id, email, password };
}

async function signIn(email: string, password: string): Promise<SupabaseClient> {
  const client = asVisitor();
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

function tokenClaims(client: SupabaseClient) {
  return client.auth.getSession().then(({ data }) => {
    const payload = data.session!.access_token.split(".")[1];
    return JSON.parse(Buffer.from(payload, "base64url").toString()) as { app_metadata?: { role?: string } };
  });
}

const oneChunk = [{ content: "Made-up returns text.", embedding: Array(768).fill(0.1) }];

describe("public sign-up is off", () => {
  it("auth.signUp fails with 'signups not allowed'", async () => {
    const { data, error } = await asVisitor().auth.signUp({ email: madeUpEmail(), password: randomPassword() });
    expect(data.user).toBeNull();
    expect(error?.message).toMatch(/signups not allowed/i);
  });
});

describe("invites", () => {
  it("an invited user can accept the invite, choose a password and sign in", async () => {
    const email = madeUpEmail();
    const { data: link, error } = await admin.auth.admin.generateLink({ type: "invite", email });
    expect(error).toBeNull();
    created.push(link.user!.id);

    // What /auth/confirm does with the link from the email.
    const invited = asVisitor();
    const verified = await invited.auth.verifyOtp({ type: "invite", token_hash: link.properties!.hashed_token });
    expect(verified.error).toBeNull();
    expect(verified.data.user?.email).toBe(email);

    // What /account/password does.
    const password = randomPassword();
    expect((await invited.auth.updateUser({ password })).error).toBeNull();

    // A fresh sign-in with that password works, and the user is staff.
    const again = await signIn(email, password);
    const { data } = await again.auth.getUser();
    expect(toAppUser(data.user!)).toMatchObject({ email, isAdmin: false });
  });

  it("an invite link works only once", async () => {
    const { data: link } = await admin.auth.admin.generateLink({ type: "invite", email: madeUpEmail() });
    created.push(link.user!.id);
    const token_hash = link.properties!.hashed_token;
    expect((await asVisitor().auth.verifyOtp({ type: "invite", token_hash })).error).toBeNull();
    expect((await asVisitor().auth.verifyOtp({ type: "invite", token_hash })).error).not.toBeNull();
  });

  it(`Supabase refuses passwords shorter than ${MIN_PASSWORD_LENGTH} characters`, async () => {
    const user = await createUser();
    const client = await signIn(user.email, user.password);
    const { error } = await client.auth.updateUser({ password: "a".repeat(MIN_PASSWORD_LENGTH - 1) });
    expect(error?.code).toBe("weak_password");
    // Exactly the minimum is accepted.
    expect((await client.auth.updateUser({ password: randomPassword().slice(0, MIN_PASSWORD_LENGTH) })).error).toBeNull();
  });
});

describe("password reset", () => {
  it("a reset link lets an existing user choose a new password; the old one then stops working", async () => {
    const user = await createUser();
    const { data: link, error } = await admin.auth.admin.generateLink({ type: "recovery", email: user.email });
    expect(error).toBeNull();

    // What /auth/confirm does with a reset link.
    const resetting = asVisitor();
    const verified = await resetting.auth.verifyOtp({ type: "recovery", token_hash: link.properties!.hashed_token });
    expect(verified.error).toBeNull();
    expect(verified.data.user?.id).toBe(user.id);

    // What /account/password does: no current password needed after a reset link.
    const password = randomPassword();
    expect((await resetting.auth.updateUser({ password })).error).toBeNull();

    expect((await asVisitor().auth.signInWithPassword({ email: user.email, password: user.password })).error).not.toBeNull();
    const again = await signIn(user.email, password);
    expect((await again.auth.getUser()).data.user?.id).toBe(user.id);
  });

  it("a reset link works only once and doesn't work as an invite", async () => {
    const user = await createUser();
    const { data: link } = await admin.auth.admin.generateLink({ type: "recovery", email: user.email });
    const token_hash = link.properties!.hashed_token;
    expect((await asVisitor().auth.verifyOtp({ type: "invite", token_hash })).error).not.toBeNull();
    expect((await asVisitor().auth.verifyOtp({ type: "recovery", token_hash })).error).toBeNull();
    expect((await asVisitor().auth.verifyOtp({ type: "recovery", token_hash })).error).not.toBeNull();
  });

  it("no reset link is made for an address without an account", async () => {
    const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email: madeUpEmail() });
    expect(error).not.toBeNull();
    expect(data.properties).toBeNull();
  });
});

describe("removing the admin role", () => {
  it("takes effect on the very next request, although the token still says admin", async () => {
    const user = await createUser("admin");
    const client = await signIn(user.email, user.password);

    // While admin: the app sees an admin and the database allows admin work.
    expect(toAppUser((await client.auth.getUser()).data.user!).isAdmin).toBe(true);
    const before = await client.rpc("replace_document", { p_file_name: `it-${randomUUID()}.txt`, p_chunks: oneChunk });
    expect(before.error).toBeNull();

    // Remove the role (what `npm run users -- set-role <email> staff` does).
    const removedAt = Date.now();
    const { error } = await admin.auth.admin.updateUserById(user.id, { app_metadata: { role: null } });
    expect(error).toBeNull();

    // Same session, same token, no refresh: the token still claims admin...
    expect((await tokenClaims(client)).app_metadata?.role).toBe("admin");

    // ...but the app's check (getUser asks Supabase Auth) sees staff at once,
    expect(toAppUser((await client.auth.getUser()).data.user!).isAdmin).toBe(false);
    // and the database refuses admin work at once (is_admin reads the record).
    const after = await client.rpc("replace_document", { p_file_name: `it-${randomUUID()}.txt`, p_chunks: oneChunk });
    expect(after.error?.code).toBe("42501");
    expect(after.error?.message).toBe("not_admin");

    // Both checks happened within a couple of seconds of the change: there is
    // no waiting period. (Measured locally: well under one second.)
    expect(Date.now() - removedAt).toBeLessThan(5_000);
  });

  it("granting the role also works on the next request", async () => {
    const user = await createUser();
    const client = await signIn(user.email, user.password);
    expect(toAppUser((await client.auth.getUser()).data.user!).isAdmin).toBe(false);
    await admin.auth.admin.updateUserById(user.id, { app_metadata: { role: "admin" } });
    expect(toAppUser((await client.auth.getUser()).data.user!).isAdmin).toBe(true);
    const r = await client.rpc("replace_document", { p_file_name: `it-${randomUUID()}.txt`, p_chunks: oneChunk });
    expect(r.error).toBeNull();
  });

  it("a role written into user_metadata by the user does not make them an admin", async () => {
    const user = await createUser();
    const client = await signIn(user.email, user.password);
    expect((await client.auth.updateUser({ data: { role: "admin" } })).error).toBeNull();
    expect(toAppUser((await client.auth.getUser()).data.user!).isAdmin).toBe(false);
    const r = await client.rpc("replace_document", { p_file_name: `it-${randomUUID()}.txt`, p_chunks: oneChunk });
    expect(r.error?.code).toBe("42501");
  });
});
