-- PR 7: the document_files view and delete_document.
begin;
-- Start from empty tables, so rows from using the app locally don't change
-- the counts. Everything here is rolled back at the end: local data is kept.
delete from public.documents;
select plan(18);

insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin-009@example.com', '{"role":"admin"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'staff-009@example.com', '{}');

-- Two made-up files: 3 chunks and 1 chunk, uploaded by the admin.
insert into public.documents (file_name, uploaded_at, uploaded_by, chunk_index, content, embedding)
select 'made-up-returns.pdf', '2026-12-01 10:00+00', '00000000-0000-4000-8000-0000000000a1', i, 'returns ' || i,
       array_fill(0.1, array[768])::extensions.vector(768)
from generate_series(0, 2) as i;
insert into public.documents (file_name, uploaded_at, uploaded_by, chunk_index, content, embedding)
values ('made-up-delivery.txt', '2026-12-02 09:00+00', '00000000-0000-4000-8000-0000000000a1', 0, 'delivery 0',
        array_fill(0.1, array[768])::extensions.vector(768));

-- The view --------------------------------------------------------------------
select ok(
  (select 'security_invoker=true' = any (reloptions) from pg_class where oid = 'public.document_files'::regclass),
  'document_files uses the caller''s rights (security invoker)');
select ok(not has_table_privilege('anon', 'public.document_files', 'SELECT'), 'anonymous visitors cannot read document_files');
select ok(not has_function_privilege('anon', 'public.delete_document(text)', 'EXECUTE'), 'anonymous visitors cannot call delete_document');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select results_eq(
  $$select file_name, uploaded_at, uploaded_by, chunk_count from public.document_files order by file_name$$,
  $$values ('made-up-delivery.txt'::text, '2026-12-02 09:00+00'::timestamptz, '00000000-0000-4000-8000-0000000000a1'::uuid, 1),
           ('made-up-returns.pdf'::text,  '2026-12-01 10:00+00'::timestamptz, '00000000-0000-4000-8000-0000000000a1'::uuid, 3)$$,
  'one row per file, with its date, uploader and chunk count');
select ok(not has_table_privilege('authenticated', 'public.document_files', 'INSERT,UPDATE,DELETE'), 'the view is read-only');

-- Staff: can read (like the documents themselves), cannot delete ---------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.document_files), 2, 'staff can see which files exist');
select throws_ok($$select public.delete_document('made-up-returns.pdf')$$, '42501', 'not_admin', 'staff cannot delete a document');
select is((select count(*)::int from public.documents where file_name = 'made-up-returns.pdf'), 3, 'nothing was deleted by staff');
delete from public.documents where file_name = 'made-up-returns.pdf';
select is((select count(*)::int from public.documents where file_name = 'made-up-returns.pdf'), 3,
  'staff cannot delete chunks directly either (row level security)');

-- A user whose admin role was removed is staff from the next query on.
reset role;
update auth.users set raw_app_meta_data = '{}' where id = '00000000-0000-4000-8000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","app_metadata":{"role":"admin"}}', true);
select throws_ok($$select public.delete_document('made-up-returns.pdf')$$, '42501', 'not_admin',
  'a removed admin cannot delete, even with an old token that still says admin');
reset role;
update auth.users set raw_app_meta_data = '{"role":"admin"}' where id = '00000000-0000-4000-8000-0000000000a1';

-- Admins --------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select throws_ok($$select public.delete_document('  ')$$, '22023', 'invalid_file_name', 'a blank file name is refused');
select is(public.delete_document('not-there.pdf'), 0, 'deleting an unknown file deletes nothing');
select is(public.delete_document('made-up-returns.pdf'), 3, 'an admin deletes all chunks of a file');
select is((select count(*)::int from public.documents where file_name = 'made-up-returns.pdf'), 0, 'the file''s chunks are gone');
select is((select count(*)::int from public.documents where file_name = 'made-up-delivery.txt'), 1, 'other files are untouched');
select is((select count(*)::int from public.document_files), 1, 'the view no longer lists it');
select is(
  (select count(*)::int from public.match_documents(array_fill(0.1, array[768])::extensions.vector(768), -1, 50)
   where file_name = 'made-up-returns.pdf'),
  0, 'search no longer finds the deleted file');
select is(
  (select count(*)::int from public.match_documents(array_fill(0.1, array[768])::extensions.vector(768), -1, 50)),
  1, 'search still finds the other file');
reset role;

select * from finish();
rollback;
