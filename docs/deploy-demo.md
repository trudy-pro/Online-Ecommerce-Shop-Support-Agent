# Demo deployment: Vercel Hobby + Supabase Free

A small, personal, non-commercial learning demo of the staff assistant.
**Made-up documents and questions only.** Nothing here is created
automatically: this page lists what you do, in order. The Google Cloud plan
(plan PR 13: Cloud Run in Zurich, Vertex AI `eu`, Cloud Tasks) stays for later
and is unchanged.

Limits and terms below were checked on 2026-12-19. Check them again before you
start; services change them.

## What runs where

| Part | Service | Region | Notes |
|---|---|---|---|
| App (Next.js) | Vercel Hobby | Frankfurt (`fra1`), set in `vercel.json` | Vercel has no Zurich region. Hobby allows one function region |
| Database, sign-in, file storage | Supabase Free | **Zurich** (`eu-central-2`), chosen when creating the project | The region can't be changed later |
| AI (embeddings, answers) | Gemini Developer API, with a key from a Google Cloud project with billing on | Google decides; **no EU data residency** | That's why the demo is made-up data only |
| Error alerts (optional) | Sentry, EU region | Frankfurt | Free Developer plan |

## How the demo differs from local, test and prod

`APP_ENV=demo` is a separate environment. Test and prod rules don't change.

| Rule | demo | test / prod |
|---|---|---|
| Gemini API key | allowed | refused |
| Fake AI (`AI_FAKE`) | refused | refused |
| Sentry DSN | optional (recommended) | required |
| Warning banner | **on every page**, signed in or not | only in key mode |
| "This is a made-up document" tick | required on every upload | only in key mode |
| Invite links instead of email (`INVITE_DELIVERY=link`) | allowed | refused |
| `APP_URL` (https), `CRON_SECRET` (32+ characters) | required | not used |
| Rate limits per person | chat 10/minute and 50/day, uploads 5/day | 20/minute, 300/day, 20/hour |
| Chat retention | 7 days | 30 days |
| Public sign-up | off | off |

## Uploads within Vercel's time limit

There is no Cloud Tasks. The browser uploads the file **straight to Supabase
Storage** with a signed link, so Vercel's request size limit doesn't apply.
`POST /api/ingest` checks the file, answers at once, and then processes it
**in the same function call** (`after()`), with `maxDuration = 300` (Hobby's
maximum).

- **Fitting in the limit:** all attempts must fit in 300 seconds. In the demo
  each attempt gets 75 seconds, with 5 and 15 seconds between attempts, so the
  worst case is 245 seconds plus a 40-second margin (a test checks this).
- **Typical time:** with the 500-part cap, one attempt normally needs well
  under a minute.
- **If Vercel cuts a call off anyway:** the job stays "processing" until the
  daily clean-up marks it failed. Upload the file again, or split it.
- **Daily clean-up:** Vercel Cron calls `/api/internal/cleanup-uploads` once a
  day, between 04:40 and 05:40 UTC (`vercel.json`). It does the same work as
  `npm run uploads:sweep`.
  - It needs `Authorization: Bearer <CRON_SECRET>`; everything else gets 401.
  - Its daily database use should also keep Supabase Free from pausing the
    project after a week without activity. That isn't guaranteed, so see
    "If the demo stops working" below.

## Invitation emails online

Locally, invite emails land in the test inbox (Mailpit). Online, Supabase's
built-in email **only delivers to members of your Supabase organisation**,
and at most **2 emails an hour** for the whole project. So it can't invite
other people.

Two ways:

1. **Invite links (recommended for the demo, free):** set
   `INVITE_DELIVERY=link`.
   - **How it works:** Users → Send invite creates the account and shows a
     one-time link instead of sending an email. You copy it and send it to
     the person yourself, by a private message. They open it and choose a
     password.
   - **Security:** the link is shown once, never stored or logged. Anyone
     holding it can set that account's password, so send it only to that
     person.
   - **Expiry:** links expire after Supabase's *Email OTP expiration*
     (Authentication → Sign In / Providers → Email). The default is 1 hour;
     you can raise it to 24 hours (86400 seconds).
   - **Your own first account:** create it from your computer with
     `npm run users:demo -- invite you@example.com --admin --link` and open
     the printed link yourself.
2. **Real emails (optional, later):** connect a custom SMTP provider in
   Supabase (Authentication → Emails → SMTP Settings).
   - **Domain needed:** most providers require a domain you own, which costs
     money each year.
   - **Rate limit:** Supabase then allows 30 emails an hour (changeable).
   - **Templates:** also paste `supabase/templates/invite.html` into
     Authentication → Emails → Templates → Invite user, and
     `supabase/templates/recovery.html` into Reset password. Set
     `INVITE_DELIVERY=email`. Supabase's own templates link elsewhere and
     won't work with the app.

**Password resets** work the same way, by an admin, from your computer:
`npm run users:demo -- reset <email> --link` prints a one-time link to
choose a new password. It has the same expiry and the same care as an invite
link. The old password works until the new one is saved. There's no public
"forgot password" form, so nobody can find out which addresses have an
account.

## Steps for you

Do them in this order: each step only needs what earlier steps gave you.
Nothing is created until you do it.

### 1. Accounts and keys (you have nothing yet)
1. **Vercel:** create a Hobby account. Hobby is for personal, non-commercial
   use only, which this demo is.
2. **Supabase:** have an account. The Free plan allows two active projects;
   the demo uses one.
3. **Google:** use a Google Cloud project with billing on. Create a Gemini API
   key in that project (Google AI Studio → Get API key → choose that project).
   - **Why billing on:** with it, Google's terms say prompts aren't used to
     improve its products. Google still keeps them for a limited time to
     detect abuse.
   - **Budget alert:** in Google Cloud Billing → Budgets & alerts, set one for
     this project. It only **alerts**; it doesn't stop spending.
4. **Sentry (optional):** create an account in the EU region and a Next.js
   project. Keep its DSN.
5. **Cron secret:** run `openssl rand -hex 32` and keep the result in your
   password manager.

**You now have:** a Gemini key, a cron secret, and optionally a Sentry DSN.

### 2. Supabase project (needs: a Supabase account)
1. **Create it:** new project, region **Central EU (Zurich)**. Save the
   database password in your password manager, not in the repo.
2. **Turn off sign-up:** Authentication → Sign In / Providers → turn off
   **Allow new users to sign up**. Keep **Confirm email** on.
3. **Invite link expiry (optional):** Authentication → Sign In / Providers →
   Email → Email OTP expiration, for example 86400 (24 hours).
4. **Run the migrations from your computer:**
   ```sh
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
   This creates the tables, rules, the private `uploads` bucket and the
   nightly purge jobs. It also grants each database role exactly the rights
   the app needs: new Supabase projects no longer grant them automatically.
   It never touches your local database. Run it again after every merge
   that adds a migration.
5. **Apply the demo settings:** SQL Editor → paste
   `supabase/demo/demo-settings.sql` → Run. This sets the lower limits and
   7-day retention.
6. **Copy the keys:** Project Settings → API Keys gives the project URL, the
   **publishable** key and a **secret** key. The secret key goes only into
   Vercel and your local `.env.demo`, never into the repo.

Leave **URL Configuration** for step 4: it needs the Vercel address, which
you don't have yet.

**You now have:** the Supabase URL, publishable key and secret key.

### 3. Vercel project (needs: the values from steps 1 and 2)
1. **Import the repo:** Add New → Project → import this GitHub repository.
   Framework: Next.js. Leave the build settings as they are.
2. **Environment variables:** on the import screen, open Environment
   Variables and add everything **except `APP_URL`**. You get that address
   only once the project exists.

   | Name | Value |
   |---|---|
   | `APP_ENV` | `demo` |
   | `NEXT_PUBLIC_SUPABASE_URL` | from step 2 |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | from step 2 |
   | `SUPABASE_SECRET_KEY` | from step 2 |
   | `GEMINI_API_KEY` | from step 1 |
   | `GEMINI_ANSWER_MODEL` | `gemini-3.5-flash-lite` |
   | `INVITE_DELIVERY` | `link` |
   | `CRON_SECRET` | from step 1 |
   | `SENTRY_DSN` | optional, from step 1 |

   Never set `AI_FAKE`. The app refuses to start in the demo if it's set.
3. **Deploy.** This first deployment is expected **not to work**: without
   `APP_URL` the app refuses to start, and Vercel shows "This page is
   unavailable" with `500 MIDDLEWARE_INVOCATION_FAILED`. Nothing is exposed.
4. **Read the address:** Settings → Domains shows the production address,
   for example `https://<your-project>.vercel.app`.
5. **Add `APP_URL`:** in Settings → Environment Variables, add `APP_URL` with
   that address, including `https://` and without a `/` at the end, for
   example `https://<your-project>.vercel.app`. It isn't secret. Then, in Settings → Environment Variables, make sure every
   variable is set for **Production** only, and mark `SUPABASE_SECRET_KEY`,
   `GEMINI_API_KEY` and `CRON_SECRET` as **Sensitive**. Preview deployments
   stay without them, so previews can't reach the demo database.
6. **Redeploy:** Deployments → the latest one → Redeploy. Open the address and
   check that the amber demo banner shows on the sign-in page.
7. **Function region:** `vercel.json` already sets Frankfurt (`fra1`). Check
   that Settings → Functions shows it.

**You now have:** the Vercel address.

### 4. Back to Supabase (needs: the Vercel address)
1. **Set the addresses:** in Authentication → URL Configuration, set
   **Site URL** to the Vercel address. Add the same address under
   **Redirect URLs**.

### 5. Check, then invite (needs: everything above)
1. **Local settings file:** create `.env.demo` on your computer with the same
   values as Vercel, `APP_URL` included. It's git-ignored (a test checks
   this); never commit it.
2. **Run the check:** `npm run deploy:check`. It must say **All checks
   passed**.
   - It checks that sign-up is off and every table has row level security.
   - It checks the purge jobs, demo limits, retention and the private 10 MB
     bucket.
   - It checks `APP_ENV`, `APP_URL` and `CRON_SECRET`.
3. **Your account:** run
   `npm run users:demo -- invite you@example.com --admin --link`, open the
   printed link and choose a password (12+ characters).
4. **Try it:** upload one of `docs/sample-documents/`, tick "made-up", and ask
   a question.
5. **Invite others:** use Users → Send invite and pass each link on privately.

## What could cost money

| Item | Cost | How to keep it at zero or low |
|---|---|---|
| Vercel Hobby | Free | Hobby can't be billed. Over its limits, Vercel pauses functions instead of charging. Don't upgrade to Pro |
| Supabase Free | Free | Don't upgrade, add a custom domain or turn on add-ons (PITR, compute). Over a limit (500 MB database, 1 GB storage), writes fail with an error |
| **Gemini API (billing on)** | **Pay per use**: every question and every uploaded document costs a little | The demo limits cap each person at 50 questions and 5 uploads a day. Keep the invite list short, set a budget alert, and delete the key when done. The alert doesn't stop spending |
| Sentry | Free (Developer plan) | Optional |
| A custom domain | Yearly fee | Not needed: `*.vercel.app` is free |
| Custom SMTP for real emails | Usually needs a domain you own | Not needed with invite links |

## If the demo stops working
- **"This page is unavailable" with `500 MIDDLEWARE_INVOCATION_FAILED`:** the
  app's settings check refused a variable. In Vercel, open Logs and find the
  red line: it names the variable (never its value), for example
  `APP_URL: must be an https:// address when APP_ENV=demo`. Fix it in
  Settings → Environment Variables, then **redeploy**: a changed variable is
  used only by a new deployment. Common causes: `APP_URL` missing or without
  `https://`, `CRON_SECRET` under 32 characters, `AI_FAKE` set.
- **`npm run deploy:check` can't find the settings:** the file must be called
  `.env.demo` (no space) and sit in the project's top folder.
- **Uploads fail with "The database didn't respond"**, and `deploy:check`
  says "Database rights missing" or "can't be checked": the database is
  missing a migration. Run `npx supabase db push` (step 2.4), then
  `npm run deploy:check` again.
- **Forgot your password:** on your computer run
  `npm run users:demo -- reset you@example.com --link`, open the printed link
  and choose a new password. Do the same for anyone you invited and pass the
  link on privately. Without `--link` Supabase sends an email instead, which
  on the Free plan only reaches members of your Supabase organisation, at
  2 emails an hour.
- **Supabase paused the project** (a week without activity): restore it in the
  Supabase dashboard. Paused Free projects can be restored for 90 days.
- **Uploads stay "processing":** the call was cut off. Wait for the daily
  clean-up or upload again.
- **"You've asked a lot of questions":** that's the demo limit. It resets
  within the day.

## Switching it off
1. **Vercel:** Settings → delete the project (or pause it).
2. **Google Cloud:** delete or restrict the Gemini API key.
3. **Supabase:** pause or delete the project. Deleting removes all its data;
   on Free there are no backups to restore from.

## Sources
- [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration)
- [Vercel function regions](https://vercel.com/docs/functions/configuring-functions/region)
- [Vercel Hobby plan](https://vercel.com/docs/plans/hobby)
- [Vercel Cron Jobs usage](https://vercel.com/docs/cron-jobs/usage-and-pricing)
- [Supabase pricing](https://supabase.com/pricing)
- [Supabase regions](https://supabase.com/docs/guides/platform/regions)
- [Supabase file limits](https://supabase.com/docs/guides/storage/uploads/file-limits)
- [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
- [Gemini API terms](https://ai.google.dev/gemini-api/terms)
- [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing)
