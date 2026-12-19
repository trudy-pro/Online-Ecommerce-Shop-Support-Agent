-- PR 13 (demo): a read-only summary of the settings that must be right on a
-- deployed project, for `npm run deploy:check`. Only the service role (the
-- server's secret key) can call it. Returns settings, never user data.
create function public.deployment_report()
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
    )
  )
$$;

revoke execute on function public.deployment_report() from public, anon, authenticated;
grant execute on function public.deployment_report() to service_role;
