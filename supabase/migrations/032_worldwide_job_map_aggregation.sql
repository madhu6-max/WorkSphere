-- Incremental migration: Worldwide Interactive Job Discovery Map aggregation RPC.
-- Preserves all existing migrations (001–031), RLS, blocking rules, and security model.
-- Do NOT rewrite previous migrations; review and apply this file separately to live Supabase.
--
-- Schema note:
--   public.jobs currently stores: country_code, state_region, city, locality, postal_code,
--   latitude, longitude. It does NOT have a dedicated `district` column.
--   Therefore this RPC NEVER guesses or fabricates district assignments; it returns
--   `'district_available', false` in its metadata. To add verified district aggregation later,
--   add a nullable `district TEXT` column populated from verified Geoapify/admin geocoding.
--
-- Security:
--   SECURITY INVOKER with `SET search_path = ''`, so existing RLS policies and user roles
--   are enforced automatically. Authenticated users never see drafts, closed/filled/expired
--   jobs, their own recruiter listings (matching Find Jobs behavior), or blocked recruiters.
--   Jobs without valid publishable coordinates contribute to country/state/city/locality
--   counts when administrative location text exists, and are NEVER emitted with invented
--   coordinates at the `jobs` (street) level.
--
-- Remote jobs:
--   Remote-only jobs (work_mode = 'REMOTE') are never assigned fake physical coordinates
--   at the `jobs` level; their eligible count is returned honestly as `remote_jobs`.
--
-- Rollback:
--   DROP FUNCTION IF EXISTS public.get_worldwide_job_map(text, double precision, double precision, double precision, double precision, jsonb, integer);
--   DROP INDEX IF EXISTS public.idx_jobs_published_geo_admin;
--   DROP INDEX IF EXISTS public.idx_jobs_published_coords;

BEGIN;

CREATE INDEX IF NOT EXISTS idx_jobs_published_geo_admin
  ON public.jobs (country_code, state_region, city, locality)
  WHERE status = 'PUBLISHED';

CREATE INDEX IF NOT EXISTS idx_jobs_published_coords
  ON public.jobs (latitude, longitude)
  WHERE status = 'PUBLISHED' AND latitude IS NOT NULL AND longitude IS NOT NULL;

CREATE OR REPLACE FUNCTION public.get_worldwide_job_map(
  p_level text DEFAULT 'country',
  p_min_lat double precision DEFAULT -90,
  p_min_lng double precision DEFAULT -180,
  p_max_lat double precision DEFAULT 90,
  p_max_lng double precision DEFAULT 180,
  p_filters jsonb DEFAULT '{}'::jsonb,
  p_limit integer DEFAULT 150
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_level text := lower(coalesce(nullif(btrim(p_level), ''), 'country'));
  v_limit integer := greatest(1, least(coalesce(p_limit, 150), 200));
  v_min_lat double precision := greatest(-90, least(90, coalesce(p_min_lat, -90)));
  v_max_lat double precision := greatest(-90, least(90, coalesce(p_max_lat, 90)));
  v_min_lng double precision := greatest(-180, least(180, coalesce(p_min_lng, -180)));
  v_max_lng double precision := greatest(-180, least(180, coalesce(p_max_lng, 180)));
  v_uid uuid := auth.uid();
  v_q text := nullif(btrim(coalesce(p_filters->>'q', '')), '');
  v_category_id text := nullif(btrim(coalesce(p_filters->>'categoryId', '')), '');
  v_country text := nullif(upper(btrim(coalesce(p_filters->>'countryCode', ''))), '');
  v_state text := nullif(btrim(coalesce(p_filters->>'stateRegion', '')), '');
  v_city text := nullif(btrim(coalesce(p_filters->>'city', '')), '');
  v_locality text := nullif(btrim(coalesce(p_filters->>'locality', '')), '');
  v_emp_type text := nullif(btrim(coalesce(p_filters->>'employmentType', '')), '');
  v_work_mode text := nullif(btrim(coalesce(p_filters->>'workMode', '')), '');
  v_remote_scope text := nullif(lower(btrim(coalesce(p_filters->>'remoteScope', ''))), '');
  v_currency text := nullif(upper(btrim(coalesce(p_filters->>'currencyCode', ''))), '');
  v_freq text := nullif(btrim(coalesce(p_filters->>'paymentFrequency', '')), '');
  v_salary_min numeric := CASE
    WHEN coalesce(p_filters->>'salaryMin', '') ~ '^[0-9]+(\.[0-9]+)?$'
    THEN (p_filters->>'salaryMin')::numeric ELSE NULL END;
  v_salary_max numeric := CASE
    WHEN coalesce(p_filters->>'salaryMax', '') ~ '^[0-9]+(\.[0-9]+)?$'
    THEN (p_filters->>'salaryMax')::numeric ELSE NULL END;
  v_disclosed_only boolean := coalesce((p_filters->>'disclosedSalaryOnly')::boolean, false);
  v_urgent_only boolean := coalesce((p_filters->>'urgentOnly')::boolean, false);
  v_date_posted text := nullif(lower(btrim(coalesce(p_filters->>'datePosted', ''))), '');
  v_cutoff timestamptz := NULL;
  v_exp text := nullif(lower(btrim(coalesce(p_filters->>'experience', ''))), '');
  v_qual text := nullif(btrim(coalesce(p_filters->>'qualification', '')), '');
  v_shift text := nullif(btrim(coalesce(p_filters->>'shift', '')), '');
  v_discovery text := nullif(lower(btrim(coalesce(p_filters->>'discovery', ''))), '');
  v_result jsonb;
BEGIN
  IF v_level NOT IN ('country', 'state', 'city', 'locality', 'jobs') THEN
    RAISE EXCEPTION 'Invalid map aggregation level: %', v_level USING ERRCODE = '22023';
  END IF;

  IF v_date_posted = '24h' THEN
    v_cutoff := now() - interval '24 hours';
  ELSIF v_date_posted = '7d' THEN
    v_cutoff := now() - interval '7 days';
  ELSIF v_date_posted = '30d' THEN
    v_cutoff := now() - interval '30 days';
  END IF;

  WITH eligible AS (
    SELECT DISTINCT
      j.id,
      j.title,
      upper(nullif(btrim(j.country_code), '')) AS country_code,
      nullif(btrim(j.state_region), '') AS state_region,
      nullif(btrim(j.city), '') AS city,
      nullif(btrim(j.locality), '') AS locality,
      j.employment_type,
      j.work_mode,
      j.experience_required,
      j.salary_min,
      j.salary_max,
      upper(nullif(btrim(j.currency_code), '')) AS currency_code,
      j.payment_frequency,
      coalesce(j.urgent, false) AS urgent,
      j.latitude,
      j.longitude,
      (
        j.latitude IS NOT NULL
        AND j.longitude IS NOT NULL
        AND j.latitude BETWEEN -90 AND 90
        AND j.longitude BETWEEN -180 AND 180
        AND j.work_mode IS DISTINCT FROM 'REMOTE'
      ) AS has_valid_coords
    FROM public.jobs j
    WHERE j.status = 'PUBLISHED'
      AND j.vacancies > j.filled_vacancies
      AND (j.expires_at IS NULL OR j.expires_at > now())
      AND (v_uid IS NULL OR j.recruiter_id <> v_uid)
      AND (v_uid IS NULL OR NOT public.is_users_blocked(v_uid, j.recruiter_id))
      AND (v_country IS NULL OR upper(btrim(j.country_code)) = v_country)
      AND (v_state IS NULL OR j.state_region ILIKE '%' || v_state || '%')
      AND (v_city IS NULL OR j.city ILIKE '%' || v_city || '%')
      AND (v_locality IS NULL OR j.locality ILIKE '%' || v_locality || '%')
      AND (v_emp_type IS NULL OR j.employment_type = v_emp_type)
      AND (v_work_mode IS NULL OR j.work_mode = v_work_mode)
      AND (
        v_work_mode IS DISTINCT FROM 'REMOTE'
        OR v_remote_scope IS NULL
        OR (v_remote_scope = 'worldwide' AND (
          j.description ILIKE '%worldwide%'
          OR j.description ILIKE '%work from anywhere%'
          OR j.description ILIKE '%global remote%'
          OR coalesce(j.requirements, '') ILIKE '%worldwide%'
        ))
        OR (v_remote_scope = 'country' AND nullif(btrim(j.country_code), '') IS NOT NULL)
        OR (v_remote_scope = 'unspecified' AND nullif(btrim(j.country_code), '') IS NULL)
      )
      AND (v_category_id IS NULL OR j.category_id::text = v_category_id)
      AND (v_currency IS NULL OR upper(btrim(j.currency_code)) = v_currency)
      AND (v_freq IS NULL OR j.payment_frequency = v_freq)
      AND (NOT v_disclosed_only OR j.salary_min IS NOT NULL OR j.salary_max IS NOT NULL)
      AND (v_salary_min IS NULL OR j.salary_max >= v_salary_min OR (j.salary_max IS NULL AND j.salary_min >= v_salary_min))
      AND (v_salary_max IS NULL OR j.salary_min <= v_salary_max OR (j.salary_min IS NULL AND j.salary_max <= v_salary_max))
      AND (NOT v_urgent_only OR coalesce(j.urgent, false) = true)
      AND (v_cutoff IS NULL OR coalesce(j.published_at, j.created_at) >= v_cutoff)
      AND (
        v_exp IS NULL
        OR (v_exp = 'fresher' AND (
          coalesce(j.experience_required, '') ILIKE '%fresher%'
          OR coalesce(j.experience_required, '') ILIKE '%entry%'
          OR coalesce(j.experience_required, '') ILIKE '%0 year%'
          OR coalesce(j.experience_required, '') ILIKE '%no experience%'
          OR coalesce(j.experience_required, '') ILIKE '%trainee%'
          OR j.title ILIKE '%fresher%'
          OR j.description ILIKE '%freshers welcome%'
        ))
        OR (v_exp <> 'fresher' AND (
          coalesce(j.experience_required, '') ILIKE '%' || v_exp || '%'
          OR coalesce(j.requirements, '') ILIKE '%' || v_exp || '%'
        ))
      )
      AND (
        v_qual IS NULL
        OR coalesce(j.requirements, '') ILIKE '%' || v_qual || '%'
        OR j.description ILIKE '%' || v_qual || '%'
        OR j.title ILIKE '%' || v_qual || '%'
      )
      AND (
        v_shift IS NULL
        OR coalesce(j.working_hours, '') ILIKE '%' || v_shift || '%'
        OR j.description ILIKE '%' || v_shift || '%'
        OR j.title ILIKE '%' || v_shift || '%'
      )
      AND (
        v_discovery IS DISTINCT FROM 'flexible_inclusive'
        OR j.work_mode IN ('REMOTE', 'HYBRID')
        OR j.employment_type IN ('PART_TIME', 'FREELANCE', 'CONTRACT')
        OR j.description ILIKE '%return-to-work%'
        OR j.description ILIKE '%flexible%'
        OR j.description ILIKE '%inclusive%'
      )
      AND (
        v_q IS NULL
        OR j.title ILIKE '%' || v_q || '%'
        OR j.description ILIKE '%' || v_q || '%'
        OR coalesce(j.requirements, '') ILIKE '%' || v_q || '%'
        OR coalesce(j.custom_category, '') ILIKE '%' || v_q || '%'
        OR coalesce(j.city, '') ILIKE '%' || v_q || '%'
        OR coalesce(j.state_region, '') ILIKE '%' || v_q || '%'
        OR coalesce(j.locality, '') ILIKE '%' || v_q || '%'
      )
  ),
  totals AS (
    SELECT
      count(*) AS total_jobs,
      count(*) FILTER (WHERE work_mode = 'REMOTE') AS remote_jobs
    FROM eligible
  ),
  country_rows AS (
    SELECT
      count(*) AS job_count,
      coalesce(country_code, '') AS sort_label,
      jsonb_build_object(
        'level', 'country',
        'key', coalesce(country_code, 'UNKNOWN'),
        'label', coalesce(country_code, 'Unspecified'),
        'country_code', country_code,
        'state_region', NULL,
        'city', NULL,
        'locality', NULL,
        'count', count(*),
        'coord_count', count(*) FILTER (WHERE has_valid_coords),
        'remote_count', count(*) FILTER (WHERE work_mode = 'REMOTE'),
        'lat', avg(latitude) FILTER (WHERE has_valid_coords),
        'lng', avg(longitude) FILTER (WHERE has_valid_coords)
      ) AS row_json
    FROM eligible
    WHERE v_level = 'country' AND country_code IS NOT NULL
    GROUP BY country_code
    ORDER BY job_count DESC, sort_label ASC
    LIMIT v_limit
  ),
  state_rows AS (
    SELECT
      count(*) AS job_count,
      coalesce(state_region, '') AS sort_label,
      jsonb_build_object(
        'level', 'state',
        'key', coalesce(country_code, '') || '|' || coalesce(state_region, 'UNSPECIFIED'),
        'label', coalesce(state_region, coalesce(country_code, 'Unspecified')),
        'country_code', country_code,
        'state_region', state_region,
        'city', NULL,
        'locality', NULL,
        'count', count(*),
        'coord_count', count(*) FILTER (WHERE has_valid_coords),
        'remote_count', count(*) FILTER (WHERE work_mode = 'REMOTE'),
        'lat', avg(latitude) FILTER (WHERE has_valid_coords),
        'lng', avg(longitude) FILTER (WHERE has_valid_coords)
      ) AS row_json
    FROM eligible
    WHERE v_level = 'state'
      AND country_code IS NOT NULL
      AND (
        NOT has_valid_coords
        OR (latitude BETWEEN v_min_lat AND v_max_lat AND longitude BETWEEN v_min_lng AND v_max_lng)
      )
    GROUP BY country_code, state_region
    ORDER BY job_count DESC, sort_label ASC
    LIMIT v_limit
  ),
  city_rows AS (
    SELECT
      count(*) AS job_count,
      coalesce(city, '') AS sort_label,
      jsonb_build_object(
        'level', 'city',
        'key', coalesce(country_code, '') || '|' || coalesce(state_region, '') || '|' || coalesce(city, 'UNSPECIFIED'),
        'label', coalesce(city, coalesce(state_region, 'Unspecified')),
        'country_code', country_code,
        'state_region', state_region,
        'city', city,
        'locality', NULL,
        'count', count(*),
        'coord_count', count(*) FILTER (WHERE has_valid_coords),
        'remote_count', count(*) FILTER (WHERE work_mode = 'REMOTE'),
        'lat', avg(latitude) FILTER (WHERE has_valid_coords),
        'lng', avg(longitude) FILTER (WHERE has_valid_coords)
      ) AS row_json
    FROM eligible
    WHERE v_level = 'city'
      AND (city IS NOT NULL OR state_region IS NOT NULL)
      AND (
        NOT has_valid_coords
        OR (latitude BETWEEN v_min_lat AND v_max_lat AND longitude BETWEEN v_min_lng AND v_max_lng)
      )
    GROUP BY country_code, state_region, city
    ORDER BY job_count DESC, sort_label ASC
    LIMIT v_limit
  ),
  locality_rows AS (
    SELECT
      count(*) AS job_count,
      coalesce(locality, coalesce(city, '')) AS sort_label,
      jsonb_build_object(
        'level', 'locality',
        'key', coalesce(country_code, '') || '|' || coalesce(state_region, '') || '|' || coalesce(city, '') || '|' || coalesce(locality, 'UNSPECIFIED'),
        'label', coalesce(locality, coalesce(city, 'Unspecified')),
        'country_code', country_code,
        'state_region', state_region,
        'city', city,
        'locality', locality,
        'count', count(*),
        'coord_count', count(*) FILTER (WHERE has_valid_coords),
        'remote_count', count(*) FILTER (WHERE work_mode = 'REMOTE'),
        'lat', avg(latitude) FILTER (WHERE has_valid_coords),
        'lng', avg(longitude) FILTER (WHERE has_valid_coords)
      ) AS row_json
    FROM eligible
    WHERE v_level = 'locality'
      AND has_valid_coords
      AND latitude BETWEEN v_min_lat AND v_max_lat
      AND longitude BETWEEN v_min_lng AND v_max_lng
    GROUP BY country_code, state_region, city, locality
    ORDER BY job_count DESC, sort_label ASC
    LIMIT v_limit
  ),
  street_count AS (
    SELECT count(*) AS cnt
    FROM eligible
    WHERE v_level = 'jobs'
      AND has_valid_coords
      AND latitude BETWEEN v_min_lat AND v_max_lat
      AND longitude BETWEEN v_min_lng AND v_max_lng
  ),
  street_rows AS (
    SELECT
      id,
      title,
      country_code,
      state_region,
      city,
      locality,
      employment_type,
      work_mode,
      experience_required,
      salary_min,
      salary_max,
      currency_code,
      payment_frequency,
      urgent,
      latitude,
      longitude
    FROM eligible
    WHERE v_level = 'jobs'
      AND has_valid_coords
      AND latitude BETWEEN v_min_lat AND v_max_lat
      AND longitude BETWEEN v_min_lng AND v_max_lng
    ORDER BY urgent DESC, id ASC
    LIMIT v_limit
  )
  SELECT jsonb_build_object(
    'level', v_level,
    'total_jobs', (SELECT total_jobs FROM totals),
    'total_in_view', CASE v_level
      WHEN 'country' THEN (SELECT total_jobs FROM totals)
      WHEN 'state' THEN coalesce((SELECT sum(job_count) FROM state_rows), 0)
      WHEN 'city' THEN coalesce((SELECT sum(job_count) FROM city_rows), 0)
      WHEN 'locality' THEN coalesce((SELECT sum(job_count) FROM locality_rows), 0)
      ELSE (SELECT cnt FROM street_count)
    END,
    'remote_jobs', (SELECT remote_jobs FROM totals),
    'district_available', false,
    'buckets', CASE v_level
      WHEN 'country' THEN coalesce((SELECT jsonb_agg(row_json ORDER BY job_count DESC, sort_label ASC) FROM country_rows), '[]'::jsonb)
      WHEN 'state' THEN coalesce((SELECT jsonb_agg(row_json ORDER BY job_count DESC, sort_label ASC) FROM state_rows), '[]'::jsonb)
      WHEN 'city' THEN coalesce((SELECT jsonb_agg(row_json ORDER BY job_count DESC, sort_label ASC) FROM city_rows), '[]'::jsonb)
      WHEN 'locality' THEN coalesce((SELECT jsonb_agg(row_json ORDER BY job_count DESC, sort_label ASC) FROM locality_rows), '[]'::jsonb)
      ELSE '[]'::jsonb
    END,
    'jobs', CASE
      WHEN v_level = 'jobs' THEN coalesce((SELECT jsonb_agg(to_jsonb(street_rows)) FROM street_rows), '[]'::jsonb)
      ELSE '[]'::jsonb
    END
  )
  INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_worldwide_job_map(text, double precision, double precision, double precision, double precision, jsonb, integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_worldwide_job_map(text, double precision, double precision, double precision, double precision, jsonb, integer) TO authenticated;

COMMIT;
