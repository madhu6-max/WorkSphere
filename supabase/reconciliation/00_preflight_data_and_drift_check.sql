-- ============================================================================
-- WORKSPHERE: STAGE 0 — READ-ONLY PRE-FLIGHT DATA & DEFINITION DRIFT CHECK
-- Run manually in Supabase Dashboard SQL Editor BEFORE executing Stages 1–5.
--
-- Strictly READ-ONLY: zero DDL, zero DML, zero locks, zero PII exposure.
-- Purpose:
--   1. Inspect definitions of overlapping baseline objects (004/006/009/016/002)
--      against intended 017–021 definitions.
--   2. Inspect live row counts that could leave NOT VALID constraints unvalidated
--      or require manual approval (e.g., duplicate auto-match notifications in 019).
-- ============================================================================

WITH data_checks AS (
    SELECT
        '1_DATA_PRECHECK'::text AS category,
        'recruiter_profiles.invalid_or_null_verification_status (017)'::text AS check_item,
        (
            SELECT COUNT(*)::bigint
            FROM public.recruiter_profiles
            WHERE verification_status IS NULL
               OR verification_status NOT IN ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED')
        ) AS row_count,
        'Must be 0 for 017 VALIDATE CONSTRAINT recruiter_profiles_verification_status_check; if >0 constraint remains NOT VALID until remediated.'::text AS guidance

    UNION ALL

    SELECT
        '1_DATA_PRECHECK',
        'job_reports.missing_target_or_self_report (017)',
        (
            SELECT COUNT(*)::bigint
            FROM public.job_reports
            WHERE (job_id IS NULL AND reported_user_id IS NULL)
               OR (reported_user_id IS NOT NULL AND reporter_id = reported_user_id)
        ),
        'Must be 0 for 017 VALIDATE CONSTRAINT job_reports_target_required & job_reports_no_self_report.'

    UNION ALL

    SELECT
        '1_DATA_PRECHECK',
        'notifications.duplicate_job_match_rows (019)',
        (
            SELECT COALESCE(SUM(cnt - 1), 0)::bigint
            FROM (
                SELECT COUNT(*) AS cnt
                FROM public.notifications
                WHERE related_job_id IS NOT NULL
                  AND notification_type IN ('NEW_MATCHING_JOB', 'URGENT_JOB_MATCH')
                GROUP BY user_id, related_job_id
                HAVING COUNT(*) > 1
            ) dup
        ),
        'If >0, Stage 3 (019) pauses uq_notifications_job_match_once until duplicate deletion is manually approved.'

    UNION ALL

    SELECT
        '1_DATA_PRECHECK',
        'profiles.invalid_or_private_avatar_urls (020)',
        (
            SELECT COUNT(*)::bigint
            FROM public.profiles
            WHERE avatar_url IS NOT NULL
              AND BTRIM(avatar_url) <> ''
              AND (
                  avatar_url !~* '^https?://'
                  OR avatar_url ~* '/storage/v1/(?:object|render/image)/(?:public|sign|authenticated)/(?:resumes|verification-documents)/'
              )
        ),
        'Informational count of legacy avatar_url rows; Stage 4 trigger enforces rules on future INSERT/UPDATE.'

    UNION ALL

    SELECT
        '1_DATA_PRECHECK',
        'countries.already_populated_default_timezone (004/021)',
        (
            SELECT COUNT(*)::bigint
            FROM public.countries
            WHERE default_timezone IS NOT NULL
              AND BTRIM(default_timezone) <> ''
        ),
        'Shows how many country rows already have non-null default_timezone before Stage 5 (021) populates missing single-zone countries.'

    UNION ALL

    SELECT
        '1_DATA_PRECHECK',
        'jobs.negative_or_invalid_vacancies_before_publish (021)',
        (
            SELECT COUNT(*)::bigint
            FROM public.jobs
            WHERE filled_vacancies IS NULL
               OR filled_vacancies < 0
               OR vacancies < 1
               OR filled_vacancies > vacancies
        ),
        'Must be 0; Stage 5 guard_initial_job_vacancy_count enforces 0 filled_vacancies on future INSERTs.'
),
definition_checks AS (
    SELECT
        '2_DRIFT_CHECK'::text AS category,
        'function: public.' || p.proname || '(' || pg_catalog.oidvectortypes(p.proargtypes) || ')' AS check_item,
        1::bigint AS row_count,
        CASE
            WHEN p.proname = 'create_hiring_offer' THEN
                CASE WHEN pg_catalog.pg_get_functiondef(p.oid) ILIKE '%is_users_blocked%'
                     THEN 'MATCHES_018 (includes is_users_blocked)'
                     ELSE 'DIFFERS_BASELINE_006 (lacks is_users_blocked — Stage 2 upgrades)'
                END
            WHEN p.proname = 'confirm_hiring_offer' THEN
                CASE WHEN pg_catalog.pg_get_functiondef(p.oid) ILIKE '%is_users_blocked%'
                     THEN 'MATCHES_018 (includes is_users_blocked)'
                     ELSE 'DIFFERS_BASELINE_006 (lacks is_users_blocked — Stage 2 upgrades)'
                END
            WHEN p.proname = 'resolve_employment_dispute' THEN
                CASE WHEN pg_catalog.pg_get_functiondef(p.oid) ILIKE '%reporter_id, v_dispute.reported_user_id%'
                     THEN 'MATCHES_018 (includes admin self-dispute guard)'
                     ELSE 'DIFFERS_BASELINE_009 (lacks admin self-dispute guard — Stage 2 upgrades)'
                END
            ELSE 'secdef=' || p.prosecdef::text || ', config=' || COALESCE(array_to_string(p.proconfig, ';'), 'none')
        END AS guidance
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
          'create_hiring_offer',
          'confirm_hiring_offer',
          'resolve_employment_dispute',
          'cancel_unjoined_employment',
          'guard_vacancy_count',
          'get_application_applicant_profile',
          'get_recruiter_applicants_summary',
          'get_public_job_recruiter_summary',
          'protect_job_translation_integrity',
          'guard_initial_job_vacancy_count',
          'reconcile_failed_job_notifications'
      )

    UNION ALL

    SELECT
        '2_DRIFT_CHECK',
        'policy: ' || pol.schemaname || '.' || pol.tablename || ' :: ' || pol.policyname,
        1::bigint,
        'cmd=' || pol.cmd || ' | check=' || LEFT(COALESCE(pol.with_check, pol.qual, ''), 140)
    FROM pg_catalog.pg_policies pol
    WHERE (pol.schemaname = 'public' AND pol.tablename IN ('jobs', 'resumes', 'moderation_appeals', 'job_translations', 'interviews', 'conversations', 'messages', 'applications', 'job_reports', 'audit_logs', 'recruiter_profiles', 'verification_records'))
       OR (pol.schemaname = 'storage' AND pol.tablename = 'objects')
)
SELECT category, check_item, row_count, guidance
FROM (
    SELECT * FROM data_checks
    UNION ALL
    SELECT * FROM definition_checks
) all_checks
ORDER BY category, check_item;
