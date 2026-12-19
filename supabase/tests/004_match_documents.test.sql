-- PR 3: match_documents respects the limit, the order and the threshold.
begin;
-- Start from empty tables, so rows from using the app locally don't change
-- the counts. Everything here is rolled back at the end: local data is kept.
delete from public.documents;
select plan(10);

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000b1', 'staff@example.com');

create schema tests;
grant usage on schema tests to anon, authenticated;
-- A unit vector whose cosine similarity with tests.query() is exactly s.
create function tests.vec(s double precision) returns extensions.vector language sql as $$
  select (array[s, sqrt(1 - s * s)] || array_fill(0::double precision, array[766]))::real[]::extensions.vector
$$;
create function tests.query() returns extensions.vector language sql as $$ select tests.vec(1) $$;
grant execute on all functions in schema tests to anon, authenticated;

-- Seven made-up chunks with known similarity to the query.
insert into public.documents (file_name, chunk_index, content, embedding) values
  ('sim-0.95.txt', 0, 'Made-up.', tests.vec(0.95)),
  ('sim-0.30.txt', 0, 'Made-up.', tests.vec(0.30)),
  ('sim-0.80.txt', 0, 'Made-up.', tests.vec(0.80)),
  ('sim-1.00.txt', 0, 'Made-up.', tests.vec(1.00)),
  ('sim-0.50.txt', 0, 'Made-up.', tests.vec(0.50)),
  ('sim-0.65.txt', 0, 'Made-up.', tests.vec(0.65)),
  ('sim-0.10.txt', 0, 'Made-up.', tests.vec(0.10));

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;

select results_eq(
  $$select file_name from public.match_documents(tests.query(), match_threshold => 0)$$,
  array['sim-1.00.txt', 'sim-0.95.txt', 'sim-0.80.txt', 'sim-0.65.txt', 'sim-0.50.txt'],
  'default limit is 5, closest first'
);
select results_eq(
  $$select file_name from public.match_documents(tests.query(), match_threshold => 0, match_count => 2)$$,
  array['sim-1.00.txt', 'sim-0.95.txt'],
  'match_count limits the results'
);
select results_eq(
  $$select file_name from public.match_documents(tests.query(), match_threshold => 0.6, match_count => 10)$$,
  array['sim-1.00.txt', 'sim-0.95.txt', 'sim-0.80.txt', 'sim-0.65.txt'],
  'chunks below the threshold are left out'
);
select is(
  (select count(*)::int from public.match_documents(tests.query(), match_threshold => 0.99)),
  1, 'a high threshold can leave a single match'
);
select is(
  (select count(*)::int from public.match_documents(tests.vec(-1), match_threshold => 0.6)),
  0, 'no match above the threshold returns nothing (the app then gives the not-found reply)'
);
select ok(
  (select abs(similarity - 0.8) < 0.0001 from public.match_documents(tests.query(), match_threshold => 0)
   where file_name = 'sim-0.80.txt'),
  'similarity is cosine similarity'
);
select throws_ok(
  $$select * from public.match_documents(tests.query(), match_threshold => 0, match_count => 0)$$,
  '22023', null, 'match_count below 1 is refused');
select throws_ok(
  $$select * from public.match_documents(tests.query(), match_threshold => 0, match_count => 51)$$,
  '22023', null, 'match_count above 50 is refused');
select throws_ok(
  $$select * from public.match_documents(array_fill(0.1::real, array[3072])::extensions.vector, match_threshold => 0)$$,
  '22000', null, 'a 3,072-dim query embedding is rejected');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$select * from public.match_documents(tests.query(), match_threshold => 0)$$,
  '42501', null, 'anonymous visitors cannot search');
reset role;

select * from finish();
rollback;
