-- Additional grants and trigger-only hardening following reconciled 017–029.
-- Does not change user rows. Trigger invocation does not require caller EXECUTE.
BEGIN;
ALTER FUNCTION public.guard_vacancy_count() SET search_path = '';
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.support_requests TO service_role;
DO $$
DECLARE r record;
BEGIN
 FOR r IN
   SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prokind='f'
     AND p.prorettype IN ('trigger'::regtype,'event_trigger'::regtype)
 LOOP
   EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated',r.proname,r.args);
 END LOOP;
END $$;
COMMIT;
