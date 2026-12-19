-- PR 7: admin document management. One row per uploaded file, and a delete
-- for admins.

-- ---------------------------------------------------------------------------
-- document_files: one row per file, with its upload date, who uploaded it and
-- how many chunks it has. security_invoker: the caller's own rights and row
-- level security apply, exactly as if they read public.documents themselves.
-- All chunks of a file share one uploaded_at and uploaded_by (they are
-- written together by replace_document), so max() just picks that value.
-- ---------------------------------------------------------------------------
create view public.document_files
with (security_invoker = true)
as
select d.file_name,
       max(d.uploaded_at)                          as uploaded_at,
       (array_agg(d.uploaded_by order by d.chunk_index))[1] as uploaded_by,
       count(*)::integer                           as chunk_count
from public.documents d
group by d.file_name;

comment on view public.document_files is
  'One row per uploaded file: name, upload date, uploader, number of chunks. Uses the caller''s rights (security invoker).';

revoke all on public.document_files from anon, authenticated;
grant select on public.document_files to authenticated;

-- ---------------------------------------------------------------------------
-- delete_document: removes every chunk of one file, for admins only. Returns
-- the number of chunks deleted (0 if there was no such file). Waits for an
-- upload of the same file that is being stored at that moment, instead of
-- racing it.
-- ---------------------------------------------------------------------------
create function public.delete_document(p_file_name text)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if p_file_name is null or btrim(p_file_name) = '' then
    raise exception 'invalid_file_name' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('replace_document:' || p_file_name, 0));
  delete from public.documents where file_name = p_file_name;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.delete_document(text) from public, anon;
grant execute on function public.delete_document(text) to authenticated;
