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
5. `npm run dev`

## Error alerts
Errors go to Sentry, with personal data removed first. Sentry is optional
locally: leave `SENTRY_DSN` empty.

- `npm run alert:test` raises a test error full of made-up personal data.
  - Without `SENTRY_DSN`: nothing is sent; it prints what Sentry would get.
  - With `SENTRY_DSN`: it sends the alert and prints the event id.

## Tests
- `npm run check`: lint, typecheck, unit tests
- `npm run test:db`: database tests (pgTAP), local Supabase must be running
- `npm run test:e2e`: browser tests (Playwright)

See `CLAUDE.md` for project rules.
