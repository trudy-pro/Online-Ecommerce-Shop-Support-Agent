-- PR 10: answer feedback.
begin;
-- Start from empty tables; rolled back at the end, so local data is kept.
delete from public.answer_feedback;
select plan(20);

insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000000e1', 'alice-011@example.com', '{}'),
  ('00000000-0000-4000-8000-0000000000e2', 'bob-011@example.com', '{}'),
  ('00000000-0000-4000-8000-0000000000e3', 'admin-011@example.com', '{"role":"admin"}');

insert into public.chat_history (id, user_id, conversation_id, question, answer) values
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000e1', gen_random_uuid(), 'Made-up question A', 'Made-up answer A'),
  ('00000000-0000-4000-8000-0000000000f2', '00000000-0000-4000-8000-0000000000e2', gen_random_uuid(), 'Made-up question B', 'Made-up answer B');

create function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
$$;

select ok((select relrowsecurity from pg_class where oid = 'public.answer_feedback'::regclass), 'RLS is on for answer_feedback');
select ok(not has_table_privilege('anon', 'public.answer_feedback', 'SELECT'), 'anonymous visitors cannot read feedback');
select ok(not has_function_privilege('anon', 'public.rate_answer(uuid, public.feedback_rating)', 'EXECUTE'), 'anonymous visitors cannot rate');
select hasnt_column('public', 'answer_feedback', 'question', 'feedback holds no question text');

set local role authenticated;

-- Alice rates her own answer, then changes her mind -------------------------
select pg_temp.as_user('00000000-0000-4000-8000-0000000000e1');
select is(public.rate_answer('00000000-0000-4000-8000-0000000000f1', 'wrong'), 'wrong'::public.feedback_rating, 'a user rates their own answer');
select is(public.rate_answer('00000000-0000-4000-8000-0000000000f1', 'used'), 'used'::public.feedback_rating, 'and can change the rating');
select is((select count(*)::int from public.answer_feedback), 1, 'still one rating per answer and person');
select is((select rating::text from public.answer_feedback), 'used', 'the rating is the latest choice');
select throws_ok($$select public.rate_answer('00000000-0000-4000-8000-0000000000f2', 'wrong')$$, 'P0002', 'answer_not_found',
  'a user cannot rate someone else''s answer');
select throws_ok($$select public.rate_answer(gen_random_uuid(), 'wrong')$$, 'P0002', 'answer_not_found',
  'an unknown answer gets the same error');
select throws_ok($$insert into public.answer_feedback (chat_history_id, rating) values ('00000000-0000-4000-8000-0000000000f1', 'wrong')$$,
  '42501', null, 'no direct writes');
select throws_ok($$update public.answer_feedback set rating = 'wrong'$$, '42501', null, 'no direct changes');
select throws_ok($$select * from public.feedback_weekly()$$, '42501', 'not_admin', 'staff cannot see the weekly counts');

-- Bob ------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-4000-8000-0000000000e2');
select is((select count(*)::int from public.answer_feedback), 0, 'a user cannot see other people''s feedback');
select public.rate_answer('00000000-0000-4000-8000-0000000000f2', 'edited');

-- Admin ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-4000-8000-0000000000e3');
select is((select count(*)::int from public.answer_feedback), 0, 'admins see no one''s rows directly either');
select results_eq(
  $$select rating::text, total from public.feedback_weekly() order by rating$$,
  $$values ('edited'::text, 1), ('used', 1)$$,
  'admins see counts per rating for this week');
select is((select count(distinct week)::int from public.feedback_weekly()), 1, 'grouped by week');
select throws_ok($$select * from public.feedback_weekly(0)$$, '22023', 'invalid_weeks', 'the number of weeks is checked');

-- Chat deleted (retention): the rating stays, without the link ----------------------
reset role;
delete from public.chat_history where id = '00000000-0000-4000-8000-0000000000f1';
select is((select count(*)::int from public.answer_feedback where chat_history_id is null), 1,
  'deleting the chat keeps the rating, with chat_history_id set to null');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-8000-0000000000e3');
select is((select sum(total)::int from public.feedback_weekly()), 2, 'and it still counts');
reset role;

select * from finish();
rollback;
