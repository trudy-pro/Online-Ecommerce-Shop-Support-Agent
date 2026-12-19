-- PR 9: per-user rate limits.
begin;
-- Start from an empty event log; rolled back at the end, so local data is kept.
delete from public.rate_limit_events;
select plan(21);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000d1', 'alice-010@example.com'),
  ('00000000-0000-4000-8000-0000000000d2', 'bob-010@example.com'),
  ('00000000-0000-4000-8000-0000000000d3', 'carol-010@example.com');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

-- Setup ----------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.rate_limit_events'::regclass), 'RLS is on for rate_limit_events');
select ok((select relrowsecurity from pg_class where oid = 'public.rate_limit_rules'::regclass), 'RLS is on for rate_limit_rules');
select results_eq(
  $$select bucket, max_events, window_seconds from public.rate_limit_rules order by bucket, window_seconds$$,
  $$values ('chat'::text, 20, 60), ('chat', 300, 86400), ('upload', 20, 3600)$$,
  'chat: 20 a minute and 300 a day; upload: 20 an hour');
select ok(not has_function_privilege('anon', 'public.check_rate_limit(text)', 'EXECUTE'), 'anonymous visitors cannot call check_rate_limit');
select ok(not has_function_privilege('authenticated', 'public.purge_rate_limit_events()', 'EXECUTE'), 'signed-in users cannot purge');
select is((select schedule from cron.job where jobname = 'purge-rate-limit-events'), '17 3 * * *', 'the purge runs daily');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000d1');
select throws_ok($$select count(*) from public.rate_limit_events$$, '42501', null, 'users cannot read the event log');
select throws_ok($$insert into public.rate_limit_events (user_id, bucket) values (auth.uid(), 'chat')$$, '42501', null, 'users cannot write the event log');
select throws_ok($$update public.rate_limit_rules set max_events = 100000$$, '42501', null, 'users cannot change the limits');
select throws_ok($$select public.check_rate_limit('anything')$$, '22023', 'unknown_bucket', 'an unknown bucket is refused');

-- Chat: 20 a minute -----------------------------------------------------------
select is((select count(*)::int from generate_series(1, 20) where public.check_rate_limit('chat') = 0), 20, 'the first 20 chat questions are allowed');
select is(public.check_rate_limit('chat'), 60, 'question 21 within the minute is refused, with the wait in seconds');
select is(public.check_rate_limit('chat'), 60, 'and stays refused');

select pg_temp.as_user('00000000-0000-4000-8000-0000000000d2');
select is(public.check_rate_limit('chat'), 0, 'another user is counted separately');
select is(public.check_rate_limit('upload'), 0, 'and buckets are counted separately');

reset role;
select is((select count(*)::int from public.rate_limit_events where user_id = '00000000-0000-4000-8000-0000000000d1'), 20,
  'refused attempts are not recorded');

-- Chat: 300 a day ----------------------------------------------------------------
-- Carol asked 300 questions over the last 10 hours, none in the last minute.
insert into public.rate_limit_events (user_id, bucket, created_at)
select '00000000-0000-4000-8000-0000000000d3', 'chat', now() - interval '10 hours' + (i * interval '1 minute')
from generate_series(0, 299) as i;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000d3');
select is(public.check_rate_limit('chat'), 14 * 3600, 'question 301 in a day is refused until the oldest is a day old (14 hours)');

-- Upload: 20 an hour --------------------------------------------------------------
select is((select count(*)::int from generate_series(1, 20) where public.check_rate_limit('upload') = 0), 20, 'the first 20 uploads in an hour are allowed');
select is(public.check_rate_limit('upload'), 3600, 'upload 21 within the hour is refused');

-- Not signed in -------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$select public.check_rate_limit('chat')$$, '42501', 'not_signed_in', 'a request without a user is refused');

-- Purge ---------------------------------------------------------------------------
reset role;
insert into public.rate_limit_events (user_id, bucket, created_at) values
  ('00000000-0000-4000-8000-0000000000d2', 'chat', now() - interval '3 days');
select is(public.purge_rate_limit_events(), 1, 'the purge removes only events too old to count');

select * from finish();
rollback;
