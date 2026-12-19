-- PR 3: each user sees and adds only their own chats.
begin;
-- Start from empty tables, so rows from using the app locally don't change
-- the counts. Everything here is rolled back at the end: local data is kept.
delete from public.chat_history;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000c1', 'staff.one@example.com'),
  ('00000000-0000-4000-8000-0000000000c2', 'staff.two@example.com');

create schema tests;
grant usage on schema tests to authenticated;
create function tests.sign_in(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on all functions in schema tests to authenticated;

-- User one adds a chat; user_id is filled in from the session.
select tests.sign_in('00000000-0000-4000-8000-0000000000c1');
set local role authenticated;
select lives_ok(
  $$insert into public.chat_history (conversation_id, question, answer)
    values ('00000000-0000-4000-8000-00000000d001', 'Made-up question one?', 'Made-up answer one.')$$,
  'a user can add their own chat');
select is((select user_id from public.chat_history), '00000000-0000-4000-8000-0000000000c1'::uuid,
  'user_id defaults to the signed-in user');
select throws_ok(
  $$insert into public.chat_history (user_id, conversation_id, question, answer)
    values ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-00000000d002', 'Forged?', 'Forged.')$$,
  '42501', null, 'a user cannot add a chat in someone else''s name');
select throws_ok($$update public.chat_history set answer = 'changed'$$, '42501', null, 'a user cannot change chats');
select throws_ok($$delete from public.chat_history$$, '42501', null, 'a user cannot delete chats');
reset role;

-- User two adds their own and cannot see user one's.
select tests.sign_in('00000000-0000-4000-8000-0000000000c2');
set local role authenticated;
insert into public.chat_history (conversation_id, question, answer)
  values ('00000000-0000-4000-8000-00000000d002', 'Made-up question two?', 'Made-up answer two.');
select is((select count(*)::int from public.chat_history), 1, 'user two sees exactly one chat');
select results_eq('select question from public.chat_history', array['Made-up question two?'], 'and it is their own');
select is(
  (select count(*)::int from public.chat_history where user_id = '00000000-0000-4000-8000-0000000000c1'),
  0, 'user two cannot read user one''s chats');
reset role;

-- Anonymous visitors see nothing.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok('select count(*) from public.chat_history', '42501', null, 'anonymous visitors cannot read chats');
reset role;

select is((select count(*)::int from public.chat_history), 2, 'both chats were stored');

select * from finish();
rollback;
