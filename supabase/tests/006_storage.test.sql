-- PR 3: the private uploads bucket.
begin;
select plan(10);

insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'admin@example.com', '{"role":"admin"}'),
  ('00000000-0000-4000-8000-0000000000b1', 'staff@example.com', '{}');

select is((select public from storage.buckets where id = 'uploads'), false, 'the uploads bucket is private');
select is((select file_size_limit from storage.buckets where id = 'uploads'), 10485760::bigint,
  'the uploads bucket allows at most 10 MB (10,485,760 bytes)');
select is(
  (select array(select unnest(allowed_mime_types) order by 1) from storage.buckets where id = 'uploads'),
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain'
  ],
  'only PDF, TXT, DOCX and PPTX are allowed'
);

-- A second, made-up bucket, to check the upload rule covers only 'uploads'.
insert into storage.buckets (id, name, public) values ('made-up-other', 'made-up-other', false);

-- Admin can upload, but cannot list or read back.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated","app_metadata":{"role":"admin"}}', true);
set local role authenticated;
select lives_ok(
  $$insert into storage.objects (bucket_id, name, owner_id) values ('uploads', 'made-up/returns.pdf', '00000000-0000-4000-8000-0000000000a1')$$,
  'admins can upload to uploads');
select is((select count(*)::int from storage.objects where bucket_id = 'uploads'), 0,
  'admins cannot list or read uploads (only the server can)');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('made-up-other', 'x.pdf')$$,
  '42501', null, 'admins cannot upload to any other bucket');
reset role;

-- Staff cannot upload or read.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('uploads', 'made-up/staff.pdf')$$,
  '42501', null, 'staff cannot upload');
select is((select count(*)::int from storage.objects where bucket_id = 'uploads'), 0, 'staff cannot read uploads');
reset role;

-- Anonymous visitors cannot upload or read.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('uploads', 'made-up/anon.pdf')$$,
  '42501', null, 'anonymous visitors cannot upload');
select is((select count(*)::int from storage.objects where bucket_id = 'uploads'), 0, 'anonymous visitors cannot read uploads');
reset role;

select * from finish();
rollback;
