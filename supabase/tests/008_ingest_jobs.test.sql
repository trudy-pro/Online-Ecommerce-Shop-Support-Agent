-- PR 6: upload jobs. Admins can read them, nobody else; only the server
-- (service role) writes, claims jobs and stores a job's chunks.
begin;
-- Start from empty tables, so rows from using the app locally don't change
-- the counts. Everything here is rolled back at the end: local data is kept.
delete from public.documents;
delete from public.ingest_jobs;
select plan(22);

insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin-008@example.com', '{"role":"admin"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'staff-008@example.com', '{}');

insert into public.ingest_jobs (id, file_name, storage_path, created_by) values
  ('00000000-0000-4000-8000-0000000000c1', 'made-up-delivery.txt', '00000000-0000-4000-8000-0000000000c1.txt', '00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000c2', 'made-up-returns.txt',  '00000000-0000-4000-8000-0000000000c2.txt', '00000000-0000-4000-8000-0000000000a1');

-- Table setup ---------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.ingest_jobs'::regclass), 'RLS is on for ingest_jobs');
select throws_ok(
  $$insert into public.ingest_jobs (file_name, storage_path, error_code) values ('x.txt', 'p1', 'Not A Code!')$$,
  '23514', null, 'error_code must be a code, never free text');
select throws_ok(
  $$insert into public.ingest_jobs (file_name, storage_path) values ('   ', 'p2')$$,
  '23514', null, 'a blank file name is refused');

-- Who can read --------------------------------------------------------------
set local role anon;
select throws_ok($$select count(*) from public.ingest_jobs$$, '42501', null, 'anonymous visitors cannot read jobs');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.ingest_jobs), 0, 'staff see no jobs');
select throws_ok($$update public.ingest_jobs set status = 'done'$$, '42501', null, 'staff cannot change jobs');
select throws_ok($$select public.claim_ingest_job('00000000-0000-4000-8000-0000000000c1', 1)$$, '42501', null, 'staff cannot claim jobs');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select is((select count(*)::int from public.ingest_jobs), 2, 'admins see all jobs');
select throws_ok($$insert into public.ingest_jobs (file_name, storage_path) values ('x.txt', 'p3')$$, '42501', null, 'admins cannot create jobs directly');
select throws_ok($$update public.ingest_jobs set status = 'done'$$, '42501', null, 'admins cannot change jobs directly');
select throws_ok($$select public.claim_ingest_job('00000000-0000-4000-8000-0000000000c1', 1)$$, '42501', null, 'admins cannot claim jobs');
select throws_ok(
  $$select public.replace_document_for_job('00000000-0000-4000-8000-0000000000c1', '[]'::jsonb)$$,
  '42501', null, 'admins cannot store chunks for a job (only the server can)');
reset role;

-- Claiming (as the server) ---------------------------------------------------
set local role service_role;
select is((select status::text from public.claim_ingest_job('00000000-0000-4000-8000-0000000000c1', 1)), 'processing', 'attempt 1 claims a queued job');
select is((select count(*)::int from public.claim_ingest_job('00000000-0000-4000-8000-0000000000c1', 1)), 0, 'a duplicate delivery is refused while the lease is live');
select is((select count(*)::int from public.claim_ingest_job('00000000-0000-4000-8000-0000000000c1', 2)), 0, 'a later attempt is refused too while the lease is live');

update public.ingest_jobs set status = 'retrying', lease_until = null where id = '00000000-0000-4000-8000-0000000000c1';
select is((select count(*)::int from public.claim_ingest_job('00000000-0000-4000-8000-0000000000c1', 1)), 0, 'an older attempt cannot claim after a newer one ran');
select is((select attempt from public.claim_ingest_job('00000000-0000-4000-8000-0000000000c1', 2)), 2, 'attempt 2 claims a retrying job');

update public.ingest_jobs set lease_until = now() - interval '1 minute' where id = '00000000-0000-4000-8000-0000000000c1';
select is((select count(*)::int from public.claim_ingest_job('00000000-0000-4000-8000-0000000000c1', 3)), 1, 'an expired lease can be taken over');

-- Storing chunks (as the server) ---------------------------------------------
select throws_ok(
  $$select public.replace_document_for_job('00000000-0000-4000-8000-0000000000c2', jsonb_build_array(jsonb_build_object('content', 'x', 'embedding', array_fill(0.1, array[768]))))$$,
  '55000', 'job_not_claimed', 'chunks cannot be stored for a job that is not claimed');

select is(
  public.replace_document_for_job('00000000-0000-4000-8000-0000000000c1', jsonb_build_array(
    jsonb_build_object('content', 'Made-up chunk one.', 'embedding', array_fill(0.1, array[768])),
    jsonb_build_object('content', 'Made-up chunk two.', 'embedding', array_fill(0.2, array[768])))),
  2, 'a claimed job stores its chunks');
select is(
  (select array_agg(distinct uploaded_by)::text from public.documents where file_name = 'made-up-delivery.txt'),
  '{00000000-0000-4000-8000-0000000000a1}', 'chunks are credited to the admin who uploaded the file');

update public.ingest_jobs set lease_until = now() - interval '1 second' where id = '00000000-0000-4000-8000-0000000000c1';
select throws_ok(
  $$select public.replace_document_for_job('00000000-0000-4000-8000-0000000000c1', jsonb_build_array(jsonb_build_object('content', 'x', 'embedding', array_fill(0.1, array[768]))))$$,
  '55000', 'job_not_claimed', 'a worker whose lease ran out cannot store chunks');
reset role;

select * from finish();
rollback;
