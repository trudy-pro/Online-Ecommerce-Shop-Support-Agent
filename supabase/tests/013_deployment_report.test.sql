-- PR 13 (demo): deployment_report() for `npm run deploy:check`.
begin;
select plan(9);

select ok(not has_function_privilege('anon', 'public.deployment_report()', 'EXECUTE'), 'anonymous visitors cannot read the report');
select ok(not has_function_privilege('authenticated', 'public.deployment_report()', 'EXECUTE'), 'signed-in users cannot read the report');
select ok(has_function_privilege('service_role', 'public.deployment_report()', 'EXECUTE'), 'the server (service role) can');

select is(public.deployment_report() -> 'rls_disabled', '[]'::jsonb, 'every public table has RLS on');
select ok(public.deployment_report() -> 'cron_jobs' @> '[{"name": "purge-chat-history"}, {"name": "purge-rate-limit-events"}]', 'both purge jobs are listed');
select is((public.deployment_report() ->> 'chat_retention_days')::int, 30, 'retention is reported');
select is((public.deployment_report() -> 'uploads_bucket' ->> 'file_size_limit')::bigint, 10485760::bigint, 'the uploads bucket limit is reported');
select is((public.deployment_report() -> 'uploads_bucket' ->> 'public')::boolean, false, 'the uploads bucket is private');

-- A table without RLS shows up (rolled back).
create table public.zz_no_rls_013 (id int);
select ok(public.deployment_report() -> 'rls_disabled' ? 'zz_no_rls_013', 'a table without RLS is named');

select * from finish();
rollback;
