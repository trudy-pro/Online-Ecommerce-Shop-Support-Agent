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

Forgot a password? `npm run users -- reset <email> --link` prints a one-time
link to choose a new one (or leave out `--link` to send the reset email). The
old password works until the new one is saved.

## Asking questions
Everyone signed in can ask at **Ask** (http://localhost:3000/chat). Answers
come only from the uploaded documents, with each source shown as
"file · upload date". Fixed replies:
- nothing relevant found: "Not in the knowledge base. Please escalate."
- a question in another language: "Only English is supported for now. Please escalate."
- a card number in the question: it is removed before anything is saved or
  sent anywhere, and the reply asks not to share payment details.

Conversations are private to each person and listed on the left.

Under each answer, mark it **Used**, **Edited** or **Wrong**. You can change
your choice later. Admins see the counts per week at **Feedback**
(http://localhost:3000/admin/feedback), never the questions or who rated.

Chats are deleted automatically after 30 days (admins can change this; see
[docs/data-retention.md](docs/data-retention.md)). Ratings are kept.

Each person can ask 20 questions a minute and 300 a day, and upload 20 files
an hour. Over the limit, the page says when to try again.

## Uploading documents
Admins upload shop documents at **Upload** (http://localhost:3000/admin/upload):
PDF, Word (.docx), PowerPoint (.pptx) or plain text, up to 10 MB. The page
shows the upload progress, then the processing status (waiting, processing,
retrying, ready or failed, with the reason). A file with the same name
replaces the old version.

- Four made-up sample documents to try it with are in `docs/sample-documents/`
  (`npm run samples` makes them again).
- With a `GEMINI_API_KEY`, tick "This is a made-up document": key mode is for
  made-up documents only.
- **Documents** (http://localhost:3000/admin/documents) lists every uploaded
  file with its date, uploader and number of parts. Delete asks for
  confirmation first; a deleted file is no longer used for answers.
- `npm run uploads:sweep` removes raw uploads that are no longer needed and
  marks abandoned jobs as failed.

## Error alerts
Errors go to Sentry, with personal data removed first. Sentry is optional
locally: leave `SENTRY_DSN` empty.

- `npm run alert:test` raises a test error full of made-up personal data.
  - Without `SENTRY_DSN`: nothing is sent; it prints what Sentry would get.
  - With `SENTRY_DSN`: it sends the alert and prints the event id.

## Online demo (plan only)
[docs/deploy-demo.md](docs/deploy-demo.md) plans a small personal demo on
Vercel Hobby and Supabase Free, with made-up data only. It lists every step
and anything that could cost money. Nothing is deployed by the code.

## Tests
- `npm run check`: lint, typecheck, unit tests
- `npm run test:db`: database tests (pgTAP), local Supabase must be running
- `npm run test:integration`: sign-in, invite, role and upload tests against local Supabase
- `npm run test:e2e`: browser tests (Playwright); the sign-in and upload tests need local
  Supabase. They use fake AI (`AI_FAKE=1`), so nothing goes to Google
- `npm run test:live`: sends one made-up sentence and one made-up injection test to Google for real (needs Vertex AI access or a
  local `GEMINI_API_KEY`). Off in every other test run. It also re-checks the
  match threshold on the evaluation set.
- `npm run eval:threshold`: how well each match threshold (0.30–0.90) works on
  your evaluation questions; `-- --sample` for the made-up sample set. See
  [eval/README.md](eval/README.md).

See `CLAUDE.md` for project rules.
