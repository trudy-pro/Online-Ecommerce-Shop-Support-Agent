-- Demo only (docs/deploy-demo.md): run ONCE in the demo project's SQL editor,
-- after the migrations. Never on test or prod.
-- Lower per-person limits and a 7-day chat retention. Must match
-- DEMO_SETTINGS in src/config/assistant.ts (a test checks this file).
begin;

delete from public.rate_limit_rules where bucket in ('chat', 'upload');
insert into public.rate_limit_rules (bucket, max_events, window_seconds) values
  ('chat',   10, 60),
  ('chat',   50, 86400),
  ('upload',  5, 86400);

update public.app_settings set chat_retention_days = 7;

commit;
