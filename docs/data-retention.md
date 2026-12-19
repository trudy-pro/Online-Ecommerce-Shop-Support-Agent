# Data retention: chat text

Where staff questions and the assistant's answers ("chat text") are kept, and
for how long. Added in plan PR 11. Supabase backup details were checked on
2026-12-18; check them again before going live.

## Summary

| Place | Chat text? | How long |
|---|---|---|
| App database (`chat_history`) | Yes: question, answer, sources | 30 days by default (`app_settings.chat_retention_days`, 1–365) |
| Ratings (`answer_feedback`) | No: rating, user and date only | Kept after the chat is deleted, unlinked |
| Supabase's own backups | Yes, as copies of the database | Up to 7 days after a chat is deleted (see below) |
| Our weekly `pg_dump` (PR 13) | No: `chat_history` is dumped empty | 90 days, schema and documents only |
| App logs (Cloud Logging) | No: allowlisted ids, counts and codes only | — |
| Sentry alerts | No: scrubbed, ids and codes only | — |
| Browser | Only on the page while it's open; nothing in local storage | — |
| Rate-limit log (`rate_limit_events`) | No: user, bucket and time only | About a day |

## App database
- `chat_history` holds each question (with card numbers already removed), its
  answer and its sources. Each person can read only their own chats.
- `purge_chat_history()` deletes chats older than
  `app_settings.chat_retention_days`. pg_cron runs it daily at 03:27 (job
  `purge-chat-history`).
- The default is 30 days. Only admins can read or change the setting; nobody
  can add or delete the settings row. To change it, as an admin, run:
  `update public.app_settings set chat_retention_days = 14;`
  The next nightly purge uses the new value. The row records who changed it
  and when.
- Ratings survive the purge with `chat_history_id` set to null, so the weekly
  counts on `/admin/feedback` don't change.

## Supabase's own backups
A deleted chat stays in Supabase's backups until they roll off. Supabase's
documentation says:
- the Pro plan keeps the **last 7 days** of daily backups;
- point-in-time recovery (PITR) is an add-on with **7, 14 or 28 days** of
  retention, and once it's on, daily backups stop.

The plan (PR 13) is production on PITR at 7 days and the test project on Pro
daily backups. So **a deleted chat remains in backups for up to 7 days after
deletion**: at most about 37 days after it was written, with the 30-day
setting. A longer PITR window extends this day for day.

Sources: [Supabase backups](https://supabase.com/docs/guides/platform/backups),
[Supabase pricing](https://supabase.com/pricing).

## After any restore
A restore brings back chats that were already deleted. **Run the purge right
away**, before anyone uses the app:

```sql
select public.purge_chat_history();
```

It returns the number of chats deleted. This step is also in the rollback
runbook (PR 13).

## Local development
The local database has no backups. The same nightly purge runs while local
Supabase is up. `npm run db:stop` keeps data; nothing here resets it.

## Text sent to the AI model
To answer, the question, the last 6 turns of the conversation and the matching
document excerpts are sent to Gemini on Vertex AI in the `eu` location. How
Google handles prompts is set by Google's Vertex AI terms; check its data
governance page before go-live. The local `GEMINI_API_KEY` mode is for made-up
documents and questions only.
