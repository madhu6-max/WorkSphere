-- ============================================================================
-- WORKSPHERE: READ-ONLY LIVE DATABASE RECONCILIATION & SECURITY DIAGNOSTIC
-- Stage 3, Step 3 (Revised) — Run manually in Supabase Dashboard SQL Editor
--
-- STRICT SAFETY GUARANTEES:
--   1. Strictly READ-ONLY (SELECT / catalog / read-only XML queries only).
--   2. Zero INSERT, UPDATE, DELETE, ALTER, DROP, CREATE, TRUNCATE, GRANT,
--      or REVOKE statements.
--   3. Zero state-mutating calls (no set_config, locks, or sequences).
--   4. Exposes zero user PII (no emails, phones, passwords, tokens, messages,
--      resume paths, or verification document paths).
--   5. Resilient to missing schemas, tables, columns, privileges, or roles.
-- ============================================================================

-- ============================================================================
-- SECTION 1: MIGRATION HISTORY INSPECTION
-- ============================================================================

-- 1A. Inspect existence and columns of supabase_migrations.schema_migrations
--     and any other migration-metadata tables in the database.
SELECT
    n.nspname AS schema_name,
    c.relname AS table_name,
    c.relkind AS object_kind,
    COALESCE(
        (
            SELECT string_agg(a.attname || ' ' || pg_catalog.format_type(a.atttypid, a.atttypmod), ', ' ORDER BY a.attnum)
            FROM pg_catalog.pg_attribute a
            WHERE a.attrelid = c.oid
              AND a.attnum > 0
              AND NOT a.attisdropped
        ),
        '(no columns)'
    ) AS columns_summary
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE (
    (n.nspname = 'supabase_migrations' AND c.relname = 'schema_migrations')
    OR n.nspname ILIKE '%migrat%'
    OR c.relname ILIKE '%schema_migrations%'
)
  AND c.relkind IN ('r', 'p', 'v', 'm')
ORDER BY n.nspname, c.relname;

-- 1B. Safely list all recorded rows in supabase_migrations.schema_migrations
--     (excludes bulky raw SQL statements; handles missing table/privs safely).
WITH mig_status AS (
    SELECT
        EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'supabase_migrations') AS schema_exists,
        (to_regclass('supabase_migrations.schema_migrations') IS NOT NULL) AS table_exists,
        (
            EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'supabase_migrations')
            AND to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
            AND has_schema_privilege('supabase_migrations', 'USAGE')
            AND has_table_privilege('supabase_migrations.schema_migrations', 'SELECT')
        ) AS readable
),
raw_xml AS (
    SELECT
        ms.schema_exists,
        ms.table_exists,
        ms.readable,
        CASE
            WHEN ms.readable THEN
                query_to_xml(
                    'SELECT (to_jsonb(sm) - ''statements'')::text AS row_json FROM supabase_migrations.schema_migrations sm',
                    FALSE,
                    TRUE,
                    ''
                )
            ELSE NULL
        END AS payload
    FROM mig_status ms
),
parsed AS (
    SELECT
        (x.row_json::jsonb) ->> 'version' AS recorded_version,
        (x.row_json::jsonb) ->> 'name' AS recorded_name,
        x.row_json::jsonb AS metadata_json
    FROM raw_xml rx,
    XMLTABLE(
        '//row'
        PASSING rx.payload
        COLUMNS row_json TEXT PATH 'row_json'
    ) x
)
SELECT
    rx.schema_exists,
    rx.table_exists,
    rx.readable,
    p.recorded_version,
    p.recorded_name,
    p.metadata_json
FROM raw_xml rx
LEFT JOIN parsed p ON TRUE
ORDER BY p.recorded_version NULLS LAST, p.recorded_name NULLS LAST;

-- 1C. Reconcile local migration filenames (001-022) against recorded history
--     (highlights duplicate version prefixes like 011, missing versions,
--     001-016 vs 017-021 coverage, and proposed 022 without assuming status).
WITH expected_migrations(seq_order, local_prefix, expected_filename, tier) AS (
    VALUES
        ( 1, '001', '001_initial_database_foundation.sql', '001-016_BASELINE'),
        ( 2, '002', '002_job_management.sql', '001-016_BASELINE'),
        ( 3, '003', '003_employment_operations.sql', '001-016_BASELINE'),
        ( 4, '004', '004_supporting_infrastructure.sql', '001-016_BASELINE'),
        ( 5, '005', '005_registration_and_onboarding.sql', '001-016_BASELINE'),
        ( 6, '006', '006_atomic_hiring_vacancy_management.sql', '001-016_BASELINE'),
        ( 7, '007', '007_employment_lifecycle.sql', '001-016_BASELINE'),
        ( 8, '008', '008_employment_reviews.sql', '001-016_BASELINE'),
        ( 9, '009', '009_employment_disputes.sql', '001-016_BASELINE'),
        (10, '010', '010_admin_role_security.sql', '001-016_BASELINE'),
        (11, '011', '011_seed_countries.sql', '001-016_BASELINE'),
        (12, '011', '011_seed_currencies.sql', '001-016_BASELINE'),
        (13, '012', '012_currency_type_classification.sql', '001-016_BASELINE'),
        (14, '013', '013_complete_currency_reference_data.sql', '001-016_BASELINE'),
        (15, '014', '014_country_currency_mapping.sql', '001-016_BASELINE'),
        (16, '015', '015_seed_reference_catalogues.sql', '001-016_BASELINE'),
        (17, '016', '016_resume_storage_security.sql', '001-016_BASELINE'),
        (18, '017', '017_database_security_and_integrity.sql', '017-021_STAGE2'),
        (19, '018', '018_application_interview_messaging_trust.sql', '017-021_STAGE2'),
        (20, '019', '019_notifications_preferences_realtime.sql', '017-021_STAGE2'),
        (21, '020', '020_storage_and_trust_safety.sql', '017-021_STAGE2'),
        (22, '021', '021_remaining_integration_and_support.sql', '017-021_STAGE2'),
        (23, '022', '022_three_level_recruiter_verification.sql', '022_PHASE4_PROPOSED')
),
mig_access AS (
    SELECT (
        EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'supabase_migrations')
        AND to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
        AND has_schema_privilege('supabase_migrations', 'USAGE')
        AND has_table_privilege('supabase_migrations.schema_migrations', 'SELECT')
    ) AS readable
),
raw_xml AS (
    SELECT
        ma.readable,
        CASE
            WHEN ma.readable THEN
                query_to_xml(
                    'SELECT (to_jsonb(sm) - ''statements'')::text AS row_json FROM supabase_migrations.schema_migrations sm',
                    FALSE,
                    TRUE,
                    ''
                )
            ELSE NULL
        END AS payload
    FROM mig_access ma
),
recorded AS (
    SELECT
        (x.row_json::jsonb) ->> 'version' AS version,
        (x.row_json::jsonb) ->> 'name' AS name
    FROM raw_xml rx,
    XMLTABLE(
        '//row'
        PASSING rx.payload
        COLUMNS row_json TEXT PATH 'row_json'
    ) x
),
recorded_counts AS (
    SELECT COUNT(*)::integer AS total_recorded FROM recorded
)
SELECT
    em.seq_order,
    em.tier,
    em.local_prefix,
    em.expected_filename,
    (SELECT COUNT(*) FROM expected_migrations em2 WHERE em2.local_prefix = em.local_prefix) AS local_prefix_occurrences,
    CASE
        WHEN NOT (SELECT readable FROM mig_access) THEN 'METADATA_UNAVAILABLE'
        WHEN (SELECT total_recorded FROM recorded_counts) = 0 THEN 'NO_ROWS_IN_SCHEMA_MIGRATIONS'
        WHEN EXISTS (
            SELECT 1 FROM recorded r
            WHERE r.version = em.local_prefix
               OR COALESCE(r.name, '') = replace(em.expected_filename, '.sql', '')
               OR COALESCE(r.name, '') = em.expected_filename
               OR COALESCE(r.name, '') ILIKE '%' || replace(em.expected_filename, '.sql', '') || '%'
        ) THEN 'MATCHED_IN_HISTORY'
        ELSE 'NOT_FOUND_IN_HISTORY'
    END AS history_status,
    (
        SELECT string_agg(COALESCE(r.version, '') || COALESCE(' (' || r.name || ')', ''), '; ')
        FROM recorded r
        WHERE r.version = em.local_prefix
           OR COALESCE(r.name, '') ILIKE '%' || replace(em.expected_filename, '.sql', '') || '%'
    ) AS matched_recorded_entries
FROM expected_migrations em
ORDER BY em.seq_order;


-- ============================================================================
-- SECTION 2: LIVE SCHEMA INVENTORY
-- ============================================================================

-- 2A. All tables in public schema with RLS enabled/forced status & row estimate
SELECT
    c.relname AS table_name,
    c.relrowsecurity AS rls_enabled,
    c.relforcerowsecurity AS rls_forced,
    c.reltuples::bigint AS approx_rows,
    pg_catalog.obj_description(c.oid, 'pg_class') AS table_comment
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
ORDER BY c.relname;

-- 2B. All columns and data types on public tables
SELECT
    table_name,
    ordinal_position,
    column_name,
    data_type,
    udt_name,
    is_nullable,
    column_default
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position;

-- 2C. All constraints and foreign keys on public tables (including convalidated)
SELECT
    cl.relname AS table_name,
    con.conname AS constraint_name,
    CASE con.contype
        WHEN 'p' THEN 'PRIMARY_KEY'
        WHEN 'f' THEN 'FOREIGN_KEY'
        WHEN 'u' THEN 'UNIQUE'
        WHEN 'c' THEN 'CHECK'
        ELSE con.contype::text
    END AS constraint_type,
    con.convalidated AS is_validated,
    pg_catalog.pg_get_constraintdef(con.oid, TRUE) AS constraint_definition
FROM pg_catalog.pg_constraint con
JOIN pg_catalog.pg_class cl ON cl.oid = con.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
WHERE n.nspname = 'public'
ORDER BY cl.relname, con.contype, con.conname;

-- 2D. All indexes on public tables (plus validity)
SELECT
    i.tablename AS table_name,
    i.indexname AS index_name,
    idx.indisunique AS is_unique,
    idx.indisprimary AS is_primary,
    idx.indisvalid AS is_valid,
    i.indexdef AS index_definition
FROM pg_catalog.pg_indexes i
JOIN pg_catalog.pg_namespace n ON n.nspname = i.schemaname
JOIN pg_catalog.pg_class cl ON cl.relnamespace = n.oid AND cl.relname = i.indexname
JOIN pg_catalog.pg_index idx ON idx.indexrelid = cl.oid
WHERE i.schemaname = 'public'
ORDER BY i.tablename, i.indexname;

-- 2E. All non-internal triggers on public, auth.users, and storage.objects
SELECT
    n.nspname AS table_schema,
    cl.relname AS table_name,
    t.tgname AS trigger_name,
    t.tgenabled AS enabled_mode,
    pg_catalog.pg_get_triggerdef(t.oid, TRUE) AS trigger_definition
FROM pg_catalog.pg_trigger t
JOIN pg_catalog.pg_class cl ON cl.oid = t.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid = cl.relnamespace
WHERE NOT t.tgisinternal
  AND (
      n.nspname = 'public'
      OR (n.nspname = 'auth' AND cl.relname = 'users')
      OR (n.nspname = 'storage' AND cl.relname = 'objects')
  )
ORDER BY n.nspname, cl.relname, t.tgname;

-- 2F. All public functions: security mode, owner, search_path, ACL-based PUBLIC
--     EXECUTE check (via aclexplode on proacl/acldefault, NOT has_function_privilege('public', ...))
--     plus role-guarded checks for anon, authenticated, and service_role.
SELECT
    p.proname AS function_name,
    pg_catalog.oidvectortypes(p.proargtypes) AS arg_types_signature,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_args,
    pg_catalog.pg_get_function_result(p.oid) AS return_type,
    p.prosecdef AS is_security_definer,
    pg_catalog.pg_get_userbyid(p.proowner) AS owner_role,
    p.proconfig AS function_config_settings,
    EXISTS (
        SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) cfg
        WHERE cfg ~* '^search_path='
    ) AS has_explicit_search_path,
    EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = p.oid AND d.deptype = 'e'
    ) AS is_extension_owned,
    EXISTS (
        SELECT 1
        FROM pg_catalog.aclexplode(COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))) acl
        WHERE acl.grantee = 0
          AND acl.privilege_type = 'EXECUTE'
    ) AS public_execute,
    CASE
        WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
        THEN has_function_privilege('anon', p.oid, 'EXECUTE')
        ELSE NULL
    END AS anon_execute,
    CASE
        WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
        THEN has_function_privilege('authenticated', p.oid, 'EXECUTE')
        ELSE NULL
    END AS authenticated_execute,
    CASE
        WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role')
        THEN has_function_privilege('service_role', p.oid, 'EXECUTE')
        ELSE NULL
    END AS service_role_execute
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind IN ('f', 'p')
ORDER BY p.proname, arg_types_signature;

-- 2G. Full definitions of project SECURITY DEFINER and vacancy-guard functions in public
--     (excludes extension-owned functions to prevent pg_get_functiondef edge errors).
SELECT
    p.proname AS function_name,
    pg_catalog.oidvectortypes(p.proargtypes) AS arg_types_signature,
    pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_args,
    p.prosecdef AS is_security_definer,
    pg_catalog.pg_get_userbyid(p.proowner) AS owner_role,
    p.proconfig AS config_settings,
    pg_catalog.pg_get_functiondef(p.oid) AS function_definition
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prokind IN ('f', 'p')
  AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_depend d
      WHERE d.objid = p.oid AND d.deptype = 'e'
  )
  AND (
      p.prosecdef = TRUE
      OR p.proname IN ('guard_vacancy_count', 'guard_initial_job_vacancy_count')
  )
ORDER BY p.proname, arg_types_signature;

-- 2H. Effective table-level privileges granted to anon, authenticated, PUBLIC, service_role
SELECT
    table_name,
    grantee,
    string_agg(privilege_type, ', ' ORDER BY privilege_type) AS granted_privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;

-- 2I. All RLS policies across public and storage schemas
SELECT
    schemaname AS schema_name,
    tablename AS table_name,
    policyname AS policy_name,
    permissive AS policy_mode,
    cmd AS command,
    roles AS target_roles,
    qual AS using_expression,
    with_check AS with_check_expression
FROM pg_catalog.pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, cmd, policyname;

-- 2J. Storage buckets configuration (non-PII metadata only; schema/column/priv guarded)
WITH bucket_check AS (
    SELECT
        (to_regclass('storage.buckets') IS NOT NULL) AS storage_buckets_exists,
        (
            EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'storage')
            AND to_regclass('storage.buckets') IS NOT NULL
            AND has_schema_privilege('storage', 'USAGE')
            AND has_table_privilege('storage.buckets', 'SELECT')
            AND (
                SELECT COUNT(*) FROM information_schema.columns
                WHERE table_schema = 'storage'
                  AND table_name = 'buckets'
                  AND column_name IN ('id', 'name', 'public', 'file_size_limit', 'allowed_mime_types')
            ) = 5
        ) AS readable
),
raw_buckets AS (
    SELECT
        bc.storage_buckets_exists,
        bc.readable,
        CASE
            WHEN bc.readable THEN
                query_to_xml(
                    'SELECT id, name, public, file_size_limit, array_to_string(allowed_mime_types, '', '') AS allowed_mime_types FROM storage.buckets ORDER BY id',
                    FALSE, TRUE, ''
                )
            ELSE NULL
        END AS payload
    FROM bucket_check bc
)
SELECT
    rb.storage_buckets_exists,
    rb.readable,
    b.bucket_id,
    b.bucket_name,
    b.is_public,
    b.file_size_limit,
    b.allowed_mime_types
FROM raw_buckets rb
LEFT JOIN LATERAL XMLTABLE(
    '//row'
    PASSING rb.payload
    COLUMNS
        bucket_id TEXT PATH 'id',
        bucket_name TEXT PATH 'name',
        is_public BOOLEAN PATH 'public',
        file_size_limit BIGINT PATH 'file_size_limit',
        allowed_mime_types TEXT PATH 'allowed_mime_types'
) b ON TRUE
ORDER BY b.bucket_id NULLS LAST;

SELECT
    n.nspname AS schema_name,
    c.relname AS table_name,
    c.relrowsecurity AS rls_enabled,
    c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'storage'
  AND c.relname IN ('buckets', 'objects')
ORDER BY c.relname;

-- 2K. Realtime publication membership & replica identity
SELECT
    p.pubname AS publication_name,
    pt.schemaname AS schema_name,
    pt.tablename AS table_name,
    CASE cl.relreplident
        WHEN 'd' THEN 'DEFAULT (PRIMARY KEY)'
        WHEN 'f' THEN 'FULL'
        WHEN 'n' THEN 'NOTHING'
        WHEN 'i' THEN 'INDEX'
        ELSE cl.relreplident::text
    END AS replica_identity
FROM pg_catalog.pg_publication p
LEFT JOIN pg_catalog.pg_publication_tables pt ON pt.pubname = p.pubname
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = pt.schemaname
LEFT JOIN pg_catalog.pg_class cl ON cl.relnamespace = n.oid AND cl.relname = pt.tablename
WHERE p.pubname = 'supabase_realtime'
ORDER BY pt.schemaname, pt.tablename;


-- ============================================================================
-- SECTION 3: BASELINE COMPARISON (EXPECTED 001-021 VS LIVE)
-- ============================================================================

-- 3A. Expected tables (38 baseline tables from 001-009 + support_requests from 021)
WITH expected_tables(table_name, introduced_in, required_rls) AS (
    VALUES
        ('profiles', '001', TRUE),
        ('user_roles', '001', TRUE),
        ('skills', '001', TRUE),
        ('interests', '001', TRUE),
        ('user_skills', '001', TRUE),
        ('user_interests', '001', TRUE),
        ('worker_profiles', '001', TRUE),
        ('recruiter_profiles', '001', TRUE),
        ('job_categories', '002', TRUE),
        ('jobs', '002', TRUE),
        ('job_skills', '002', TRUE),
        ('job_translations', '002', TRUE),
        ('resumes', '002', TRUE),
        ('applications', '002', TRUE),
        ('interviews', '002', TRUE),
        ('saved_jobs', '003', TRUE),
        ('job_comparisons', '003', TRUE),
        ('worker_availability', '003', TRUE),
        ('job_schedules', '003', TRUE),
        ('employment_records', '003', TRUE),
        ('conversations', '003', TRUE),
        ('messages', '003', TRUE),
        ('notifications', '003', TRUE),
        ('notification_preferences', '003', TRUE),
        ('reviews', '003', TRUE),
        ('job_reports', '003', TRUE),
        ('verification_records', '003', TRUE),
        ('countries', '004', TRUE),
        ('currencies', '004', TRUE),
        ('languages', '004', TRUE),
        ('saved_searches', '004', TRUE),
        ('user_blocks', '004', TRUE),
        ('ai_conversations', '004', TRUE),
        ('job_risk_assessments', '004', TRUE),
        ('job_duplicate_checks', '004', TRUE),
        ('audit_logs', '004', TRUE),
        ('moderation_appeals', '004', TRUE),
        ('employment_disputes', '009', TRUE),
        ('support_requests', '021', TRUE)
)
SELECT
    et.table_name,
    et.introduced_in,
    CASE WHEN c.oid IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END AS table_status,
    COALESCE(c.relrowsecurity, FALSE) AS rls_enabled
FROM expected_tables et
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = et.table_name AND c.relkind IN ('r', 'p')
ORDER BY et.introduced_in, et.table_name;

-- Check for any unexpected extra tables in public schema not in the 39 expected names
SELECT c.relname AS unexpected_public_table
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND c.relname NOT IN (
      'profiles', 'user_roles', 'skills', 'interests', 'user_skills', 'user_interests',
      'worker_profiles', 'recruiter_profiles', 'job_categories', 'jobs', 'job_skills',
      'job_translations', 'resumes', 'applications', 'interviews', 'saved_jobs',
      'job_comparisons', 'worker_availability', 'job_schedules', 'employment_records',
      'conversations', 'messages', 'notifications', 'notification_preferences',
      'reviews', 'job_reports', 'verification_records', 'countries', 'currencies',
      'languages', 'saved_searches', 'user_blocks', 'ai_conversations',
      'job_risk_assessments', 'job_duplicate_checks', 'audit_logs',
      'moderation_appeals', 'employment_disputes', 'support_requests'
  )
ORDER BY c.relname;

-- 3B. Expected post-004 schema column additions
WITH expected_columns(table_name, column_name, introduced_in) AS (
    VALUES
        ('profiles', 'onboarding_completed_at', '005'),
        ('employment_records', 'worker_joining_confirmed', '007'),
        ('employment_records', 'recruiter_joining_confirmed', '007'),
        ('employment_records', 'worker_completion_confirmed', '007'),
        ('employment_records', 'recruiter_completion_confirmed', '007'),
        ('currencies', 'currency_type', '012'),
        ('interviews', 'updated_at', '018'),
        ('notification_preferences', 'interview_updates_enabled', '019'),
        ('notification_preferences', 'hiring_updates_enabled', '019'),
        ('notification_preferences', 'trust_safety_enabled', '019'),
        ('verification_records', 'document_path', '020'),
        ('verification_records', 'document_name', '020'),
        ('verification_records', 'document_mime_type', '020'),
        ('verification_records', 'document_size', '020'),
        ('job_translations', 'updated_at', '021'),
        ('verification_records', 'verification_level', '022'),
        ('verification_records', 'submission_payload', '022'),
        ('verification_records', 'admin_notes', '022'),
        ('verification_records', 'rejection_reason', '022'),
        ('verification_records', 'reviewed_at', '022'),
        ('verification_records', 'evidence_files', '022'),
        ('verification_records', 'reverification_due_at', '022')
)
SELECT
    ec.table_name,
    ec.column_name,
    ec.introduced_in,
    CASE WHEN c.column_name IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END AS column_status,
    c.data_type,
    c.is_nullable
FROM expected_columns ec
LEFT JOIN information_schema.columns c
  ON c.table_schema = 'public'
 AND c.table_name = ec.table_name
 AND c.column_name = ec.column_name
ORDER BY ec.introduced_in, ec.table_name, ec.column_name;

-- 3C. Expected functions from migrations 005-021 matched by EXACT name +
--     exact canonical argument type signature (oidvectortypes(proargtypes)).
--     Flags missing functions, exact signature matches, and mismatched overloads.
WITH expected_functions(function_name, expected_arg_types, introduced_in) AS (
    VALUES
        ('handle_new_user', '', '005'),
        ('validate_onboarding_completion', '', '005'),
        ('reset_onboarding_after_removal', '', '005'),
        ('guard_vacancy_count', '', '006'),
        ('create_hiring_offer', 'uuid, date', '006/018'),
        ('confirm_hiring_offer', 'uuid', '006/018'),
        ('cancel_unjoined_employment', 'uuid', '006'),
        ('confirm_employment_joining', 'uuid', '007'),
        ('confirm_employment_completion', 'uuid', '007'),
        ('submit_employment_review', 'uuid, smallint, text', '008'),
        ('protect_employment_reviews', '', '008'),
        ('resolve_employment_dispute', 'uuid, text, text, text', '009/018'),
        ('is_privileged_or_other_admin', 'uuid', '017'),
        ('protect_recruiter_verification_status', '', '017'),
        ('is_users_blocked', 'uuid, uuid', '017'),
        ('protect_audit_logs_immutability', '', '017'),
        ('withdraw_application', 'uuid', '018'),
        ('update_application_status', 'uuid, text, text', '018'),
        ('enforce_interview_integrity', '', '018'),
        ('mark_conversation_messages_read', 'uuid', '018'),
        ('withdraw_employment_dispute', 'uuid, text', '018'),
        ('protect_notifications_immutability', '', '019'),
        ('is_notification_enabled_for_user', 'uuid, text', '019'),
        ('filter_notifications_by_preferences', '', '019'),
        ('_dispatch_matching_job_notifications_internal', 'uuid', '019'),
        ('notify_matching_workers_for_job', 'uuid', '019'),
        ('handle_job_published_notifications', '', '019'),
        ('handle_application_submitted_notification', '', '019'),
        ('handle_interview_notification', '', '019'),
        ('handle_new_message_notification', '', '019'),
        ('handle_employment_lifecycle_notification', '', '019'),
        ('protect_verification_record_integrity', '', '020'),
        ('validate_profile_avatar_url', '', '020'),
        ('get_application_applicant_profile', 'uuid', '021'),
        ('get_recruiter_applicants_summary', 'uuid[]', '021'),
        ('get_public_job_recruiter_summary', 'uuid', '021'),
        ('protect_job_translation_integrity', '', '021'),
        ('guard_initial_job_vacancy_count', '', '021'),
        ('reconcile_failed_job_notifications', 'integer', '021'),
        ('_is_recruiter_fully_verified_internal', 'uuid', '022'),
        ('is_recruiter_fully_verified', 'uuid', '022'),
        ('enforce_recruiter_verification_on_jobs', '', '022')
)
SELECT
    ef.introduced_in,
    ef.function_name,
    ef.expected_arg_types,
    CASE
        WHEN exact_fn.oid IS NOT NULL AND other_overloads.sigs IS NOT NULL THEN 'EXACT_MATCH_WITH_EXTRA_OVERLOADS'
        WHEN exact_fn.oid IS NOT NULL THEN 'EXACT_MATCH'
        WHEN other_overloads.sigs IS NOT NULL THEN 'SIGNATURE_MISMATCH'
        ELSE 'MISSING'
    END AS function_status,
    other_overloads.sigs AS mismatched_or_extra_overloads,
    exact_fn.prosecdef AS is_security_definer,
    CASE WHEN exact_fn.oid IS NOT NULL THEN pg_catalog.pg_get_userbyid(exact_fn.proowner) ELSE NULL END AS owner_role,
    exact_fn.proconfig AS config_settings,
    CASE
        WHEN exact_fn.oid IS NOT NULL THEN
            EXISTS (
                SELECT 1
                FROM pg_catalog.aclexplode(COALESCE(exact_fn.proacl, pg_catalog.acldefault('f', exact_fn.proowner))) acl
                WHERE acl.grantee = 0
                  AND acl.privilege_type = 'EXECUTE'
            )
        ELSE NULL
    END AS public_execute,
    CASE
        WHEN exact_fn.oid IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
        THEN has_function_privilege('anon', exact_fn.oid, 'EXECUTE')
        ELSE NULL
    END AS anon_execute,
    CASE
        WHEN exact_fn.oid IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
        THEN has_function_privilege('authenticated', exact_fn.oid, 'EXECUTE')
        ELSE NULL
    END AS authenticated_execute,
    CASE
        WHEN exact_fn.oid IS NOT NULL AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role')
        THEN has_function_privilege('service_role', exact_fn.oid, 'EXECUTE')
        ELSE NULL
    END AS service_role_execute
FROM expected_functions ef
LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
LEFT JOIN pg_catalog.pg_proc exact_fn
  ON exact_fn.pronamespace = n.oid
 AND exact_fn.proname = ef.function_name
 AND exact_fn.prokind IN ('f', 'p')
 AND pg_catalog.oidvectortypes(exact_fn.proargtypes) = ef.expected_arg_types
LEFT JOIN LATERAL (
    SELECT string_agg(
        pg_catalog.oidvectortypes(po.proargtypes) || ' (' || pg_catalog.pg_get_function_identity_arguments(po.oid) || ')',
        '; ' ORDER BY pg_catalog.oidvectortypes(po.proargtypes)
    ) AS sigs
    FROM pg_catalog.pg_proc po
    WHERE po.pronamespace = n.oid
      AND po.proname = ef.function_name
      AND po.prokind IN ('f', 'p')
      AND pg_catalog.oidvectortypes(po.proargtypes) <> ef.expected_arg_types
) other_overloads ON TRUE
ORDER BY ef.introduced_in, ef.function_name;

-- 3D. Check key security policies expected from 016-021
WITH expected_policies(schema_name, table_name, policy_name, introduced_in) AS (
    VALUES
        ('storage', 'objects', 'Workers can upload own resume files', '016'),
        ('storage', 'objects', 'Workers can view own resume files', '016'),
        ('storage', 'objects', 'Workers can delete own resume files', '016'),
        ('storage', 'objects', 'Recruiters can view resume files shared through applications', '016/020'),
        ('public', 'recruiter_profiles', 'Admins can view all recruiter profiles', '017'),
        ('public', 'recruiter_profiles', 'Admins can moderate other recruiter profiles', '017'),
        ('public', 'audit_logs', 'Admins can view audit logs', '017'),
        ('public', 'job_reports', 'Admins can view all job reports', '017'),
        ('public', 'moderation_appeals', 'Users can submit own appeals', '018'),
        ('public', 'verification_records', 'Admins can view verification records', '020'),
        ('storage', 'objects', 'Users can upload verification docs for own pending records', '020'),
        ('storage', 'objects', 'Users can view own active verification documents', '020'),
        ('storage', 'objects', 'Admins can review verification documents', '020'),
        ('storage', 'objects', 'Public can view profile avatars', '020'),
        ('storage', 'objects', 'Users can upload own avatar', '020'),
        ('storage', 'objects', 'Users can update own avatar', '020'),
        ('storage', 'objects', 'Users can delete own avatar', '020'),
        ('public', 'job_translations', 'Recruiters can update translations of own jobs', '021'),
        ('public', 'job_translations', 'Recruiters can delete translations of own jobs', '021'),
        ('public', 'support_requests', 'Users can view own support requests', '021'),
        ('public', 'support_requests', 'Admins can view all support requests', '021'),
        ('public', 'support_requests', 'Users can submit own support requests', '021'),
        ('public', 'jobs', 'Recruiters can create their own jobs', '002/022'),
        ('public', 'jobs', 'Recruiters can update their own jobs', '002/022'),
        ('public', 'job_skills', 'Recruiters can add skills to own jobs', '002/022'),
        ('public', 'job_skills', 'Recruiters can remove skills from own jobs', '002/022'),
        ('public', 'job_schedules', 'Recruiters manage schedules of own jobs', '003/022'),
        ('public', 'job_translations', 'Recruiters can add translations to own jobs', '002/022')
)
SELECT
    ep.introduced_in,
    ep.schema_name,
    ep.table_name,
    ep.policy_name,
    CASE WHEN pol.policyname IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END AS policy_status,
    pol.cmd AS command
FROM expected_policies ep
LEFT JOIN pg_catalog.pg_policies pol
  ON pol.schemaname = ep.schema_name
 AND pol.tablename = ep.table_name
 AND pol.policyname = ep.policy_name
ORDER BY ep.introduced_in, ep.schema_name, ep.table_name, ep.policy_name;

-- 3E. Safe non-PII data integrity & duplicate pre-checks
--     Verifies EVERY table, privilege, and column BEFORE dynamic execution so
--     missing columns return COLUMN_UNAVAILABLE and never abort the script.
WITH check_specs(check_name, table_schema, table_name, required_cols, query_sql, note) AS (
    VALUES
        (
            'duplicate_job_match_notifications_blocking_019_index',
            'public',
            'notifications',
            ARRAY['id', 'user_id', 'related_job_id', 'notification_type'],
            'SELECT COALESCE(SUM(cnt - 1), 0)::bigint AS cnt FROM (SELECT COUNT(*) AS cnt FROM public.notifications WHERE related_job_id IS NOT NULL AND notification_type IN (''NEW_MATCHING_JOB'', ''URGENT_JOB_MATCH'') GROUP BY user_id, related_job_id HAVING COUNT(*) > 1) d',
            'Extra duplicate rows cleaned by 019 before uq_notifications_job_match_once'
        ),
        (
            'invalid_or_null_recruiter_verification_status_017',
            'public',
            'recruiter_profiles',
            ARRAY['verification_status'],
            'SELECT COUNT(*)::bigint AS cnt FROM public.recruiter_profiles WHERE verification_status IS NULL OR verification_status NOT IN (''UNVERIFIED'', ''PENDING'', ''VERIFIED'', ''REJECTED'', ''EXPIRED'')',
            'If > 0, recruiter_profiles_verification_status_check in 017 stays NOT VALID until remediated'
        ),
        (
            'job_reports_missing_target_or_self_report_017',
            'public',
            'job_reports',
            ARRAY['job_id', 'reported_user_id', 'reporter_id'],
            'SELECT COUNT(*)::bigint AS cnt FROM public.job_reports WHERE (job_id IS NULL AND reported_user_id IS NULL) OR (reported_user_id IS NOT NULL AND reporter_id = reported_user_id)',
            'If > 0, job_reports constraints in 017 stay NOT VALID until remediated'
        ),
        (
            'profiles_invalid_or_private_avatar_urls_020',
            'public',
            'profiles',
            ARRAY['avatar_url'],
            'SELECT COUNT(*)::bigint AS cnt FROM public.profiles WHERE avatar_url IS NOT NULL AND BTRIM(avatar_url) <> '''' AND (avatar_url !~* ''^https?://'' OR avatar_url ~* ''/storage/v1/(?:object|render/image)/(?:public|sign|authenticated)/(?:resumes|verification-documents)/'')',
            'Existing rows violating 020 avatar_url trigger rules (trigger validates future writes)'
        ),
        (
            'unresolved_failed_job_notification_dispatches',
            'public',
            'audit_logs',
            ARRAY['action', 'entity_type', 'entity_id'],
            'SELECT COUNT(DISTINCT entity_id)::bigint AS cnt FROM public.audit_logs WHERE action = ''JOB_NOTIFICATION_DISPATCH_FAILED'' AND entity_type = ''jobs'' AND entity_id IS NOT NULL',
            'Historical failed job notification dispatches recorded in public.audit_logs'
        )
),
evaluated AS MATERIALIZED (
    SELECT
        cs.check_name,
        cs.note,
        CASE
            WHEN to_regclass(cs.table_schema || '.' || cs.table_name) IS NULL THEN 'TABLE_UNAVAILABLE'
            WHEN NOT has_schema_privilege(cs.table_schema, 'USAGE')
              OR NOT has_table_privilege(cs.table_schema || '.' || cs.table_name, 'SELECT') THEN 'PERMISSION_DENIED'
            WHEN (
                SELECT COUNT(*)
                FROM information_schema.columns c
                WHERE c.table_schema = cs.table_schema
                  AND c.table_name = cs.table_name
                  AND c.column_name = ANY(cs.required_cols)
            ) <> cardinality(cs.required_cols) THEN 'COLUMN_UNAVAILABLE'
            ELSE 'OK'
        END AS check_status,
        cs.query_sql
    FROM check_specs cs
),
xml_eval AS (
    SELECT
        e.check_name,
        e.check_status,
        e.note,
        CASE
            WHEN e.check_status = 'OK' THEN query_to_xml(e.query_sql, FALSE, TRUE, '')
            ELSE NULL
        END AS xml_val
    FROM evaluated e
)
SELECT
    check_name,
    check_status,
    CASE
        WHEN xml_val IS NULL THEN NULL
        ELSE ((xpath('//row/cnt/text()', xml_val))[1])::text::bigint
    END AS issue_row_count,
    note
FROM xml_eval
ORDER BY check_name;

-- 3F. Reference data catalogue & country/timezone baseline counts (011-015 & 021)
--     Verifies EVERY table, privilege, and column BEFORE dynamic execution so
--     missing tables/columns return TABLE_UNAVAILABLE / COLUMN_UNAVAILABLE + NULL.
WITH ref_specs(catalogue, table_schema, table_name, required_cols, expected_baseline, query_sql, details) AS (
    VALUES
        (
            'countries_total', 'public', 'countries', ARRAY['country_code'],
            '249 (from 011_seed_countries)',
            'SELECT COUNT(*)::bigint AS cnt FROM public.countries',
            'Total countries seeded'
        ),
        (
            'countries_with_default_currency', 'public', 'countries', ARRAY['default_currency'],
            '246 (from 014_country_currency_mapping)',
            'SELECT COUNT(*)::bigint AS cnt FROM public.countries WHERE default_currency IS NOT NULL',
            'Non-null ISO currency mappings (3 intentionally NULL: AQ, GS, PS)'
        ),
        (
            'countries_with_default_timezone', 'public', 'countries', ARRAY['default_timezone'],
            '52 single-zone (from 021); 0 before 021',
            'SELECT COUNT(*)::bigint AS cnt FROM public.countries WHERE default_timezone IS NOT NULL',
            'Single-zone countries populated by 021; multi-zone remain NULL'
        ),
        (
            'currencies_total', 'public', 'currencies', ARRAY['currency_code'],
            '178 (after 013) / 58 (if only 011)',
            'SELECT COUNT(*)::bigint AS cnt FROM public.currencies',
            'Total currency/fund/metal codes'
        ),
        (
            'currencies_active_standard_currency', 'public', 'currencies', ARRAY['currency_type', 'is_active'],
            '155 (from 012 + 013)',
            'SELECT COUNT(*)::bigint AS cnt FROM public.currencies WHERE currency_type = ''CURRENCY'' AND is_active = TRUE',
            'Standard active ISO currencies (COLUMN_UNAVAILABLE if 012 currency_type missing)'
        ),
        (
            'languages_total', 'public', 'languages', ARRAY['language_tag'],
            '35 (from 015_seed_reference_catalogues)',
            'SELECT COUNT(*)::bigint AS cnt FROM public.languages',
            'Seeded interface and job translation languages'
        ),
        (
            'job_categories_total', 'public', 'job_categories', ARRAY['id', 'name'],
            '22 (from 015_seed_reference_catalogues)',
            'SELECT COUNT(*)::bigint AS cnt FROM public.job_categories',
            'Seeded employment sectors'
        ),
        (
            'skills_total', 'public', 'skills', ARRAY['id', 'name'],
            '107 (from 015_seed_reference_catalogues)',
            'SELECT COUNT(*)::bigint AS cnt FROM public.skills',
            'Seeded practical and technical skills'
        ),
        (
            'interests_total', 'public', 'interests', ARRAY['id', 'name'],
            '35 (from 015_seed_reference_catalogues)',
            'SELECT COUNT(*)::bigint AS cnt FROM public.interests',
            'Seeded worker interest categories'
        ),
        (
            'verification_records_total', 'public', 'verification_records', ARRAY['id'],
            'Informational count (no PII exposed)',
            'SELECT COUNT(*)::bigint AS cnt FROM public.verification_records',
            'Used to assess legacy rows before 020 checks'
        )
),
evaluated AS MATERIALIZED (
    SELECT
        rs.catalogue,
        rs.expected_baseline,
        rs.details,
        CASE
            WHEN to_regclass(rs.table_schema || '.' || rs.table_name) IS NULL THEN 'TABLE_UNAVAILABLE'
            WHEN NOT has_schema_privilege(rs.table_schema, 'USAGE')
              OR NOT has_table_privilege(rs.table_schema || '.' || rs.table_name, 'SELECT') THEN 'PERMISSION_DENIED'
            WHEN (
                SELECT COUNT(*)
                FROM information_schema.columns c
                WHERE c.table_schema = rs.table_schema
                  AND c.table_name = rs.table_name
                  AND c.column_name = ANY(rs.required_cols)
            ) <> cardinality(rs.required_cols) THEN 'COLUMN_UNAVAILABLE'
            ELSE 'OK'
        END AS ref_status,
        rs.query_sql
    FROM ref_specs rs
),
xml_eval AS (
    SELECT
        e.catalogue,
        e.expected_baseline,
        e.ref_status,
        e.details,
        CASE
            WHEN e.ref_status = 'OK' THEN query_to_xml(e.query_sql, FALSE, TRUE, '')
            ELSE NULL
        END AS xml_val
    FROM evaluated e
)
SELECT
    catalogue,
    expected_baseline,
    ref_status,
    CASE
        WHEN xml_val IS NULL THEN NULL
        ELSE ((xpath('//row/cnt/text()', xml_val))[1])::text::bigint
    END AS live_count,
    details
FROM xml_eval
ORDER BY catalogue;


-- ============================================================================
-- SECTION 4: UNIFIED SINGLE-RESULT-SET RECONCILIATION (017-022 & BASELINE)
--            (Runs as one standalone SELECT for Supabase Dashboard SQL Editor)
-- ============================================================================
WITH mig_access AS (
    SELECT (
        EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'supabase_migrations')
        AND to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
        AND has_schema_privilege('supabase_migrations', 'USAGE')
        AND has_table_privilege('supabase_migrations.schema_migrations', 'SELECT')
    ) AS readable
),
raw_mig_xml AS (
    SELECT
        ma.readable,
        CASE
            WHEN ma.readable THEN
                query_to_xml(
                    'SELECT (to_jsonb(sm) - ''statements'')::text AS row_json FROM supabase_migrations.schema_migrations sm',
                    FALSE, TRUE, ''
                )
            ELSE NULL
        END AS payload
    FROM mig_access ma
),
recorded_migs AS (
    SELECT
        (x.row_json::jsonb) ->> 'version' AS version,
        (x.row_json::jsonb) ->> 'name' AS name
    FROM raw_mig_xml rx,
    XMLTABLE('//row' PASSING rx.payload COLUMNS row_json TEXT PATH 'row_json') x
),
bucket_access AS (
    SELECT (
        EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'storage')
        AND to_regclass('storage.buckets') IS NOT NULL
        AND has_schema_privilege('storage', 'USAGE')
        AND has_table_privilege('storage.buckets', 'SELECT')
        AND (
            SELECT COUNT(*) FROM information_schema.columns
            WHERE table_schema = 'storage'
              AND table_name = 'buckets'
              AND column_name IN ('id', 'public', 'file_size_limit', 'allowed_mime_types')
        ) = 4
    ) AS readable
),
raw_buckets_xml AS (
    SELECT
        ba.readable,
        CASE
            WHEN ba.readable THEN
                query_to_xml(
                    'SELECT id, public, file_size_limit, array_to_string(allowed_mime_types, '', '') AS mimes FROM storage.buckets',
                    FALSE, TRUE, ''
                )
            ELSE NULL
        END AS payload
    FROM bucket_access ba
),
live_buckets AS (
    SELECT
        b.id,
        b.is_public,
        b.file_size_limit,
        b.mimes
    FROM raw_buckets_xml rb,
    XMLTABLE(
        '//row' PASSING rb.payload
        COLUMNS
            id TEXT PATH 'id',
            is_public BOOLEAN PATH 'public',
            file_size_limit BIGINT PATH 'file_size_limit',
            mimes TEXT PATH 'mimes'
    ) b
),
checks AS (
    -- A. Migration history entries 017-022
    SELECT
        100 + m.seq AS sort_order,
        m.mig_id AS migration_scope,
        'MIGRATION_HISTORY'::text AS object_kind,
        m.filename AS object_name,
        CASE
            WHEN NOT (SELECT readable FROM mig_access) THEN 'METADATA_UNAVAILABLE'
            WHEN EXISTS (
                SELECT 1 FROM recorded_migs rm
                WHERE rm.version = m.mig_id
                   OR COALESCE(rm.name, '') ILIKE '%' || replace(m.filename, '.sql', '') || '%'
            ) THEN 'PRESENT'
            ELSE 'MISSING'
        END AS live_status,
        COALESCE(
            (
                SELECT string_agg(COALESCE(rm.version, '') || COALESCE(' (' || rm.name || ')', ''), '; ')
                FROM recorded_migs rm
                WHERE rm.version = m.mig_id
                   OR COALESCE(rm.name, '') ILIKE '%' || replace(m.filename, '.sql', '') || '%'
            ),
            'Not recorded in supabase_migrations.schema_migrations'
        ) AS details
    FROM (
        VALUES
            (1, '017', '017_database_security_and_integrity.sql'),
            (2, '018', '018_application_interview_messaging_trust.sql'),
            (3, '019', '019_notifications_preferences_realtime.sql'),
            (4, '020', '020_storage_and_trust_safety.sql'),
            (5, '021', '021_remaining_integration_and_support.sql'),
            (6, '022', '022_three_level_recruiter_verification.sql')
    ) AS m(seq, mig_id, filename)

    UNION ALL

    -- B. Baseline 38 tables + support_requests (021)
    SELECT
        200,
        '001-009',
        'BASELINE_TABLES_COUNT',
        '38 baseline public tables',
        CASE
            WHEN COUNT(*) FILTER (WHERE c.oid IS NOT NULL) = 38 THEN 'PRESENT'
            ELSE 'PARTIAL_OR_MISSING'
        END,
        'Present: ' || COUNT(*) FILTER (WHERE c.oid IS NOT NULL) || '/38; RLS enabled: ' || COUNT(*) FILTER (WHERE COALESCE(c.relrowsecurity, FALSE)) || '/38'
    FROM (
        VALUES
            ('profiles'), ('user_roles'), ('skills'), ('interests'), ('user_skills'),
            ('user_interests'), ('worker_profiles'), ('recruiter_profiles'),
            ('job_categories'), ('jobs'), ('job_skills'), ('job_translations'),
            ('resumes'), ('applications'), ('interviews'), ('saved_jobs'),
            ('job_comparisons'), ('worker_availability'), ('job_schedules'),
            ('employment_records'), ('conversations'), ('messages'), ('notifications'),
            ('notification_preferences'), ('reviews'), ('job_reports'),
            ('verification_records'), ('countries'), ('currencies'), ('languages'),
            ('saved_searches'), ('user_blocks'), ('ai_conversations'),
            ('job_risk_assessments'), ('job_duplicate_checks'), ('audit_logs'),
            ('moderation_appeals'), ('employment_disputes')
    ) AS bt(tname)
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
    LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = bt.tname AND c.relkind IN ('r', 'p')

    UNION ALL

    SELECT
        201,
        '021',
        'TABLE',
        'public.support_requests',
        CASE WHEN to_regclass('public.support_requests') IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END,
        'RLS enabled: ' || COALESCE(
            (SELECT c.relrowsecurity::text FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'support_requests'),
            'N/A'
        )

    UNION ALL

    -- C. Key columns (018, 019, 020, 021, 022)
    SELECT
        300 + ROW_NUMBER() OVER (ORDER BY ec.mig_id, ec.tname, ec.cname),
        ec.mig_id,
        'COLUMN',
        'public.' || ec.tname || '.' || ec.cname,
        CASE WHEN col.column_name IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END,
        COALESCE('type=' || col.data_type || ', nullable=' || col.is_nullable, 'Column absent in public.' || ec.tname)
    FROM (
        VALUES
            ('018', 'interviews', 'updated_at'),
            ('019', 'notification_preferences', 'interview_updates_enabled'),
            ('019', 'notification_preferences', 'hiring_updates_enabled'),
            ('019', 'notification_preferences', 'trust_safety_enabled'),
            ('020', 'verification_records', 'document_path'),
            ('020', 'verification_records', 'document_name'),
            ('020', 'verification_records', 'document_mime_type'),
            ('020', 'verification_records', 'document_size'),
            ('021', 'job_translations', 'updated_at'),
            ('021', 'countries', 'default_timezone'),
            ('022', 'verification_records', 'verification_level'),
            ('022', 'verification_records', 'submission_payload'),
            ('022', 'verification_records', 'admin_notes'),
            ('022', 'verification_records', 'rejection_reason'),
            ('022', 'verification_records', 'reviewed_at'),
            ('022', 'verification_records', 'evidence_files'),
            ('022', 'verification_records', 'reverification_due_at')
    ) AS ec(mig_id, tname, cname)
    LEFT JOIN information_schema.columns col
      ON col.table_schema = 'public' AND col.table_name = ec.tname AND col.column_name = ec.cname

    UNION ALL

    -- D. Key constraints & indexes (017, 019, 020, 021, 022)
    SELECT
        400 + ROW_NUMBER() OVER (ORDER BY ek.mig_id, ek.tname, ek.obj_name),
        ek.mig_id,
        ek.kind,
        'public.' || ek.tname || '.' || ek.obj_name,
        CASE
            WHEN ek.kind = 'CONSTRAINT' AND con.conname IS NOT NULL THEN 'PRESENT'
            WHEN ek.kind = 'INDEX' AND idx.indexname IS NOT NULL THEN 'PRESENT'
            ELSE 'MISSING'
        END,
        CASE
            WHEN ek.kind = 'CONSTRAINT' AND con.conname IS NOT NULL THEN pg_catalog.pg_get_constraintdef(con.oid, TRUE)
            WHEN ek.kind = 'INDEX' AND idx.indexname IS NOT NULL THEN idx.indexdef
            ELSE 'Not present in pg_constraint / pg_indexes'
        END
    FROM (
        VALUES
            ('017', 'CONSTRAINT', 'recruiter_profiles', 'recruiter_profiles_verification_status_check'),
            ('017', 'CONSTRAINT', 'job_reports', 'job_reports_target_required'),
            ('017', 'CONSTRAINT', 'job_reports', 'job_reports_no_self_report'),
            ('017', 'INDEX', 'user_blocks', 'idx_user_blocks_blocked_user'),
            ('019', 'INDEX', 'notifications', 'uq_notifications_job_match_once'),
            ('020', 'CONSTRAINT', 'verification_records', 'chk_verification_records_document_size'),
            ('021', 'INDEX', 'support_requests', 'idx_support_requests_user'),
            ('021', 'INDEX', 'support_requests', 'idx_support_requests_status'),
            ('021', 'INDEX', 'audit_logs', 'idx_audit_logs_job_notif_dispatch'),
            ('022', 'CONSTRAINT', 'verification_records', 'chk_verification_records_level'),
            ('022', 'CONSTRAINT', 'verification_records', 'chk_verification_records_no_raw_kyc_pii'),
            ('022', 'CONSTRAINT', 'verification_records', 'chk_verification_records_l1_provider_mode'),
            ('022', 'CONSTRAINT', 'verification_records', 'chk_verification_records_evidence_array'),
            ('022', 'INDEX', 'verification_records', 'idx_verification_user_type_status')
    ) AS ek(mig_id, kind, tname, obj_name)
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
    LEFT JOIN pg_catalog.pg_class cl ON cl.relnamespace = n.oid AND cl.relname = ek.tname
    LEFT JOIN pg_catalog.pg_constraint con ON ek.kind = 'CONSTRAINT' AND con.conrelid = cl.oid AND con.conname = ek.obj_name
    LEFT JOIN pg_catalog.pg_indexes idx ON ek.kind = 'INDEX' AND idx.schemaname = 'public' AND idx.tablename = ek.tname AND idx.indexname = ek.obj_name

    UNION ALL

    -- E. Key functions with exact signature matching (017-022)
    SELECT
        500 + ROW_NUMBER() OVER (ORDER BY ef.mig_id, ef.fname),
        ef.mig_id,
        'FUNCTION',
        'public.' || ef.fname || '(' || ef.sig || ')',
        CASE WHEN p.oid IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END,
        CASE
            WHEN p.oid IS NOT NULL THEN
                'secdef=' || p.prosecdef::text || ', owner=' || pg_catalog.pg_get_userbyid(p.proowner) || ', config=' || COALESCE(array_to_string(p.proconfig, ';'), 'none')
            ELSE 'Exact signature not found'
        END
    FROM (
        VALUES
            ('017', 'is_privileged_or_other_admin', 'uuid'),
            ('017', 'protect_recruiter_verification_status', ''),
            ('017', 'is_users_blocked', 'uuid, uuid'),
            ('017', 'protect_audit_logs_immutability', ''),
            ('018', 'withdraw_application', 'uuid'),
            ('018', 'update_application_status', 'uuid, text, text'),
            ('018', 'enforce_interview_integrity', ''),
            ('018', 'mark_conversation_messages_read', 'uuid'),
            ('018', 'withdraw_employment_dispute', 'uuid, text'),
            ('018', 'create_hiring_offer', 'uuid, date'),
            ('018', 'confirm_hiring_offer', 'uuid'),
            ('018', 'resolve_employment_dispute', 'uuid, text, text, text'),
            ('019', 'protect_notifications_immutability', ''),
            ('019', 'is_notification_enabled_for_user', 'uuid, text'),
            ('019', 'filter_notifications_by_preferences', ''),
            ('019', '_dispatch_matching_job_notifications_internal', 'uuid'),
            ('019', 'notify_matching_workers_for_job', 'uuid'),
            ('019', 'handle_job_published_notifications', ''),
            ('019', 'handle_application_submitted_notification', ''),
            ('019', 'handle_interview_notification', ''),
            ('019', 'handle_new_message_notification', ''),
            ('019', 'handle_employment_lifecycle_notification', ''),
            ('020', 'protect_verification_record_integrity', ''),
            ('020', 'validate_profile_avatar_url', ''),
            ('021', 'get_application_applicant_profile', 'uuid'),
            ('021', 'get_recruiter_applicants_summary', 'uuid[]'),
            ('021', 'get_public_job_recruiter_summary', 'uuid'),
            ('021', 'protect_job_translation_integrity', ''),
            ('021', 'guard_initial_job_vacancy_count', ''),
            ('021', 'reconcile_failed_job_notifications', 'integer'),
            ('022', '_is_recruiter_fully_verified_internal', 'uuid'),
            ('022', 'is_recruiter_fully_verified', 'uuid'),
            ('022', 'enforce_recruiter_verification_on_jobs', '')
    ) AS ef(mig_id, fname, sig)
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
    LEFT JOIN pg_catalog.pg_proc p
      ON p.pronamespace = n.oid
     AND p.proname = ef.fname
     AND p.prokind IN ('f', 'p')
     AND pg_catalog.oidvectortypes(p.proargtypes) = ef.sig

    UNION ALL

    -- F. Key triggers (017-022)
    SELECT
        600 + ROW_NUMBER() OVER (ORDER BY etr.mig_id, etr.tname, etr.tg_name),
        etr.mig_id,
        'TRIGGER',
        'public.' || etr.tname || ' -> ' || etr.tg_name,
        CASE WHEN t.oid IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END,
        COALESCE('enabled=' || t.tgenabled::text, 'Trigger absent')
    FROM (
        VALUES
            ('017', 'recruiter_profiles', 'protect_recruiter_verification_status'),
            ('017', 'audit_logs', 'protect_audit_logs_immutability'),
            ('018', 'interviews', 'trg_enforce_interview_integrity'),
            ('019', 'notifications', 'trg_protect_notifications_immutability'),
            ('019', 'notifications', 'trg_filter_notifications_by_preferences'),
            ('019', 'jobs', 'trg_notify_job_published'),
            ('019', 'applications', 'trg_notify_application_submitted'),
            ('019', 'interviews', 'trg_notify_interview_event'),
            ('019', 'messages', 'trg_notify_new_message'),
            ('019', 'employment_records', 'trg_notify_employment_lifecycle'),
            ('020', 'verification_records', 'trg_protect_verification_record_integrity'),
            ('020', 'profiles', 'trg_validate_profile_avatar_url'),
            ('021', 'job_translations', 'trg_protect_job_translation_integrity'),
            ('021', 'jobs', 'trg_guard_initial_job_vacancy_count'),
            ('022', 'jobs', 'trg_enforce_recruiter_verification_on_jobs')
    ) AS etr(mig_id, tname, tg_name)
    LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = 'public'
    LEFT JOIN pg_catalog.pg_class cl ON cl.relnamespace = n.oid AND cl.relname = etr.tname
    LEFT JOIN pg_catalog.pg_trigger t ON t.tgrelid = cl.oid AND t.tgname = etr.tg_name AND NOT t.tgisinternal

    UNION ALL

    -- G. Key RLS & storage policies (016-022) — prints expression prefix so 002/020 vs 022 versions are clear
    SELECT
        700 + ROW_NUMBER() OVER (ORDER BY ep.mig_id, ep.sch, ep.tbl, ep.pname),
        ep.mig_id,
        'POLICY',
        ep.sch || '.' || ep.tbl || ' :: ' || ep.pname,
        CASE WHEN pol.policyname IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END,
        COALESCE(
            'cmd=' || pol.cmd || ' | expr=' || LEFT(COALESCE(pol.with_check, pol.qual, ''), 140),
            'Policy absent'
        )
    FROM (
        VALUES
            ('016', 'storage', 'objects', 'Workers can upload own resume files'),
            ('016/020', 'storage', 'objects', 'Recruiters can view resume files shared through applications'),
            ('017', 'public', 'recruiter_profiles', 'Admins can view all recruiter profiles'),
            ('017', 'public', 'recruiter_profiles', 'Admins can moderate other recruiter profiles'),
            ('017', 'public', 'audit_logs', 'Admins can view audit logs'),
            ('017', 'public', 'job_reports', 'Admins can view all job reports'),
            ('018', 'public', 'moderation_appeals', 'Users can submit own appeals'),
            ('020', 'public', 'verification_records', 'Admins can view verification records'),
            ('020/022', 'storage', 'objects', 'Users can upload verification docs for own pending records'),
            ('020/022', 'storage', 'objects', 'Users can view own active verification documents'),
            ('020/022', 'storage', 'objects', 'Admins can review verification documents'),
            ('020', 'storage', 'objects', 'Public can view profile avatars'),
            ('021', 'public', 'support_requests', 'Users can view own support requests'),
            ('021', 'public', 'support_requests', 'Admins can view all support requests'),
            ('021', 'public', 'support_requests', 'Users can submit own support requests'),
            ('002/022', 'public', 'jobs', 'Recruiters can create their own jobs'),
            ('002/022', 'public', 'jobs', 'Recruiters can update their own jobs'),
            ('002/022', 'public', 'job_skills', 'Recruiters can add skills to own jobs'),
            ('003/022', 'public', 'job_schedules', 'Recruiters manage schedules of own jobs'),
            ('002/022', 'public', 'job_translations', 'Recruiters can add translations to own jobs')
    ) AS ep(mig_id, sch, tbl, pname)
    LEFT JOIN pg_catalog.pg_policies pol
      ON pol.schemaname = ep.sch AND pol.tablename = ep.tbl AND pol.policyname = ep.pname

    UNION ALL

    -- H. Storage buckets (016, 020, 022)
    SELECT
        800 + ROW_NUMBER() OVER (ORDER BY eb.bid),
        eb.mig_id,
        'STORAGE_BUCKET',
        eb.bid,
        CASE
            WHEN NOT (SELECT readable FROM bucket_access) THEN 'METADATA_UNAVAILABLE'
            WHEN lb.id IS NOT NULL THEN 'PRESENT'
            ELSE 'MISSING'
        END,
        COALESCE(
            'public=' || lb.is_public::text || ', max_bytes=' || COALESCE(lb.file_size_limit::text, 'NULL') || ', mimes=' || COALESCE(lb.mimes, 'NULL'),
            'Bucket not configured'
        )
    FROM (
        VALUES
            ('016', 'resumes'),
            ('020/022', 'verification-documents'),
            ('020', 'avatars')
    ) AS eb(mig_id, bid)
    LEFT JOIN live_buckets lb ON lb.id = eb.bid

    UNION ALL

    -- I. Realtime publication membership (018, 019)
    SELECT
        900 + ROW_NUMBER() OVER (ORDER BY er.tbl),
        er.mig_id,
        'REALTIME_PUBLICATION',
        'supabase_realtime :: public.' || er.tbl,
        CASE WHEN pt.tablename IS NOT NULL THEN 'PRESENT' ELSE 'MISSING' END,
        CASE WHEN pt.tablename IS NOT NULL THEN 'Included in publication supabase_realtime' ELSE 'Not in supabase_realtime' END
    FROM (
        VALUES
            ('018', 'messages'),
            ('019', 'notifications')
    ) AS er(mig_id, tbl)
    LEFT JOIN pg_catalog.pg_publication_tables pt
      ON pt.pubname = 'supabase_realtime' AND pt.schemaname = 'public' AND pt.tablename = er.tbl
)
SELECT
    migration_scope,
    object_kind,
    object_name,
    live_status,
    details
FROM checks
ORDER BY sort_order, migration_scope, object_kind, object_name;
