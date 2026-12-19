-- PR 3: replace_document swaps a file's chunks in one go, for admins only.
begin;
-- Start from empty tables, so rows from using the app locally don't change
-- the counts. Everything here is rolled back at the end: local data is kept.
delete from public.documents;
select plan(14);

insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@example.com', '{"role":"admin"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'staff@example.com', '{}');

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.chunks(texts text[], dims int default 768) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('content', t, 'embedding', to_jsonb(array_fill(0.1::real, array[dims]))) order by i)
  from unnest(texts) with ordinality as u(t, i)
$$;
grant execute on all functions in schema tests to anon, authenticated;

-- Admin uploads version 1 of a made-up file (3 chunks) and another file.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","app_metadata":{"role":"admin"}}', true);
set local role authenticated;
select is(public.replace_document('made-up-returns.pdf', tests.chunks(array['v1 a', 'v1 b', 'v1 c'])), 3,
  'first upload stores 3 chunks');
select public.replace_document('made-up-delivery.txt', tests.chunks(array['delivery a']));

-- Version 2 has 2 chunks.
select is(public.replace_document('made-up-returns.pdf', tests.chunks(array['v2 a', 'v2 b'])), 2,
  're-upload stores 2 chunks');
select results_eq(
  $$select chunk_index, content from public.documents where file_name = 'made-up-returns.pdf' order by chunk_index$$,
  $$values (0, 'v2 a'), (1, 'v2 b')$$,
  'only the new version is left, numbered from 0'
);
select is((select count(distinct uploaded_at)::int from public.documents where file_name = 'made-up-returns.pdf'), 1,
  'all chunks of a version share one uploaded_at');
select is((select count(*)::int from public.documents where uploaded_by = '00000000-0000-4000-8000-0000000000a1'), 3,
  'uploaded_by is the admin who uploaded');
select is((select content from public.documents where file_name = 'made-up-delivery.txt'), 'delivery a',
  'other files are untouched');

-- A failure halfway (second chunk has 3,072 dims) leaves version 2 as it was.
select throws_ok(
  $$select public.replace_document('made-up-returns.pdf',
      tests.chunks(array['v3 a']) || tests.chunks(array['v3 b'], 3072))$$,
  '22000', null, 'a bad chunk makes the whole replace fail');
select results_eq(
  $$select content from public.documents where file_name = 'made-up-returns.pdf' order by chunk_index$$,
  array['v2 a', 'v2 b'],
  'after a failed replace the previous version is intact'
);
select throws_ok($$select public.replace_document('made-up-returns.pdf', '[]'::jsonb)$$, '22023', null,
  'an empty chunk list is refused');
select throws_ok($$select public.replace_document(' ', tests.chunks(array['x']))$$, '22023', null,
  'an empty file name is refused');
reset role;

-- Staff (not admin): the call raises and nothing changes.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$select public.replace_document('made-up-returns.pdf', tests.chunks(array['staff']))$$,
  '42501', 'not_admin', 'a non-admin call raises not_admin');
select results_eq(
  $$select content from public.documents where file_name = 'made-up-returns.pdf' order by chunk_index$$,
  array['v2 a', 'v2 b'],
  'a refused call changes nothing'
);
reset role;

-- Anonymous visitors cannot call it at all.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$select public.replace_document('made-up-returns.pdf', tests.chunks(array['anon']))$$,
  '42501', null, 'anonymous visitors cannot replace documents');
reset role;

select is((select count(*)::int from public.documents), 3, 'in total: 2 returns chunks + 1 delivery chunk');

select * from finish();
rollback;
