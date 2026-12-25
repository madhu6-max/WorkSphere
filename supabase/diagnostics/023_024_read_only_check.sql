-- Read-only inventory; presence is not proof of correct behavior.
SELECT schemaname, tablename, rowsecurity FROM pg_tables
WHERE schemaname IN ('public','storage') ORDER BY 1,2;
SELECT schemaname, tablename, policyname, cmd, roles, qual, with_check
FROM pg_policies WHERE schemaname IN ('public','storage') ORDER BY 1,2,3;
SELECT event_object_schema,event_object_table,trigger_name,action_statement
FROM information_schema.triggers WHERE event_object_schema IN ('public','storage') ORDER BY 1,2,3;
SELECT n.nspname,p.proname,p.prosecdef,p.proacl,p.proconfig
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' ORDER BY p.proname;
SELECT id,public,file_size_limit,allowed_mime_types FROM storage.buckets ORDER BY id;
SELECT grantee,table_name,privilege_type FROM information_schema.role_table_grants
WHERE table_schema='public' AND grantee IN ('anon','authenticated','service_role') ORDER BY 1,2,3;
