-- PR 3: core tables, row level security, search and replace functions, and the
-- private upload bucket. See docs/plan.md, PR 3.
--
-- Error messages here are fixed codes. They never include file names, text or
-- other user data (CLAUDE.md: no personal data in logs or alerts).

-- pgvector, in the `extensions` schema as Supabase recommends.
create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- is_admin(): true only when the signed-in user's app_metadata.role is 'admin'.
-- app_metadata can only be set with the service role (from our server), never
-- by the user. user_metadata, which users can edit, is deliberately ignored.
-- ---------------------------------------------------------------------------
create function public.is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'role' = 'admin', false)
$$;

-- ---------------------------------------------------------------------------
-- documents: one row per chunk of an uploaded file, with its embedding.
-- ---------------------------------------------------------------------------
create table public.documents (
  id          uuid primary key default gen_random_uuid(),
  file_name   text not null check (btrim(file_name) <> ''),
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references auth.users (id) on delete set null,
  chunk_index integer not null check (chunk_index >= 0),
  content     text not null,
  -- One embedding size for the whole app: 768 (see docs/plan.md, PR 5).
  embedding   extensions.vector(768) not null,
  unique (file_name, chunk_index)
);

comment on table public.documents is
  'Chunks of uploaded shop documents with their embeddings. Read by signed-in staff; written only by admins.';

-- HNSW works on an empty table (unlike ivfflat) and stays accurate as rows grow.
create index documents_embedding_hnsw
  on public.documents using hnsw (embedding extensions.vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- chat_history: each question and answer, private to the user who asked.
-- ---------------------------------------------------------------------------
create table public.chat_history (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  conversation_id uuid not null,
  question        text not null,
  answer          text not null,
  sources         jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  created_at      timestamptz not null default now()
);

comment on table public.chat_history is
  'Questions and answers. Each user can read and add only their own rows.';

-- Loads one conversation in order (chat memory and the chat page).
create index chat_history_user_conversation_created
  on public.chat_history (user_id, conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- Table privileges. Supabase grants every privilege on new public tables to
-- anon and authenticated by default, including TRUNCATE, which row level
-- security does not cover. Take everything away, then grant back only what
-- the policies below allow. No UPDATE on either table.
-- ---------------------------------------------------------------------------
revoke all on table public.documents, public.chat_history from anon, authenticated;
grant select, insert, delete on table public.documents to authenticated;
grant select, insert on table public.chat_history to authenticated;

-- ---------------------------------------------------------------------------
-- Row level security.
-- ---------------------------------------------------------------------------
alter table public.documents enable row level security;
alter table public.chat_history enable row level security;

create policy "Signed-in users can read documents"
  on public.documents for select to authenticated
  using (true);

create policy "Admins can add documents"
  on public.documents for insert to authenticated
  with check ((select public.is_admin()));

create policy "Admins can delete documents"
  on public.documents for delete to authenticated
  using ((select public.is_admin()));

create policy "Users can read their own chats"
  on public.chat_history for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users can add their own chats"
  on public.chat_history for insert to authenticated
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- match_documents: the closest chunks to a question's embedding.
-- security invoker: runs with the caller's rights, so RLS still applies.
-- match_threshold has no default on purpose: the value lives in one place,
-- MATCH_THRESHOLD in src/config/assistant.ts. It comes before match_count
-- because Postgres needs parameters with defaults last; callers pass names.
-- ---------------------------------------------------------------------------
create function public.match_documents(
  query_embedding extensions.vector(768),
  match_threshold double precision,
  match_count integer default 5
)
returns table (
  id          uuid,
  file_name   text,
  uploaded_at timestamptz,
  chunk_index integer,
  content     text,
  similarity  double precision
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if match_count is null or match_count < 1 or match_count > 50 then
    raise exception 'invalid_match_count' using errcode = '22023';
  end if;
  if match_threshold is null or match_threshold < -1 or match_threshold > 1 then
    raise exception 'invalid_match_threshold' using errcode = '22023';
  end if;

  return query
    select d.id, d.file_name, d.uploaded_at, d.chunk_index, d.content,
           1 - (d.embedding operator(extensions.<=>) query_embedding) as similarity
    from public.documents d
    where 1 - (d.embedding operator(extensions.<=>) query_embedding) >= match_threshold
    order by d.embedding operator(extensions.<=>) query_embedding
    limit match_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- replace_document: swaps all chunks of one file for a new version, in one
-- transaction. If anything fails, the old version stays as it was.
-- p_chunks is a JSON array of {"content": text, "embedding": [768 numbers]};
-- array order gives chunk_index 0, 1, 2, ... All new chunks share one
-- uploaded_at. Returns the number of chunks stored.
-- ---------------------------------------------------------------------------
create function public.replace_document(p_file_name text, p_chunks jsonb)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uploaded_at timestamptz := now();
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_file_name is null or btrim(p_file_name) = '' then
    raise exception 'invalid_file_name' using errcode = '22023';
  end if;
  if p_chunks is null or jsonb_typeof(p_chunks) <> 'array' or jsonb_array_length(p_chunks) = 0 then
    raise exception 'invalid_chunks' using errcode = '22023';
  end if;

  -- Two uploads of the same file at once wait for each other instead of
  -- failing on the unique (file_name, chunk_index) constraint.
  perform pg_advisory_xact_lock(hashtextextended('replace_document:' || p_file_name, 0));

  delete from public.documents where file_name = p_file_name;

  insert into public.documents (file_name, uploaded_at, uploaded_by, chunk_index, content, embedding)
  select p_file_name,
         v_uploaded_at,
         auth.uid(),
         (c.ord - 1)::integer,
         c.item ->> 'content',
         (c.item -> 'embedding')::text::extensions.vector(768)
  from jsonb_array_elements(p_chunks) with ordinality as c(item, ord);

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Functions are executable by everyone by default. Only signed-in users may
-- call these; replace_document also checks for an admin itself.
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.match_documents(extensions.vector, double precision, integer) from public, anon;
revoke execute on function public.replace_document(text, jsonb) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.match_documents(extensions.vector, double precision, integer) to authenticated;
grant execute on function public.replace_document(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: private bucket for raw uploads. 10 MB (10 * 1024 * 1024 bytes, the
-- same as MAX_UPLOAD_BYTES) and only the four accepted file types. Admins may
-- upload. No one may read, list, change or delete through the API: only our
-- server, with the service role (which bypasses RLS), reads the files.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'uploads',
  'uploads',
  false,
  10485760,
  array[
    'application/pdf',
    'text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "Admins can upload to the uploads bucket"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and (select public.is_admin()));
