-- PR 6: upload jobs. One row per uploaded file, tracking its way from the raw
-- upload to stored chunks. Error columns hold codes, never file text.

create type public.ingest_status as enum ('queued', 'processing', 'retrying', 'done', 'failed');

create table public.ingest_jobs (
  id           uuid primary key default gen_random_uuid(),
  file_name    text not null check (btrim(file_name) <> '' and char_length(file_name) <= 200),
  storage_path text not null unique,
  status       public.ingest_status not null default 'queued',
  attempt      integer not null default 0 check (attempt >= 0),
  error_code   text check (error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  chunk_count  integer check (chunk_count >= 0),
  lease_until  timestamptz,
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.ingest_jobs is
  'Upload jobs: queued, processing, retrying, done or failed. Admins can read them; only the server writes.';

create index ingest_jobs_status_lease on public.ingest_jobs (status, lease_until);
create index ingest_jobs_created_at on public.ingest_jobs (created_at desc);

-- Only admins may read jobs; nobody but the server (service role, which
-- bypasses RLS) may write them.
revoke all on table public.ingest_jobs from anon, authenticated;
grant select on table public.ingest_jobs to authenticated;
alter table public.ingest_jobs enable row level security;

create policy "Admins can read upload jobs"
  on public.ingest_jobs for select to authenticated
  using ((select public.is_admin()));

create function public.touch_ingest_job() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger ingest_jobs_touch before update on public.ingest_jobs
  for each row execute function public.touch_ingest_job();
revoke execute on function public.touch_ingest_job() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- claim_ingest_job: the worker takes a job for one attempt. Sets processing
-- and a 15-minute lease. Refused (returns no row) if the job is finished, if
-- another delivery holds a live lease, or if this attempt already ran (a
-- retrying job needs a later attempt).
-- ---------------------------------------------------------------------------
create function public.claim_ingest_job(p_job_id uuid, p_attempt integer)
returns setof public.ingest_jobs
language sql
volatile
security invoker
set search_path = ''
as $$
  update public.ingest_jobs
     set status = 'processing', attempt = p_attempt, lease_until = now() + interval '15 minutes', error_code = null
   where id = p_job_id
     and p_attempt >= 1
     and (status = 'queued'
          or (status = 'retrying' and p_attempt > attempt)
          or (status = 'processing' and lease_until < now() and p_attempt >= attempt))
  returning *
$$;

-- ---------------------------------------------------------------------------
-- replace_document_for_job: the upload worker (service role) stores a job's
-- chunks under the job's file name, credited to the admin who uploaded it,
-- only while it holds the job's lease. Same steps as replace_document (PR 3):
-- one transaction, old version deleted, new one inserted with one uploaded_at.
-- Only the server can call it.
-- ---------------------------------------------------------------------------
create function public.replace_document_for_job(p_job_id uuid, p_chunks jsonb)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_job public.ingest_jobs;
  v_uploaded_at timestamptz := now();
  v_count integer;
begin
  select * into v_job from public.ingest_jobs where id = p_job_id for update;
  if not found or v_job.status <> 'processing' or v_job.lease_until < now() then
    raise exception 'job_not_claimed' using errcode = '55000';
  end if;
  if p_chunks is null or jsonb_typeof(p_chunks) <> 'array' or jsonb_array_length(p_chunks) = 0 then
    raise exception 'invalid_chunks' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('replace_document:' || v_job.file_name, 0));
  delete from public.documents where file_name = v_job.file_name;

  insert into public.documents (file_name, uploaded_at, uploaded_by, chunk_index, content, embedding)
  select v_job.file_name, v_uploaded_at, v_job.created_by, (c.ord - 1)::integer, c.item ->> 'content',
         (c.item -> 'embedding')::text::extensions.vector(768)
  from jsonb_array_elements(p_chunks) with ordinality as c(item, ord);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.claim_ingest_job(uuid, integer) from public, anon, authenticated;
revoke execute on function public.replace_document_for_job(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.claim_ingest_job(uuid, integer) to service_role;
grant execute on function public.replace_document_for_job(uuid, jsonb) to service_role;
