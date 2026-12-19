-- PR 4: a role change takes effect on the next request, even though the
-- person's sign-in token (valid for up to 1 hour) still says what it said.
begin;
-- Start from empty tables, so rows from using the app locally don't change
-- the counts. Everything here is rolled back at the end: local data is kept.
delete from public.documents;
select plan(12);

insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@example.com', '{"provider":"email","role":"admin"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'staff@example.com', '{"provider":"email"}');

insert into public.documents (file_name, chunk_index, content, embedding)
  values ('made-up-returns.pdf', 0, 'Made-up text.', array_fill(0.1::real, array[768])::extensions.vector);

create schema tests;
grant usage on schema tests to authenticated;
create function tests.chunks() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('content', 'new', 'embedding', to_jsonb(array_fill(0.1::real, array[768]))))
$$;
grant execute on all functions in schema tests to authenticated;

select is((select prosecdef from pg_proc where oid = 'public.is_admin()'::regprocedure), true,
  'is_admin reads the user record (security definer)');
select ok((select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.is_admin()'::regprocedure),
  'is_admin runs with an empty search_path');
select ok(not has_table_privilege('authenticated', 'auth.users', 'SELECT'),
  'signed-in users still cannot read auth.users themselves');

-- The admin's token says "admin" and keeps saying it for this whole test.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","app_metadata":{"role":"admin"}}', true);
set local role authenticated;
select is(public.is_admin(), true, 'admin: is_admin is true');
reset role;

-- Remove the admin role from the record (what our server does through the Auth admin API).
update auth.users set raw_app_meta_data = raw_app_meta_data - 'role'
  where id = '00000000-0000-4000-8000-0000000000a1';

set local role authenticated;
select is(public.is_admin(), false, 'role removed: is_admin is false at once, though the token still says admin');
select throws_ok($$select public.replace_document('made-up-returns.pdf', tests.chunks())$$, '42501', 'not_admin',
  'role removed: replace_document is refused');
select throws_ok(
  $$insert into public.documents (file_name, chunk_index, content, embedding)
    values ('x.txt', 0, 'x', array_fill(0.1::real, array[768])::extensions.vector)$$,
  '42501', null, 'role removed: adding documents is refused');
delete from public.documents;
select is((select count(*)::int from public.documents), 1, 'role removed: deleting documents removes nothing');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('uploads', 'made-up/x.pdf')$$, '42501', null,
  'role removed: uploading is refused');
select is((select count(*)::int from public.documents), 1, 'role removed: still able to read, like any staff member');
reset role;

-- Granting works at once too, with a token that never mentioned admin.
update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}'
  where id = '00000000-0000-4000-8000-0000000000b1';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
select is(public.is_admin(), true, 'role granted: is_admin is true at once');
select is(public.replace_document('made-up-returns.pdf', tests.chunks()), 1, 'role granted: replace_document works');
reset role;

select * from finish();
rollback;
