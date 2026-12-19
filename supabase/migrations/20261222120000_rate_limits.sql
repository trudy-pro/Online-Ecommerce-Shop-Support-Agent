-- PR 9: per-user rate limits. The limits live here, in the database, so a
-- caller can't choose their own; src/config/assistant.ts (RATE_LIMITS) holds
-- the same numbers for the app, and a test keeps them in step.

create extension if not exists pg_cron;

-- ---------------------------------------------------------------------------
-- Rules: at most max_events per window_seconds, per user and bucket. A
-- bucket can have several windows (e.g. per minute and per day).
-- ---------------------------------------------------------------------------
create table public.rate_limit_rules (
  bucket         text    not null check (bucket ~ '^[a-z][a-z0-9_]{0,31}$'),
  max_events     integer not null check (max_events between 1 and 100000),
  window_seconds integer not null check (window_seconds between 1 and 2592000),
  primary key (bucket, window_seconds)
);

insert into public.rate_limit_rules (bucket, max_events, window_seconds) values
  ('chat',   20,    60),
  ('chat',   300,   86400),
  ('upload', 20,    3600);

-- One row per allowed action. Refused attempts are not recorded.
create table public.rate_limit_events (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  bucket     text not null,
  created_at timestamptz not null default now()
);
create index rate_limit_events_user_bucket_created on public.rate_limit_events (user_id, bucket, created_at desc);

comment on table public.rate_limit_rules is 'Per-user limits: max_events per window_seconds. Read only by check_rate_limit.';
comment on table public.rate_limit_events is 'Allowed actions, for rate limits. No content, only user, bucket and time. Purged daily.';

-- Nobody reads or writes these directly; check_rate_limit does.
revoke all on table public.rate_limit_rules, public.rate_limit_events from anon, authenticated;
alter table public.rate_limit_rules enable row level security;
alter table public.rate_limit_events enable row level security;

-- ---------------------------------------------------------------------------
-- check_rate_limit(bucket): for the signed-in user (auth.uid()). If every
-- window of the bucket has room, records one event and returns 0. Otherwise
-- records nothing and returns the seconds until the next action is allowed.
-- A per-user, per-bucket lock makes the check and the insert one step, so
-- parallel requests (also on several server instances) can't slip past.
-- security definer: it may use the two tables above; it acts only for
-- auth.uid() and only on known buckets.
-- ---------------------------------------------------------------------------
create function public.check_rate_limit(p_bucket text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_rule record;
  v_count integer;
  v_wait integer := 0;
  v_oldest timestamptz;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not exists (select 1 from public.rate_limit_rules where bucket = p_bucket) then
    raise exception 'unknown_bucket' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('rate_limit:' || v_user || ':' || p_bucket, 0));

  for v_rule in select max_events, window_seconds from public.rate_limit_rules where bucket = p_bucket loop
    select count(*) into v_count
      from public.rate_limit_events
     where user_id = v_user and bucket = p_bucket
       and created_at > now() - make_interval(secs => v_rule.window_seconds);
    if v_count >= v_rule.max_events then
      -- The event whose expiry makes room for one more.
      select created_at into v_oldest
        from public.rate_limit_events
       where user_id = v_user and bucket = p_bucket
         and created_at > now() - make_interval(secs => v_rule.window_seconds)
       order by created_at desc
       offset v_rule.max_events - 1
       limit 1;
      v_wait := greatest(
        v_wait,
        ceil(extract(epoch from (v_oldest + make_interval(secs => v_rule.window_seconds) - now())))::integer,
        1
      );
    end if;
  end loop;

  if v_wait = 0 then
    insert into public.rate_limit_events (user_id, bucket) values (v_user, p_bucket);
  end if;
  return v_wait;
end;
$$;

revoke execute on function public.check_rate_limit(text) from public, anon;
grant execute on function public.check_rate_limit(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Daily purge: events older than the longest window (plus a day) can't count
-- any more.
-- ---------------------------------------------------------------------------
create function public.purge_rate_limit_events()
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.rate_limit_events
     where created_at < now() - make_interval(secs => (select coalesce(max(window_seconds), 0) from public.rate_limit_rules) + 86400)
    returning 1
  )
  select count(*)::integer from gone
$$;

revoke execute on function public.purge_rate_limit_events() from public, anon, authenticated;

select cron.schedule('purge-rate-limit-events', '17 3 * * *', 'select public.purge_rate_limit_events()');
