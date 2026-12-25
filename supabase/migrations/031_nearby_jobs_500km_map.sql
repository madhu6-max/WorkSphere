-- Incremental migration: expand Nearby Jobs maximum search radius from 100 km to 500 km
-- and include public worksite coordinates + metadata needed for map markers.
-- Preserves all existing security, RLS, blocking, role, and eligibility checks.
-- Do NOT rewrite migration 030; apply this migration separately after review.
--
-- Rollback:
--   Re-run the find_nearby_jobs function definition from 030_nearby_jobs_contact_agent.sql.

BEGIN;

CREATE OR REPLACE FUNCTION public.find_nearby_jobs(
  p_lat double precision,
  p_lng double precision,
  p_radius integer DEFAULT 100,
  p_page integer DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'JOB_SEEKER'
  ) THEN
    RAISE EXCEPTION 'Job seeker role required' USING ERRCODE = '42501';
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL
     OR NOT (p_lat BETWEEN -90 AND 90 AND p_lng BETWEEN -180 AND 180)
     OR p_radius IS NULL OR p_radius NOT BETWEEN 1 AND 500
     OR p_page IS NULL OR p_page NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Invalid coordinates, radius or page' USING ERRCODE = '22023';
  END IF;

  WITH positioned AS (
    SELECT
      j.id,
      j.title,
      j.employment_type,
      j.work_mode,
      j.locality,
      j.city,
      j.state_region,
      j.country_code,
      j.salary_min,
      j.salary_max,
      j.currency_code,
      j.payment_frequency,
      j.urgent,
      j.latitude,
      j.longitude,
      j.vacancies - j.filled_vacancies AS open_vacancies,
      6371.0088 * 2 * asin(sqrt(least(1.0, greatest(0.0,
        power(sin(radians(j.latitude - p_lat) / 2), 2)
        + cos(radians(p_lat)) * cos(radians(j.latitude))
        * power(sin(radians(j.longitude - p_lng) / 2), 2)
      )))) AS distance_km
    FROM public.jobs j
    WHERE j.status = 'PUBLISHED'
      AND j.recruiter_id <> auth.uid()
      AND j.vacancies > j.filled_vacancies
      AND (j.expires_at IS NULL OR j.expires_at > now())
      AND j.work_mode IS DISTINCT FROM 'REMOTE'
      AND j.latitude BETWEEN greatest(-90, p_lat - p_radius / 110.0) AND least(90, p_lat + p_radius / 110.0)
      AND j.longitude BETWEEN -180 AND 180
      AND NOT public.is_users_blocked(auth.uid(), j.recruiter_id)
  ),
  eligible AS (
    SELECT * FROM positioned WHERE distance_km <= p_radius
  ),
  items AS (
    SELECT * FROM eligible ORDER BY distance_km, id LIMIT 20 OFFSET ((p_page - 1) * 20)
  )
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM eligible),
    'jobs', coalesce((SELECT jsonb_agg(to_jsonb(items) ORDER BY distance_km, id) FROM items), '[]'::jsonb)
  )
  INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.find_nearby_jobs(double precision, double precision, integer, integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.find_nearby_jobs(double precision, double precision, integer, integer) TO authenticated;

COMMIT;
