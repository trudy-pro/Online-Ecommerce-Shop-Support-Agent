-- PR 3: who may read and write documents.
begin;
-- Start from empty tables, so rows from using the app locally don't change
-- the counts. Everything here is rolled back at the end: local data is kept.
delete from public.documents;
select plan(14);

-- Made-up users. app_metadata.role on the user's record is what makes an
-- admin; user_metadata (editable by users themselves) and the token must not.
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@example.com', '{"role":"admin"}', '{}'),
  ('00000000-0000-4000-8000-0000000000b1', 'staff@example.com', '{}', '{}'),
  ('00000000-0000-4000-8000-0000000000b2', 'self.made.admin@example.com', '{}', '{"role":"admin"}');

create schema tests;
grant usage on schema tests to anon, authenticated;
create function tests.sign_in(uid uuid, app_role text default null, user_role text default null)
returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object(
    'sub', uid, 'role', 'authenticated',
    'app_metadata', jsonb_strip_nulls(jsonb_build_object('role', app_role)),
    'user_metadata', jsonb_strip_nulls(jsonb_build_object('role', user_role))
  )::text, true)
$$;
create function tests.vec() returns extensions.vector language sql as $$
  select array_fill(0.1::real, array[768])::extensions.vector
$$;
grant execute on all functions in schema tests to anon, authenticated;

insert into public.documents (file_name, chunk_index, content, embedding) values
  ('made-up-returns.pdf', 0, 'Made-up returns text.', tests.vec()),
  ('made-up-returns.pdf', 1, 'More made-up returns text.', tests.vec());

-- Anonymous visitor: sees nothing and can do nothing.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok('select count(*) from public.documents', '42501', null, 'anonymous visitors cannot read documents');
select throws_ok(
  $$insert into public.documents (file_name, chunk_index, content, embedding) values ('x.txt', 0, 'x', tests.vec())$$,
  '42501', null, 'anonymous visitors cannot add documents');
reset role;

-- Staff (signed in, not admin): may read, may not write.
select tests.sign_in('00000000-0000-4000-8000-0000000000b1');
set local role authenticated;
select is(public.is_admin(), false, 'staff are not admins');
select is((select count(*)::int from public.documents), 2, 'staff can read documents');
select throws_ok(
  $$insert into public.documents (file_name, chunk_index, content, embedding) values ('x.txt', 0, 'x', tests.vec())$$,
  '42501', null, 'staff cannot add documents');
delete from public.documents;
select is((select count(*)::int from public.documents), 2, 'staff cannot delete documents (nothing is removed)');
select throws_ok($$update public.documents set content = 'changed'$$, '42501', null, 'staff cannot change documents');
reset role;

-- A user who sets role "admin" in their own user_metadata, and whose token
-- claims admin too, is still not an admin: only their record counts.
select tests.sign_in('00000000-0000-4000-8000-0000000000b2', 'admin', 'admin');
set local role authenticated;
select is(public.is_admin(), false, 'user_metadata or a token claiming admin does not make an admin');
select throws_ok(
  $$insert into public.documents (file_name, chunk_index, content, embedding) values ('x.txt', 0, 'x', tests.vec())$$,
  '42501', null, 'and that user cannot add documents');
reset role;

-- Admin (app_metadata.role = admin on their record): may add and delete, but not change.
select tests.sign_in('00000000-0000-4000-8000-0000000000a1');
set local role authenticated;
select is(public.is_admin(), true, 'app_metadata.role = admin makes an admin');
select lives_ok(
  $$insert into public.documents (file_name, chunk_index, content, embedding) values ('made-up-delivery.txt', 0, 'Made-up delivery text.', tests.vec())$$,
  'admins can add documents');
select throws_ok($$update public.documents set content = 'changed'$$, '42501', null, 'admins cannot change documents either');
delete from public.documents where file_name = 'made-up-returns.pdf';
select is((select count(*)::int from public.documents where file_name = 'made-up-returns.pdf'), 0, 'admins can delete documents');
select is((select count(*)::int from public.documents), 1, 'only the deleted file is gone');
reset role;

select * from finish();
rollback;
