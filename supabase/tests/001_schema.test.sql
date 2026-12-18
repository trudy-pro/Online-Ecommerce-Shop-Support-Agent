-- PR 3: tables, columns, indexes, privileges and functions are as planned.
begin;
select plan(26);

select has_extension('extensions', 'vector', 'pgvector is installed in the extensions schema');

select has_table('public', 'documents', 'documents table exists');
select has_table('public', 'chat_history', 'chat_history table exists');

select ok(
  (select atttypid = 'extensions.vector'::regtype and atttypmod = 768 from pg_attribute
   where attrelid = 'public.documents'::regclass and attname = 'embedding'),
  'documents.embedding is vector(768)'
);
select col_not_null('public', 'documents', 'embedding', 'every chunk must have an embedding');
select col_is_unique('public', 'documents', array['file_name', 'chunk_index'], 'one row per file and chunk number');

select ok(
  (select indexdef ~ 'USING hnsw \(embedding (extensions\.)?vector_cosine_ops\)'
   from pg_indexes where schemaname = 'public' and indexname = 'documents_embedding_hnsw'),
  'documents has an HNSW cosine index on embedding'
);
select has_index('public', 'chat_history', 'chat_history_user_conversation_created',
  array['user_id', 'conversation_id', 'created_at'], 'chat_history is indexed by user, conversation, time');

-- Row level security is on for every table in public.
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0,
  'RLS is on for every table in public'
);
select ok((select relrowsecurity from pg_class where oid = 'public.documents'::regclass), 'RLS is on for documents');
select ok((select relrowsecurity from pg_class where oid = 'public.chat_history'::regclass), 'RLS is on for chat_history');

-- No updates on either table: no UPDATE (or ALL) policy, and no privilege.
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public' and tablename in ('documents', 'chat_history') and cmd in ('UPDATE', 'ALL')),
  0,
  'no policy allows updates'
);
select ok(not has_table_privilege('authenticated', 'public.documents', 'UPDATE'), 'signed-in users cannot update documents');
select ok(not has_table_privilege('authenticated', 'public.chat_history', 'UPDATE'), 'signed-in users cannot update chats');
select ok(not has_table_privilege('authenticated', 'public.chat_history', 'DELETE'), 'signed-in users cannot delete chats');

-- TRUNCATE ignores RLS, so no app role may have it.
select ok(not has_table_privilege('authenticated', 'public.documents', 'TRUNCATE'), 'signed-in users cannot truncate documents');
select ok(not has_table_privilege('authenticated', 'public.chat_history', 'TRUNCATE'), 'signed-in users cannot truncate chats');

-- Anonymous visitors get nothing at all.
select ok(
  not has_table_privilege('anon', 'public.documents', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'anonymous visitors have no rights on documents'
);
select ok(
  not has_table_privilege('anon', 'public.chat_history', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),
  'anonymous visitors have no rights on chat_history'
);
select ok(not has_function_privilege('anon', 'public.match_documents(extensions.vector, double precision, integer)', 'EXECUTE'),
  'anonymous visitors cannot search');
select ok(not has_function_privilege('anon', 'public.replace_document(text, jsonb)', 'EXECUTE'),
  'anonymous visitors cannot replace documents');
select ok(not has_function_privilege('anon', 'public.is_admin()', 'EXECUTE'),
  'anonymous visitors cannot call is_admin');

-- The functions run with the caller's rights, so RLS applies inside them.
select is((select prosecdef from pg_proc where oid = 'public.match_documents(extensions.vector, double precision, integer)'::regprocedure),
  false, 'match_documents is security invoker');
select is((select prosecdef from pg_proc where oid = 'public.replace_document(text, jsonb)'::regprocedure),
  false, 'replace_document is security invoker');

-- A 3,072-dim vector (the model's size when no dimension is requested) is rejected.
select throws_ok(
  $$insert into public.documents (file_name, chunk_index, content, embedding)
    values ('made-up.txt', 0, 'Made-up text.', array_fill(0.1::real, array[3072])::extensions.vector)$$,
  '22000', null,
  'a 3,072-dim embedding is rejected'
);
select lives_ok(
  $$insert into public.documents (file_name, chunk_index, content, embedding)
    values ('made-up.txt', 0, 'Made-up text.', array_fill(0.1::real, array[768])::extensions.vector)$$,
  'a 768-dim embedding is accepted'
);

select * from finish();
rollback;
