-- Role grants (20261226120000_role_grants.sql). Local Supabase grants every
-- role everything on new tables; new hosted projects don't. This test first
-- takes those automatic grants away, so the database looks like the hosted
-- demo, then applies the migration's grants and checks that the server's
-- real work succeeds, that nothing more is allowed, and that anon has nothing.
-- Without the migration it fails: apply_role_grants() doesn't exist.
begin;
select plan(30);

-- 1. Like a new hosted project: no automatic rights.
revoke all on all tables in schema public from service_role;
revoke all on all sequences in schema public from anon, authenticated, service_role;
revoke all on all functions in schema public from service_role;

select ok(public.deployment_report() -> 'missing_grants' ? 'service_role INSERT on public.ingest_jobs',
          'without the grants, the report names what the server is missing (the hosted demo''s state)');

-- 2. The migration's grants.
select public.apply_role_grants();
select is(public.deployment_report() -> 'missing_grants', '[]'::jsonb, 'after apply_role_grants() nothing is missing');
select is(public.deployment_report() -> 'anon_grants', '[]'::jsonb, 'anon can reach nothing in public');

-- 3. Exactly these rights, nothing more.
create temporary table zz_privs as
  select c.relname::text as obj, p.priv
    from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as p(priv)
   where n.nspname = 'public' and c.relkind in ('r', 'v')
     and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e');

select set_eq(
  $$ select relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'v')
        and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e') $$,
  array['documents', 'chat_history', 'ingest_jobs', 'document_files', 'rate_limit_rules', 'rate_limit_events', 'answer_feedback', 'app_settings'],
  'these are all the public tables and views (a new one must be added to required_role_grants and here)'
);
select set_eq(
  $$ select obj || ' ' || priv from zz_privs where has_table_privilege('service_role', 'public.' || obj, priv) $$,
  array['ingest_jobs SELECT', 'ingest_jobs INSERT', 'ingest_jobs UPDATE', 'documents SELECT', 'documents INSERT', 'documents DELETE'],
  'service_role: only what the server does (upload jobs; documents through replace_document_for_job)'
);
select set_eq(
  $$ select obj || ' ' || priv from zz_privs where has_table_privilege('authenticated', 'public.' || obj, priv) $$,
  array['documents SELECT', 'documents INSERT', 'documents DELETE', 'chat_history SELECT', 'chat_history INSERT',
        'ingest_jobs SELECT', 'document_files SELECT', 'answer_feedback SELECT', 'app_settings SELECT'],
  'authenticated: only its explicit grants (RLS narrows them further)'
);
select ok(has_column_privilege('authenticated', 'public.app_settings', 'chat_retention_days', 'UPDATE'),
          'authenticated may update only the retention setting column (admins, by RLS)');
select is_empty($$ select 1 from zz_privs where has_table_privilege('anon', 'public.' || obj, priv) $$, 'anon: no table rights');

select set_eq(
  $$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('service_role', p.oid, 'EXECUTE')
        and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e') $$,
  array['claim_ingest_job(uuid,integer)', 'replace_document_for_job(uuid,jsonb)', 'deployment_report()'],
  'service_role may run only the worker''s two functions and the deployment report'
);
select set_eq(
  $$ select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'EXECUTE')
        and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e') $$,
  array['is_admin()', 'match_documents(vector,double precision,integer)', 'replace_document(text,jsonb)',
        'delete_document(text)', 'check_rate_limit(text)', 'rate_answer(uuid,feedback_rating)', 'feedback_weekly(integer)'],
  'authenticated may run only its own functions'
);
select ok(not has_function_privilege('authenticated', 'public.apply_role_grants()', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.apply_role_grants()', 'EXECUTE')
          and not has_function_privilege('service_role', 'public.required_role_grants()', 'EXECUTE'),
          'only the migration can apply grants');
select is_empty(
  $$ select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'S'
        and (has_sequence_privilege('anon', c.oid, 'USAGE, SELECT, UPDATE') or has_sequence_privilege('authenticated', c.oid, 'USAGE, SELECT, UPDATE')) $$,
  'nobody signed in or anonymous can use the rate-limit counter directly'
);

-- 4. The server's real work, as service_role, with only these rights.
set local role service_role;

select lives_ok($$ insert into public.ingest_jobs (file_name, storage_path) values ('zz-014.txt', 'zz-014/a.txt') $$,
                'upload: the server creates the job');
select isnt_empty($$ select id from public.ingest_jobs where storage_path = 'zz-014/a.txt' $$, 'upload: and reads its id');
select isnt_empty($$ select * from public.claim_ingest_job((select id from public.ingest_jobs where storage_path = 'zz-014/a.txt'), 1) $$,
                  'worker: claims the job');
select is(public.replace_document_for_job(
            (select id from public.ingest_jobs where storage_path = 'zz-014/a.txt'),
            jsonb_build_array(jsonb_build_object('content', 'Made-up delivery text.', 'embedding', to_jsonb(array_fill(0.1::float8, array[768]))))),
          1, 'worker: stores the chunks');
select is(public.replace_document_for_job(
            (select id from public.ingest_jobs where storage_path = 'zz-014/a.txt'),
            jsonb_build_array(
              jsonb_build_object('content', 'Made-up delivery text, new.', 'embedding', to_jsonb(array_fill(0.2::float8, array[768]))),
              jsonb_build_object('content', 'Made-up second chunk.', 'embedding', to_jsonb(array_fill(0.3::float8, array[768]))))),
          2, 'worker: a re-upload replaces the old chunks');
select lives_ok($$ update public.ingest_jobs set status = 'done', chunk_count = 2, lease_until = null where storage_path = 'zz-014/a.txt' $$,
                'worker: settles the job');
select isnt_empty($$ select storage_path, status from public.ingest_jobs where storage_path in ('zz-014/a.txt') $$, 'sweeper: reads jobs');
select lives_ok($$ select public.deployment_report() $$, 'deploy:check: the report runs');

select throws_ok($$ select 1 from public.chat_history limit 1 $$, '42501', null, 'service_role cannot read chats');
select throws_ok($$ select 1 from public.answer_feedback limit 1 $$, '42501', null, 'nor feedback');
select throws_ok($$ select 1 from public.app_settings limit 1 $$, '42501', null, 'nor settings');
select throws_ok($$ select 1 from public.rate_limit_events limit 1 $$, '42501', null, 'nor rate-limit events');
select throws_ok($$ update public.documents set content = 'x' $$, '42501', null, 'it cannot edit chunks in place');
select throws_ok($$ truncate public.ingest_jobs $$, '42501', null, 'nor empty a table');
select throws_ok($$ select public.apply_role_grants() $$, '42501', null, 'nor change grants');

reset role;

-- 5. New tables get no automatic rights locally either, like hosted.
create table public.zz_new_014 (id int);
select ok(not has_table_privilege('service_role', 'public.zz_new_014', 'SELECT')
          and not has_table_privilege('authenticated', 'public.zz_new_014', 'SELECT')
          and not has_table_privilege('anon', 'public.zz_new_014', 'SELECT'),
          'a new table gets no automatic rights (as on a new hosted project)');
-- Postgres lets PUBLIC run a new function unless the migration revokes it;
-- the report (deploy:check) names any that slipped through.
create function public.zz_new_fn_014() returns int language sql as 'select 1';
select ok(public.deployment_report() -> 'anon_grants' ? 'public.zz_new_fn_014()', 'the report names a function anon could run');
revoke execute on function public.zz_new_fn_014() from public;
select is(public.deployment_report() -> 'anon_grants', '[]'::jsonb, 'and is empty again once it is revoked');

select * from finish();
rollback;
