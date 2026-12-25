-- Incremental migration: Worldwide Interactive Job Discovery Map aggregation RPC.
-- Preserves all existing migrations (001–031), RLS, blocking rules, and security model.
-- Do NOT rewrite previous migrations; review and apply this file separately to live Supabase.
--
-- Live schema status (verified):
--   - Migration 031 is already applied.
--   - Migration 032 has NOT been applied yet.
--   - public.jobs columns: country_code, state_region, city, locality, postal_code,
--     latitude, longitude. There is NO `district` column and NO structured
--     `remote_eligibility` column.
--   - Therefore:
--     1. District aggregation is intentionally omitted (`district_available: false`)
--        and reserved as a separate future enhancement using verified geographic data.
--     2. Remote worldwide eligibility is NEVER guessed from free-text descriptions
--        or employer country (`remoteScope = 'worldwide'` returns 0 with an honest note).
--
-- Key guarantees:
--   - Exact totals (`total_jobs`, `total_in_view`, `total_buckets`) are computed BEFORE
--     applying `LIMIT p_limit`, with separate `returned_*` and `truncated_*` fields.
--   - `total_in_view` counts ONLY eligible jobs inside the actual visible bounding box;
--     jobs lacking valid physical coordinates are tracked separately in `non_mappable_jobs`
--     (and `unlocated_matching_region` when explicitly drilling into a region filter).
--   - International Date Line (IDL) crossing & wrapped longitudes (e.g. min=170, max=-170
--     or span >= 360) are handled accurately.
--   - Strict input validation, authentication, role check, SECURITY INVOKER,
--     `SET search_path = ''`, and existing RLS / blocking enforcement.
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
  v_uid uuid := auth.uid();
  v_level text := lower(coalesce(nullif(btrim(p_level), ''), 'country'));
  v_filters jsonb := coalesce(p_filters, '{}'::jsonb);
  v_limit integer := coalesce(p_limit, 150);
  v_full_lng boolean := false;
  v_norm_min_lng double precision;
  v_norm_max_lng double precision;
  v_crosses_idl boolean := false;
  v_q text;
  v_category_id uuid;
  v_category_id_raw text;
  v_country text;
  v_state text;
  v_city text;
  v_locality text;
  v_emp_type text;
  v_work_mode text;
  v_remote_scope text;
  v_currency text;
  v_freq text;
  v_salary_min numeric;
  v_salary_max numeric;
  v_disclosed_only boolean;
  v_urgent_only boolean;
  v_date_posted text;
  v_cutoff timestamptz := NULL;
  v_exp text;
  v_qual text;
  v_shift text;
  v_discovery text;
  v_has_region_filter boolean := false;
  v_remote_scope_note text := NULL;
  v_result jsonb;
BEGIN
  -- 1. Authentication & platform role authorization
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = v_uid
      AND ur.role IN ('JOB_SEEKER', 'RECRUITER', 'ADMIN')
  ) THEN
    RAISE EXCEPTION 'Authorized platform role required' USING ERRCODE = '42501';
  END IF;

  -- 2. Strict input validation
  IF v_level NOT IN ('country', 'state', 'city', 'locality', 'jobs') THEN
    RAISE EXCEPTION 'Invalid map aggregation level: %', v_level USING ERRCODE = '22023';
  END IF;

  IF v_limit < 1 OR v_limit > 200 THEN
    RAISE EXCEPTION 'Limit must be between 1 and 200' USING ERRCODE = '22023';
  END IF;

  IF p_min_lat IS NULL OR p_max_lat IS NULL
     OR p_min_lat IN ('NaN'::double precision, 'Infinity'::double precision, '-Infinity'::double precision)
     OR p_max_lat IN ('NaN'::double precision, 'Infinity'::double precision, '-Infinity'::double precision)
     OR p_min_lat < -90 OR p_min_lat > 90
     OR p_max_lat < -90 OR p_max_lat > 90
     OR p_min_lat > p_max_lat THEN
    RAISE EXCEPTION 'Invalid latitude bounds' USING ERRCODE = '22023';
  END IF;

  IF p_min_lng IS NULL OR p_max_lng IS NULL
     OR p_min_lng IN ('NaN'::double precision, 'Infinity'::double precision, '-Infinity'::double precision)
     OR p_max_lng IN ('NaN'::double precision, 'Infinity'::double precision, '-Infinity'::double precision) THEN
    RAISE EXCEPTION 'Invalid longitude bounds' USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(v_filters) <> 'object' THEN
    RAISE EXCEPTION 'Filters must be a JSON object' USING ERRCODE = '22023';
  END IF;

  -- Normalize longitude bounds and detect full-world span or antimeridian (IDL) crossing
  IF (p_max_lng - p_min_lng) >= 360 THEN
    v_full_lng := true;
    v_norm_min_lng := -180;
    v_norm_max_lng := 180;
  ELSE
    v_norm_min_lng := p_min_lng - 360.0 * floor((p_min_lng + 180.0) / 360.0);
    v_norm_max_lng := p_max_lng - 360.0 * floor((p_max_lng + 180.0) / 360.0);
    IF v_norm_min_lng > v_norm_max_lng THEN
      v_crosses_idl := true;
    END IF;
  END IF;

  -- Parse & validate filters consistently with Find Jobs List View
  v_q := nullif(btrim(coalesce(v_filters->>'q', '')), '');
  v_category_id_raw := nullif(btrim(coalesce(v_filters->>'categoryId', '')), '');
  IF v_category_id_raw IS NOT NULL THEN
    IF v_category_id_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_category_id := v_category_id_raw::uuid;
    ELSE
      RAISE EXCEPTION 'Invalid categoryId UUID' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_country := nullif(upper(btrim(coalesce(v_filters->>'countryCode', ''))), '');
  IF v_country IS NOT NULL AND v_country !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'Invalid ISO country code' USING ERRCODE = '22023';
  END IF;

  v_state := nullif(btrim(coalesce(v_filters->>'stateRegion', '')), '');
  v_city := nullif(btrim(coalesce(v_filters->>'city', '')), '');
  v_locality := nullif(btrim(coalesce(v_filters->>'locality', '')), '');
  v_has_region_filter := (v_country IS NOT NULL OR v_state IS NOT NULL OR v_city IS NOT NULL OR v_locality IS NOT NULL);

  v_emp_type := nullif(upper(btrim(coalesce(v_filters->>'employmentType', ''))), '');
  v_work_mode := nullif(upper(btrim(coalesce(v_filters->>'workMode', ''))), '');
  IF v_work_mode IS NOT NULL AND v_work_mode NOT IN ('ONSITE', 'HYBRID', 'REMOTE') THEN
    RAISE EXCEPTION 'Invalid workMode' USING ERRCODE = '22023';
  END IF;

  v_remote_scope := nullif(lower(btrim(coalesce(v_filters->>'remoteScope', ''))), '');
  IF v_remote_scope IS NOT NULL AND v_remote_scope NOT IN ('country', 'worldwide', 'unspecified') THEN
    RAISE EXCEPTION 'Invalid remoteScope' USING ERRCODE = '22023';
  END IF;
  IF v_work_mode = 'REMOTE' AND v_remote_scope = 'worldwide' THEN
    v_remote_scope_note := 'No structured worldwide remote eligibility field exists in schema; unreliable free-text inference is disabled.';
  END IF;

  v_currency := nullif(upper(btrim(coalesce(v_filters->>'currencyCode', ''))), '');
  IF v_currency IS NOT NULL AND v_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Invalid ISO currency code' USING ERRCODE = '22023';
  END IF;

  v_freq := nullif(upper(btrim(coalesce(v_filters->>'paymentFrequency', ''))), '');
  IF v_freq IS NOT NULL AND v_freq NOT IN ('HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY', 'PER_TASK') THEN
    RAISE EXCEPTION 'Invalid paymentFrequency' USING ERRCODE = '22023';
  END IF;

  IF coalesce(v_filters->>'salaryMin', '') <> '' THEN
    IF (v_filters->>'salaryMin') !~ '^[0-9]+(\.[0-9]+)?$' THEN
      RAISE EXCEPTION 'Invalid salaryMin' USING ERRCODE = '22023';
    END IF;
    v_salary_min := (v_filters->>'salaryMin')::numeric;
  END IF;

  IF coalesce(v_filters->>'salaryMax', '') <> '' THEN
    IF (v_filters->>'salaryMax') !~ '^[0-9]+(\.[0-9]+)?$' THEN
      RAISE EXCEPTION 'Invalid salaryMax' USING ERRCODE = '22023';
    END IF;
    v_salary_max := (v_filters->>'salaryMax')::numeric;
  END IF;

  IF v_salary_min IS NOT NULL AND v_salary_max IS NOT NULL AND v_salary_min > v_salary_max THEN
    RAISE EXCEPTION 'salaryMin cannot exceed salaryMax' USING ERRCODE = '22023';
  END IF;

  v_disclosed_only := coalesce((v_filters->>'disclosedSalaryOnly')::boolean, false);
  v_urgent_only := coalesce((v_filters->>'urgentOnly')::boolean, false);
  v_date_posted := nullif(lower(btrim(coalesce(v_filters->>'datePosted', ''))), '');
  IF v_date_posted = '24h' THEN
    v_cutoff := now() - interval '24 hours';
  ELSIF v_date_posted = '7d' THEN
    v_cutoff := now() - interval '7 days';
  ELSIF v_date_posted = '30d' THEN
    v_cutoff := now() - interval '30 days';
  ELSIF v_date_posted IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid datePosted value' USING ERRCODE = '22023';
  END IF;

  v_exp := nullif(lower(btrim(coalesce(v_filters->>'experience', ''))), '');
  v_qual := nullif(btrim(coalesce(v_filters->>'qualification', '')), '');
  v_shift := nullif(btrim(coalesce(v_filters->>'shift', '')), '');
  v_discovery := nullif(lower(btrim(coalesce(v_filters->>'discovery', ''))), '');

  -- 3. Query eligible unique jobs with exact pre-LIMIT totals and IDL-safe viewport check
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
      AND j.recruiter_id <> v_uid
      AND NOT public.is_users_blocked(v_uid, j.recruiter_id)
      AND (v_country IS NULL OR upper(btrim(j.country_code)) = v_country)
      AND (v_state IS NULL OR j.state_region ILIKE '%' || v_state || '%')
      AND (v_city IS NULL OR j.city ILIKE '%' || v_city || '%')
      AND (v_locality IS NULL OR j.locality ILIKE '%' || v_locality || '%')
      AND (v_emp_type IS NULL OR j.employment_type = v_emp_type)
      AND (v_work_mode IS NULL OR j.work_mode = v_work_mode)
      -- Honest remote eligibility filter (no unreliable text or employer-country inference)
      AND (
        v_work_mode IS DISTINCT FROM 'REMOTE'
        OR v_remote_scope IS NULL
        OR (v_remote_scope = 'country' AND nullif(btrim(j.country_code), '') IS NOT NULL)
        OR (v_remote_scope = 'unspecified' AND nullif(btrim(j.country_code), '') IS NULL)
        OR (v_remote_scope = 'worldwide' AND false)
      )
      AND (v_category_id IS NULL OR j.category_id = v_category_id)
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
          OR coalesce(j.experience_required, '') ILIKE '%0-1%'
          OR coalesce(j.experience_required, '') ILIKE '%0–1%'
          OR coalesce(j.experience_required, '') ILIKE '%no experience%'
          OR coalesce(j.experience_required, '') ILIKE '%trainee%'
          OR j.title ILIKE '%fresher%'
          OR j.title ILIKE '%entry level%'
          OR j.title ILIKE '%trainee%'
          OR coalesce(j.requirements, '') ILIKE '%fresher%'
          OR coalesce(j.requirements, '') ILIKE '%no experience%'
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
        OR j.title ILIKE '%women%'
        OR j.title ILIKE '%returnship%'
        OR j.title ILIKE '%flexible%'
        OR j.description ILIKE '%return-to-work%'
        OR j.description ILIKE '%return to work%'
        OR j.description ILIKE '%career break%'
        OR j.description ILIKE '%returnship%'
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
  scoped AS (
    SELECT
      e.*,
      (
        e.has_valid_coords
        AND e.latitude BETWEEN p_min_lat AND p_max_lat
        AND (
          v_full_lng
          OR (NOT v_crosses_idl AND e.longitude BETWEEN v_norm_min_lng AND v_norm_max_lng)
          OR (v_crosses_idl AND (e.longitude >= v_norm_min_lng OR e.longitude <= v_norm_max_lng))
        )
      ) AS in_viewport
    FROM eligible e
  ),
  totals AS (
    SELECT
      count(*) AS total_jobs,
      count(*) FILTER (WHERE work_mode = 'REMOTE') AS remote_jobs,
      count(*) FILTER (WHERE work_mode IS DISTINCT FROM 'REMOTE' AND NOT has_valid_coords) AS non_mappable_jobs,
      count(*) FILTER (WHERE in_viewport) AS mappable_in_view,
      count(*) FILTER (
        WHERE v_has_region_filter
          AND work_mode IS DISTINCT FROM 'REMOTE'
          AND NOT has_valid_coords
      ) AS unlocated_matching_region
    FROM scoped
  ),
  -- Full unbounded buckets per level (computed BEFORE LIMIT v_limit)
  country_all AS (
    SELECT
      count(*) AS job_count,
      coalesce(country_code, '') AS sort_label,
      jsonb_build_object(
        'level', 'country',
        'key', country_code,
        'label', country_code,
        'country_code', country_code,
        'state_region', NULL,
        'city', NULL,
        'locality', NULL,
        'count', count(*),
        'coord_count', count(*) FILTER (WHERE has_valid_coords),
        'non_mappable_count', count(*) FILTER (WHERE work_mode IS DISTINCT FROM 'REMOTE' AND NOT has_valid_coords),
        'remote_count', count(*) FILTER (WHERE work_mode = 'REMOTE'),
        'lat', avg(latitude) FILTER (WHERE has_valid_coords),
        'lng', avg(longitude) FILTER (WHERE has_valid_coords)
      ) AS row_json
    FROM scoped
    WHERE v_level = 'country' AND country_code IS NOT NULL
    GROUP BY country_code
  ),
  country_limited AS (
    SELECT * FROM country_all ORDER BY job_count DESC, sort_label ASC LIMIT v_limit
  ),
  state_all AS (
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
        'non_mappable_count', count(*) FILTER (WHERE work_mode IS DISTINCT FROM 'REMOTE' AND NOT has_valid_coords),
        'remote_count', count(*) FILTER (WHERE work_mode = 'REMOTE'),
        'lat', avg(latitude) FILTER (WHERE has_valid_coords),
        'lng', avg(longitude) FILTER (WHERE has_valid_coords)
      ) AS row_json
    FROM scoped
    WHERE v_level = 'state'
      AND country_code IS NOT NULL
      AND (
        in_viewport
        OR (v_has_region_filter AND NOT has_valid_coords AND work_mode IS DISTINCT FROM 'REMOTE')
      )
    GROUP BY country_code, state_region
  ),
  state_limited AS (
    SELECT * FROM state_all ORDER BY job_count DESC, sort_label ASC LIMIT v_limit
  ),
  city_all AS (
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
        'non_mappable_count', count(*) FILTER (WHERE work_mode IS DISTINCT FROM 'REMOTE' AND NOT has_valid_coords),
        'remote_count', count(*) FILTER (WHERE work_mode = 'REMOTE'),
        'lat', avg(latitude) FILTER (WHERE has_valid_coords),
        'lng', avg(longitude) FILTER (WHERE has_valid_coords)
      ) AS row_json
    FROM scoped
    WHERE v_level = 'city'
      AND (city IS NOT NULL OR state_region IS NOT NULL)
      AND (
        in_viewport
        OR (v_has_region_filter AND NOT has_valid_coords AND work_mode IS DISTINCT FROM 'REMOTE')
      )
    GROUP BY country_code, state_region, city
  ),
  city_limited AS (
    SELECT * FROM city_all ORDER BY job_count DESC, sort_label ASC LIMIT v_limit
  ),
  locality_all AS (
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
        'non_mappable_count', 0,
        'remote_count', 0,
        'lat', avg(latitude),
        'lng', avg(longitude)
      ) AS row_json
    FROM scoped
    WHERE v_level = 'locality' AND in_viewport
    GROUP BY country_code, state_region, city, locality
  ),
  locality_limited AS (
    SELECT * FROM locality_all ORDER BY job_count DESC, sort_label ASC LIMIT v_limit
  ),
  street_all AS (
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
    FROM scoped
    WHERE v_level = 'jobs' AND in_viewport
  ),
  street_limited AS (
    SELECT * FROM street_all ORDER BY urgent DESC, id ASC LIMIT v_limit
  ),
  counts_meta AS (
    SELECT
      CASE v_level
        WHEN 'country' THEN (SELECT count(*) FROM country_all)
        WHEN 'state' THEN (SELECT count(*) FROM state_all)
        WHEN 'city' THEN (SELECT count(*) FROM city_all)
        WHEN 'locality' THEN (SELECT count(*) FROM locality_all)
        ELSE (SELECT count(*) FROM street_all)
      END AS total_groups,
      CASE v_level
        WHEN 'country' THEN (SELECT count(*) FROM country_limited)
        WHEN 'state' THEN (SELECT count(*) FROM state_limited)
        WHEN 'city' THEN (SELECT count(*) FROM city_limited)
        WHEN 'locality' THEN (SELECT count(*) FROM locality_limited)
        ELSE (SELECT count(*) FROM street_limited)
      END AS returned_groups
  )
  SELECT jsonb_build_object(
    'level', v_level,
    'total_jobs', (SELECT total_jobs FROM totals),
    'total_in_view', (SELECT mappable_in_view FROM totals),
    'non_mappable_jobs', (SELECT non_mappable_jobs FROM totals),
    'unlocated_matching_region', (SELECT unlocated_matching_region FROM totals),
    'remote_jobs', (SELECT remote_jobs FROM totals),
    'total_buckets', CASE WHEN v_level = 'jobs' THEN 0 ELSE (SELECT total_groups FROM counts_meta) END,
    'returned_buckets', CASE WHEN v_level = 'jobs' THEN 0 ELSE (SELECT returned_groups FROM counts_meta) END,
    'truncated_buckets', CASE WHEN v_level = 'jobs' THEN 0 ELSE greatest(0, (SELECT total_groups - returned_groups FROM counts_meta)) END,
    'total_street_jobs', CASE WHEN v_level = 'jobs' THEN (SELECT total_groups FROM counts_meta) ELSE 0 END,
    'returned_street_jobs', CASE WHEN v_level = 'jobs' THEN (SELECT returned_groups FROM counts_meta) ELSE 0 END,
    'truncated_street_jobs', CASE WHEN v_level = 'jobs' THEN greatest(0, (SELECT total_groups - returned_groups FROM counts_meta)) ELSE 0 END,
    'truncated', (SELECT total_groups > returned_groups FROM counts_meta),
    'district_available', false,
    'remote_scope_note', v_remote_scope_note,
    'buckets', CASE v_level
      WHEN 'country' THEN coalesce((SELECT jsonb_agg(row_json ORDER BY job_count DESC, sort_label ASC) FROM country_limited), '[]'::jsonb)
      WHEN 'state' THEN coalesce((SELECT jsonb_agg(row_json ORDER BY job_count DESC, sort_label ASC) FROM state_limited), '[]'::jsonb)
      WHEN 'city' THEN coalesce((SELECT jsonb_agg(row_json ORDER BY job_count DESC, sort_label ASC) FROM city_limited), '[]'::jsonb)
      WHEN 'locality' THEN coalesce((SELECT jsonb_agg(row_json ORDER BY job_count DESC, sort_label ASC) FROM locality_limited), '[]'::jsonb)
      ELSE '[]'::jsonb
    END,
    'jobs', CASE
      WHEN v_level = 'jobs' THEN coalesce((SELECT jsonb_agg(to_jsonb(street_limited)) FROM street_limited), '[]'::jsonb)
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
