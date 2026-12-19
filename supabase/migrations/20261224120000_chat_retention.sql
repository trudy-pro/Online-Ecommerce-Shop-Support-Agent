-- PR 11: chat history retention.
-- Chats older than app_settings.chat_retention_days (default 30) are deleted
-- every night by pg_cron. Ratings stay, with chat_history_id set to null
-- (answer_feedback's foreign key is "on delete set null").
-- See docs/data-retention.md for where chat text lives and for how long.

-- ---------------------------------------------------------------------------
-- app_settings: one row of shop-wide settings, admins only.
-- ---------------------------------------------------------------------------
create table public.app_settings (
  id                  boolean primary key default true check (id),
  chat_retention_days integer not null default 30 check (chat_retention_days between 1 and 365),
  updated_at          timestamptz not null default now(),
  updated_by          uuid references auth.users (id) on delete set null
);

comment on table public.app_settings is
  'One row of settings. Only admins can read or change it; nobody can add or delete rows.';
comment on column public.app_settings.chat_retention_days is
  'Days a chat question and answer are kept before purge_chat_history() deletes them (1 to 365).';

insert into public.app_settings default values;

revoke all on table public.app_settings from anon, authenticated;
grant select, update (chat_retention_days) on table public.app_settings to authenticated;

alter table public.app_settings enable row level security;

create policy "admins read settings"
  on public.app_settings for select to authenticated
  using ((select public.is_admin()));

create policy "admins change settings"
  on public.app_settings for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Records who changed a setting and when; the caller can't set these.
create function public.touch_app_settings() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end
$$;
create trigger app_settings_touch before update on public.app_settings
  for each row execute function public.touch_app_settings();
revoke execute on function public.touch_app_settings() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- purge_chat_history(): deletes chats past the retention window.
-- Run nightly by pg_cron, and by hand right after any database restore.
-- Returns the number of rows deleted (no text).
-- ---------------------------------------------------------------------------
create index chat_history_created_at on public.chat_history (created_at);

create function public.purge_chat_history()
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.chat_history
     where created_at < now() - make_interval(days => (select chat_retention_days from public.app_settings))
    returning 1
  )
  select count(*)::integer from gone
$$;

revoke execute on function public.purge_chat_history() from public, anon, authenticated;

select cron.schedule('purge-chat-history', '27 3 * * *', 'select public.purge_chat_history()');
