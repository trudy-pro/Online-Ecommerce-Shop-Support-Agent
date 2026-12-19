-- PR 11: chat history retention.
begin;
-- Start from empty chats and ratings; rolled back at the end, so local data is kept.
delete from public.answer_feedback;
delete from public.chat_history;
select plan(24);

insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000000e1', 'admin-012@example.com', '{"role":"admin"}'),
  ('00000000-0000-4000-8000-0000000000e2', 'staff-012@example.com', '{}');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

-- Made-up chats at different ages, all by the staff member.
insert into public.chat_history (id, user_id, conversation_id, question, answer, created_at) values
  ('00000000-0000-4000-8000-00000000c031', '00000000-0000-4000-8000-0000000000e2', gen_random_uuid(), 'Made-up question 31', 'Made-up answer', now() - interval '31 days'),
  ('00000000-0000-4000-8000-00000000c029', '00000000-0000-4000-8000-0000000000e2', gen_random_uuid(), 'Made-up question 29', 'Made-up answer', now() - interval '29 days'),
  ('00000000-0000-4000-8000-00000000c008', '00000000-0000-4000-8000-0000000000e2', gen_random_uuid(), 'Made-up question 8',  'Made-up answer', now() - interval '8 days'),
  ('00000000-0000-4000-8000-00000000c006', '00000000-0000-4000-8000-0000000000e2', gen_random_uuid(), 'Made-up question 6',  'Made-up answer', now() - interval '6 days');
insert into public.answer_feedback (chat_history_id, user_id, rating) values
  ('00000000-0000-4000-8000-00000000c031', '00000000-0000-4000-8000-0000000000e2', 'wrong'),
  ('00000000-0000-4000-8000-00000000c029', '00000000-0000-4000-8000-0000000000e2', 'used');

-- Setup ----------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.app_settings'::regclass), 'RLS is on for app_settings');
select is((select chat_retention_days from public.app_settings), 30, 'chats are kept 30 days by default');
select is((select count(*)::int from public.app_settings), 1, 'there is exactly one settings row');
select is((select schedule from cron.job where jobname = 'purge-chat-history'), '27 3 * * *', 'the purge runs daily');
select ok(not has_function_privilege('authenticated', 'public.purge_chat_history()', 'EXECUTE'), 'signed-in users cannot run the purge');
select ok(not has_function_privilege('anon', 'public.purge_chat_history()', 'EXECUTE'), 'anonymous visitors cannot run the purge');
select throws_ok($$update public.app_settings set chat_retention_days = 0$$, '23514', null, 'retention must be at least 1 day');
select throws_ok($$update public.app_settings set chat_retention_days = 366$$, '23514', null, 'retention is at most 365 days');

-- Who may see and change the setting -------------------------------------------
set local role anon;
select throws_ok($$select * from public.app_settings$$, '42501', null, 'anonymous visitors cannot read settings');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000e2');
select is_empty($$select * from public.app_settings$$, 'staff cannot read settings');
update public.app_settings set chat_retention_days = 365;
select throws_ok($$insert into public.app_settings (id) values (true)$$, '42501', null, 'staff cannot add settings rows');
select throws_ok($$delete from public.app_settings$$, '42501', null, 'staff cannot delete settings');

select pg_temp.as_user('00000000-0000-4000-8000-0000000000e1');
select is((select chat_retention_days from public.app_settings), 30, 'a staff update changes nothing (admins see 30)');
select throws_ok($$update public.app_settings set updated_by = auth.uid()$$, '42501', null, 'only the retention days column can be updated');
select throws_ok($$delete from public.app_settings$$, '42501', null, 'admins cannot delete the settings row either');

-- Purge at 30 days -------------------------------------------------------------
reset role;
select is(public.purge_chat_history(), 1, 'the purge deletes one chat (the 31-day-old one)');
select results_eq(
  $$select id from public.chat_history order by created_at$$,
  $$values ('00000000-0000-4000-8000-00000000c029'::uuid), ('00000000-0000-4000-8000-00000000c008'), ('00000000-0000-4000-8000-00000000c006')$$,
  'chats 29 days old and younger are kept');
select results_eq(
  $$select chat_history_id, rating::text from public.answer_feedback order by rating$$,
  $$values ('00000000-0000-4000-8000-00000000c029'::uuid, 'used'), (null::uuid, 'wrong')$$,
  'the rating of the deleted chat survives, unlinked');
select is(public.purge_chat_history(), 0, 'running it again deletes nothing more');

-- An admin sets 7 days ---------------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000e1');
select lives_ok($$update public.app_settings set chat_retention_days = 7$$, 'an admin can set 7 days');
reset role;
select is(
  (select updated_by from public.app_settings), '00000000-0000-4000-8000-0000000000e1'::uuid,
  'the change records which admin made it');
select is(public.purge_chat_history(), 2, 'with 7 days, the 29- and 8-day-old chats go');
select results_eq(
  $$select id from public.chat_history$$,
  $$values ('00000000-0000-4000-8000-00000000c006'::uuid)$$,
  'the 6-day-old chat is kept');
select is((select count(*)::int from public.answer_feedback where chat_history_id is null), 2, 'both ratings survive');

select * from finish();
rollback;
