# Support Assistant

Internal support assistant: staff ask questions, and answers come from a
knowledge base that admins upload. Built with Next.js, Supabase and Gemini
(Vertex AI, EU multi-region). The plan is in `docs/plan.md`.

## Local setup
1. Node 24.15+ and Docker.
2. `npm install`
3. `npm run db:start`, then copy `.env.example` to `.env.local` and fill in the
   Supabase keys printed by `npx supabase status`.
4. `gcloud auth application-default login` for Vertex AI (from PR 5 on).
   Alternatively, set `GEMINI_API_KEY` in `.env.local`. This works locally
   only and is for **made-up documents only**.
5. `npm run dev`, then open http://localhost:3000

## Signing in
Accounts exist only by invite: there is no public sign-up. No password is
ever stored in the code or sent by email; each person chooses their own.

1. Invite the first admin from the command line:
   `npm run users -- invite you@example.com --admin`
2. Locally, Supabase doesn't send real email. Open the local inbox at
   http://127.0.0.1:54324, open the invite and click the link (it works once,
   for 1 hour).
3. Choose a password (at least 12 characters). You're signed in.
4. As an admin, invite staff at **Users** (http://localhost:3000/admin/users).

Change someone's role with `npm run users -- set-role <email> admin` (or
`staff`). It applies from their next request: the app and the database read
the role from the account, not from the sign-in token.

## Error alerts
Errors go to Sentry, with personal data removed first. Sentry is optional
locally: leave `SENTRY_DSN` empty.

- `npm run alert:test` raises a test error full of made-up personal data.
  - Without `SENTRY_DSN`: nothing is sent; it prints what Sentry would get.
  - With `SENTRY_DSN`: it sends the alert and prints the event id.

## Tests
- `npm run check`: lint, typecheck, unit tests
- `npm run test:db`: database tests (pgTAP), local Supabase must be running
- `npm run test:integration`: sign-in, invite and role tests against local Supabase
- `npm run test:e2e`: browser tests (Playwright); the sign-in tests need local Supabase
- `npm run test:live`: sends one made-up sentence to Google for real (needs Vertex AI access or a
  local `GEMINI_API_KEY`). Off in every other test run.

See `CLAUDE.md` for project rules.
