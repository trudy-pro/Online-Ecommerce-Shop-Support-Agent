-- Table and function rights for the database roles, written out in full.
--
-- Why: Supabase projects created now no longer grant SELECT, INSERT, UPDATE
-- and DELETE on new public tables to service_role automatically (they keep
-- only TRUNCATE, REFERENCES and TRIGGER). Local Supabase still grants
-- everything, so uploads worked locally but failed on the hosted demo with
-- "permission denied" (shown as "The database didn't respond").
--
-- What the server really does with the secret key (service_role):
--   ingest_jobs  insert + read the new id      src/app/api/ingest/route.ts
--                read, update                  src/lib/ingest/worker.ts (settle), sweeper.ts
--                update (via claim_ingest_job) src/lib/ingest/worker.ts
--   documents    read, delete, insert          replace_document_for_job (security invoker)
--   functions    claim_ingest_job, replace_document_for_job, deployment_report
-- Nothing else: chat, feedback, rate limits, settings and the document list
-- run with the signed-in user's session (RLS applies) or through security
-- definer functions. Storage and Auth admin calls don't use these grants.
--
-- authenticated already gets only explicit grants (earlier migrations revoke
-- everything first); they are listed here too, unchanged, so deploy:check can
-- verify them. anon gets nothing. Row level security stays on everywhere.

-- ---------------------------------------------------------------------------
-- required_role_grants: the one list of rights the app needs. Used by
-- apply_role_grants() below and by deployment_report() (deploy:check).
-- ---------------------------------------------------------------------------
create function public.required_role_grants()
returns table (role_name text, kind text, object_name text, column_name text, privilege text)
language sql
immutable
set search_path = ''
as $$
  values
    -- service_role: the server, with the secret key.
    ('service_role', 'table', 'public.ingest_jobs', null, 'SELECT'),
    ('service_role', 'table', 'public.ingest_jobs', null, 'INSERT'),
    ('service_role', 'table', 'public.ingest_jobs', null, 'UPDATE'),
    ('service_role', 'table', 'public.documents', null, 'SELECT'),
    ('service_role', 'table', 'public.documents', null, 'INSERT'),
    ('service_role', 'table', 'public.documents', null, 'DELETE'),
    ('service_role', 'function', 'public.claim_ingest_job(uuid, integer)', null, 'EXECUTE'),
    ('service_role', 'function', 'public.replace_document_for_job(uuid, jsonb)', null, 'EXECUTE'),
    ('service_role', 'function', 'public.deployment_report()', null, 'EXECUTE'),
    -- authenticated: staff and admins, through their own session (RLS applies).
    ('authenticated', 'table', 'public.documents', null, 'SELECT'),
    ('authenticated', 'table', 'public.documents', null, 'INSERT'),
    ('authenticated', 'table', 'public.documents', null, 'DELETE'),
    ('authenticated', 'table', 'public.chat_history', null, 'SELECT'),
    ('authenticated', 'table', 'public.chat_history', null, 'INSERT'),
    ('authenticated', 'table', 'public.ingest_jobs', null, 'SELECT'),
    ('authenticated', 'table', 'public.document_files', null, 'SELECT'),
    ('authenticated', 'table', 'public.answer_feedback', null, 'SELECT'),
    ('authenticated', 'table', 'public.app_settings', null, 'SELECT'),
    ('authenticated', 'column', 'public.app_settings', 'chat_retention_days', 'UPDATE'),
    ('authenticated', 'function', 'public.is_admin()', null, 'EXECUTE'),
    ('authenticated', 'function', 'public.match_documents(extensions.vector, double precision, integer)', null, 'EXECUTE'),
    ('authenticated', 'function', 'public.replace_document(text, jsonb)', null, 'EXECUTE'),
    ('authenticated', 'function', 'public.delete_document(text)', null, 'EXECUTE'),
    ('authenticated', 'function', 'public.check_rate_limit(text)', null, 'EXECUTE'),
    ('authenticated', 'function', 'public.rate_answer(uuid, public.feedback_rating)', null, 'EXECUTE'),
    ('authenticated', 'function', 'public.feedback_weekly(integer)', null, 'EXECUTE')
$$;

comment on function public.required_role_grants() is
  'The table, column and function rights the app needs, per role. Applied by apply_role_grants(); checked by deployment_report().';

-- ---------------------------------------------------------------------------
-- apply_role_grants: grants exactly the list above. Safe to run again.
-- Only the migration (postgres) runs it.
-- ---------------------------------------------------------------------------
create function public.apply_role_grants()
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  g record;
begin
  for g in select * from public.required_role_grants() loop
    if g.kind = 'table' then
      execute format('grant %s on table %s to %I', g.privilege, g.object_name, g.role_name);
    elsif g.kind = 'column' then
      execute format('grant %s (%I) on table %s to %I', g.privilege, g.column_name, g.object_name, g.role_name);
    elsif g.kind = 'function' then
      execute format('grant execute on function %s to %I', g.object_name, g.role_name);
    else
      raise exception 'unknown_grant_kind' using errcode = '22023';
    end if;
  end loop;
end;
$$;

select public.apply_role_grants();

revoke execute on function public.required_role_grants() from public, anon, authenticated, service_role;
revoke execute on function public.apply_role_grants() from public, anon, authenticated, service_role;

-- Nobody needs the rate-limit event counter directly: check_rate_limit()
-- writes as its owner. Locally anon and signed-in users got it automatically.
revoke all on all sequences in schema public from anon, authenticated;

-- From now on, local Supabase behaves like a new hosted project: new tables
-- and sequences made by migrations get no automatic rights, and new functions
-- none for these roles by name. Each migration grants what it needs (and adds
-- it to required_role_grants). Postgres itself still lets PUBLIC run a new
-- function, so every migration revokes that explicitly, as all do; the
-- report's anon_grants list catches one that forgets.
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke execute on functions from anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- deployment_report: also reports rights that are missing, and anything
-- anon can reach. Same shape as before plus two lists.
-- ---------------------------------------------------------------------------
create or replace function public.deployment_report()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'rls_disabled', coalesce((
      select jsonb_agg(c.relname order by c.relname)
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
    ), '[]'::jsonb),
    'cron_jobs', coalesce((
      select jsonb_agg(jsonb_build_object('name', j.jobname, 'schedule', j.schedule, 'active', j.active) order by j.jobname)
        from cron.job j
    ), '[]'::jsonb),
    'rate_limits', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', r.bucket, 'max', r.max_events, 'window_seconds', r.window_seconds)
                       order by r.bucket, r.window_seconds)
        from public.rate_limit_rules r
    ), '[]'::jsonb),
    'chat_retention_days', (select s.chat_retention_days from public.app_settings s),
    'uploads_bucket', (
      select jsonb_build_object('public', b.public, 'file_size_limit', b.file_size_limit, 'allowed_mime_types', to_jsonb(b.allowed_mime_types))
        from storage.buckets b where b.id = 'uploads'
    ),
    -- e.g. "service_role INSERT on public.ingest_jobs"
    'missing_grants', coalesce((
      select jsonb_agg(
               g.role_name || ' ' || g.privilege || ' on ' || g.object_name
               || coalesce(' (' || g.column_name || ')', '')
               order by g.role_name, g.object_name, g.privilege)
        from public.required_role_grants() g
       where not case g.kind
               when 'table' then has_table_privilege(g.role_name, g.object_name, g.privilege)
               when 'column' then has_column_privilege(g.role_name, g.object_name, g.column_name, g.privilege)
               else has_function_privilege(g.role_name, g.object_name, 'EXECUTE')
             end
    ), '[]'::jsonb),
    -- Anything anonymous visitors could use in public: must stay empty.
    'anon_grants', coalesce((
      select jsonb_agg(x.what order by x.what) from (
        select c.relname::text as what
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p', 'f', 'S')
           and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
           and (
             (c.relkind <> 'S' and has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'))
             or (c.relkind = 'S' and has_sequence_privilege('anon', c.oid, 'USAGE, SELECT, UPDATE'))
           )
        union all
        select p.oid::regprocedure::text
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
           and has_function_privilege('anon', p.oid, 'EXECUTE')
      ) x
    ), '[]'::jsonb)
  )
$$;
