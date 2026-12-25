-- WORKSPHERE Pass 10 staging/live metadata diagnostic. No user rows, keys,
-- document names, push subscriptions, messages or mutations are requested.
-- Run against intended project AFTER checking the migration ledger. Missing
-- objects are reported as NULL/false; do not infer that a migration is applied
-- just because an object exists.
BEGIN READ ONLY;

WITH expected(signature,allowed_role) AS (VALUES
 ('public.activate_my_workspace(text)','authenticated'),
 ('public.save_my_onboarding(jsonb)','authenticated'),
 ('public.admin_review_verification(uuid,uuid,text,text,timestamp with time zone)','service_role'),
 ('public.register_notification_push_device(uuid,text,text,text)','service_role'),
 ('public.claim_notification_push(integer)','service_role'),
 ('public.finish_notification_push(uuid,uuid,uuid,text,text,integer)','service_role'),
 ('public.claim_notification_emails(integer)','service_role'),
 ('public.finish_notification_email(uuid,uuid,text,text,text,integer)','service_role')
), resolved AS (SELECT *,to_regprocedure(signature) AS proc FROM expected)
SELECT signature,allowed_role,proc IS NOT NULL AS exists,
  has_function_privilege('anon',proc,'EXECUTE') AS anon_can_execute,
  has_function_privilege('authenticated',proc,'EXECUTE') AS authenticated_can_execute,
  has_function_privilege('service_role',proc,'EXECUTE') AS service_role_can_execute
FROM resolved ORDER BY signature;

WITH expected(table_name) AS (VALUES
 ('profiles'),('user_roles'),('worker_profiles'),('recruiter_profiles'),
 ('verification_records'),('applications'),('conversations'),('messages'),
 ('notifications'),('notification_preferences'),('audit_logs'),
 ('notification_email_outbox'),('notification_push_devices'),('notification_push_outbox')
)
SELECT e.table_name,c.oid IS NOT NULL AS exists,c.relrowsecurity AS rls_enabled,
  has_table_privilege('anon',c.oid,'SELECT') AS anon_select,
  has_table_privilege('authenticated',c.oid,'SELECT') AS authenticated_select,
  has_table_privilege('authenticated',c.oid,'INSERT') AS authenticated_insert,
  has_table_privilege('authenticated',c.oid,'UPDATE') AS authenticated_update,
  has_table_privilege('authenticated',c.oid,'DELETE') AS authenticated_delete
FROM expected e
LEFT JOIN pg_namespace n ON n.nspname='public'
LEFT JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=e.table_name
ORDER BY e.table_name;

WITH expected(table_name,trigger_name) AS (VALUES
 ('verification_records','trg_sync_combined_recruiter_status'),
 ('recruiter_profiles','trg_require_server_recruiter_status_write'),
 ('notifications','trg_filter_notifications_by_preferences'),
 ('notifications','trg_queue_notification_email'),
 ('notifications','trg_queue_notification_push'),
 ('notification_preferences','trg_cancel_push_on_preference_opt_out')
)
SELECT e.table_name,e.trigger_name,t.oid IS NOT NULL AS exists,t.tgenabled AS enabled_mode,
  p.proname AS function_name
FROM expected e
LEFT JOIN pg_namespace n ON n.nspname='public'
LEFT JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=e.table_name
LEFT JOIN pg_trigger t ON t.tgrelid=c.oid AND t.tgname=e.trigger_name AND NOT t.tgisinternal
LEFT JOIN pg_proc p ON p.oid=t.tgfoid
ORDER BY e.table_name,e.trigger_name;

SELECT schemaname,tablename,policyname,cmd,roles
FROM pg_policies
WHERE (schemaname='public' AND tablename IN ('profiles','user_roles','recruiter_profiles','verification_records','notifications',
  'notification_email_outbox','notification_push_devices','notification_push_outbox','audit_logs'))
  OR (schemaname='storage' AND tablename='objects')
ORDER BY schemaname,tablename,policyname;

SELECT id,public,file_size_limit,allowed_mime_types
FROM storage.buckets WHERE id IN ('verification-documents','resumes') ORDER BY id;

SELECT pubname,schemaname,tablename FROM pg_publication_tables
WHERE pubname='supabase_realtime' AND schemaname='public'
AND tablename IN ('notifications','messages','conversations','applications')
ORDER BY tablename;

SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS migration_ledger_present;
ROLLBACK;
