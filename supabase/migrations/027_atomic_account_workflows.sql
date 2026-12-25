-- Forward migration: self-scoped transactional account operations.
-- Invoker security retains existing RLS/triggers. No service key in the browser.
BEGIN;

CREATE OR REPLACE FUNCTION public.activate_my_workspace(p_role text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('JOB_SEEKER','RECRUITER') THEN
    RAISE EXCEPTION 'Invalid workspace role' USING ERRCODE = '22023';
  END IF;
  -- Same lock order as onboarding; serializes duplicate requests for this account.
  PERFORM 1 FROM public.profiles WHERE id=v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account profile is missing' USING ERRCODE='P0002'; END IF;
  INSERT INTO public.user_roles(user_id,role) VALUES(v_uid,p_role)
    ON CONFLICT(user_id,role) DO NOTHING;
  IF p_role='JOB_SEEKER' THEN
    INSERT INTO public.worker_profiles(user_id) VALUES(v_uid) ON CONFLICT(user_id) DO NOTHING;
  ELSE
    INSERT INTO public.recruiter_profiles(user_id,recruiter_type) VALUES(v_uid,'INDIVIDUAL')
      ON CONFLICT(user_id) DO NOTHING;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.activate_my_workspace(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.activate_my_workspace(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_my_onboarding(p_data jsonb)
RETURNS timestamptz LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_worker boolean;
  v_recruiter boolean;
  v_experience numeric;
  v_country text;
  v_language text;
  v_availability text;
  v_types text[];
  v_categories uuid[];
  v_skills uuid[];
  v_interests uuid[];
  v_availability_id uuid;
  v_search_id uuid;
  v_recruiter_country text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_data IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object'
    OR octet_length(p_data::text)>65536 OR p_data ? 'userId' OR p_data ? 'user_id' THEN
    RAISE EXCEPTION 'Invalid onboarding payload' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.profiles WHERE id=v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account profile is missing' USING ERRCODE='P0002'; END IF;
  v_worker := coalesce((p_data->>'enableWorker')::boolean,false);
  v_recruiter := coalesce((p_data->>'enableRecruiter')::boolean,false);
  IF NOT (v_worker OR v_recruiter) THEN
    RAISE EXCEPTION 'Choose at least one workspace' USING ERRCODE='22023';
  END IF;
  IF jsonb_typeof(p_data->'selectedSkills') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_data->'selectedInterestIds') IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_data->'selectedSkills') NOT BETWEEN 1 AND 100
    OR jsonb_array_length(p_data->'selectedInterestIds') NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Choose at least one skill and one interest (maximum 100 each)' USING ERRCODE='22023';
  END IF;
  SELECT array_agg(s.skill_id) INTO v_skills FROM jsonb_to_recordset(p_data->'selectedSkills') AS s(skill_id uuid,skill_level text);
  SELECT array_agg(x::uuid) INTO v_interests FROM jsonb_array_elements_text(p_data->'selectedInterestIds') AS x;
  IF cardinality(v_skills) IS DISTINCT FROM (SELECT count(DISTINCT x)::int FROM unnest(v_skills) x)
    OR cardinality(v_interests) IS DISTINCT FROM (SELECT count(DISTINCT x)::int FROM unnest(v_interests) x)
    OR NOT (SELECT count(*)=cardinality(v_skills) FROM public.skills WHERE id=ANY(v_skills))
    OR NOT (SELECT count(*)=cardinality(v_interests) FROM public.interests WHERE id=ANY(v_interests))
    OR EXISTS(SELECT 1 FROM jsonb_to_recordset(p_data->'selectedSkills') AS s(skill_id uuid,skill_level text)
              WHERE coalesce(s.skill_level,'INTERMEDIATE') NOT IN ('BEGINNER','INTERMEDIATE','ADVANCED','EXPERT')) THEN
    RAISE EXCEPTION 'Invalid or duplicate catalogue selections' USING ERRCODE='22023';
  END IF;
  IF length(btrim(coalesce(p_data->>'fullName',''))) NOT BETWEEN 1 AND 200
    OR length(coalesce(p_data->>'phone',''))>40
    OR length(coalesce(p_data->>'workerBio',''))>5000
    OR length(coalesce(p_data->>'preferredCity',''))>150
    OR length(coalesce(p_data->>'preferredHours',''))>150 THEN
    RAISE EXCEPTION 'Invalid profile text fields' USING ERRCODE='22023';
  END IF;
  v_country := nullif(btrim(p_data->>'preferredCountry'),'');
  v_language := coalesce(nullif(btrim(p_data->>'preferredLanguage'),''),'en');
  v_experience := coalesce((p_data->>'experienceYears')::numeric,0);
  IF v_experience<0 OR v_experience>99 OR NOT EXISTS(SELECT 1 FROM public.languages WHERE language_tag=v_language AND is_active)
    OR v_country IS NULL OR NOT EXISTS(SELECT 1 FROM public.countries WHERE country_code=v_country AND is_active) THEN
    RAISE EXCEPTION 'Invalid experience, language or country' USING ERRCODE='22023';
  END IF;
  IF v_worker THEN
    IF jsonb_typeof(p_data->'preferredJobTypes') IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_data->'preferredJobTypes') NOT BETWEEN 1 AND 15
       OR jsonb_typeof(p_data->'selectedCategoryIds') IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_data->'selectedCategoryIds')>100 THEN
      RAISE EXCEPTION 'Invalid worker preferences' USING ERRCODE='22023';
    END IF;
    SELECT array_agg(DISTINCT x) INTO v_types FROM jsonb_array_elements_text(p_data->'preferredJobTypes') AS x;
    IF EXISTS(SELECT 1 FROM unnest(v_types) x WHERE x IS NULL OR x NOT IN
      ('FULL_TIME','PART_TIME','DAILY_WAGE','TEMPORARY','SEASONAL','CONTRACT','FREELANCE','INTERNSHIP','RECURRING')) THEN
      RAISE EXCEPTION 'Invalid employment type' USING ERRCODE='22023';
    END IF;
    SELECT coalesce(array_agg(DISTINCT x::uuid),ARRAY[]::uuid[]) INTO v_categories
      FROM jsonb_array_elements_text(p_data->'selectedCategoryIds') AS x;
    IF NOT (SELECT count(*)=cardinality(v_categories) FROM public.job_categories WHERE id=ANY(v_categories) AND is_active) THEN
      RAISE EXCEPTION 'Invalid category selection' USING ERRCODE='22023';
    END IF;
    v_availability := coalesce(nullif(p_data->>'availabilityStatus',''),'AVAILABLE');
    IF v_availability NOT IN ('AVAILABLE','AVAILABLE_FROM_DATE','WEEKENDS_ONLY','PART_TIME_ONLY','TEMPORARILY_UNAVAILABLE','EMPLOYED') THEN
      RAISE EXCEPTION 'Invalid availability' USING ERRCODE='22023';
    END IF;
  END IF;

  INSERT INTO public.user_skills(user_id,skill_id,skill_level,years_experience)
    SELECT v_uid,s.skill_id,coalesce(s.skill_level,'INTERMEDIATE'),v_experience
    FROM jsonb_to_recordset(p_data->'selectedSkills') AS s(skill_id uuid,skill_level text)
    ON CONFLICT(user_id,skill_id) DO UPDATE SET skill_level=excluded.skill_level,years_experience=excluded.years_experience;
  INSERT INTO public.user_interests(user_id,interest_id)
    SELECT v_uid,x FROM unnest(v_interests) x ON CONFLICT(user_id,interest_id) DO NOTHING;
  -- Compare with actual current database state, never with stale browser row IDs.
  DELETE FROM public.user_skills WHERE user_id=v_uid AND NOT(skill_id=ANY(v_skills));
  DELETE FROM public.user_interests WHERE user_id=v_uid AND NOT(interest_id=ANY(v_interests));

  IF v_worker THEN
    PERFORM public.activate_my_workspace('JOB_SEEKER');
    UPDATE public.worker_profiles SET bio=nullif(btrim(p_data->>'workerBio'),''),
      experience_years=v_experience, preferred_country=v_country,
      preferred_city=nullif(btrim(p_data->>'preferredCity'),''),preferred_job_types=v_types,
      willing_to_relocate=coalesce((p_data->>'willingToRelocate')::boolean,false),
      availability_status=v_availability,updated_at=v_now WHERE user_id=v_uid;
    SELECT id INTO v_availability_id FROM public.worker_availability WHERE worker_id=v_uid
      ORDER BY updated_at DESC NULLS LAST,id DESC LIMIT 1 FOR UPDATE;
    IF v_availability_id IS NULL THEN
      INSERT INTO public.worker_availability(worker_id,availability_status,available_from,preferred_hours,updated_at)
        VALUES(v_uid,v_availability,CASE WHEN v_availability='AVAILABLE_FROM_DATE' THEN nullif(p_data->>'availableFrom','')::date END,
        nullif(btrim(p_data->>'preferredHours'),''),v_now);
    ELSE
      UPDATE public.worker_availability SET availability_status=v_availability,
        available_from=CASE WHEN v_availability='AVAILABLE_FROM_DATE' THEN nullif(p_data->>'availableFrom','')::date END,
        preferred_hours=nullif(btrim(p_data->>'preferredHours'),''),updated_at=v_now
        WHERE id=v_availability_id AND worker_id=v_uid;
    END IF;
    SELECT id INTO v_search_id FROM public.saved_searches WHERE user_id=v_uid AND search_name='Onboarding Category Preferences'
      ORDER BY updated_at DESC,id DESC LIMIT 1 FOR UPDATE;
    IF v_search_id IS NOT NULL THEN
      UPDATE public.saved_searches SET query_filters=jsonb_build_object('category_ids',v_categories),updated_at=v_now
        WHERE id=v_search_id AND user_id=v_uid;
    ELSIF cardinality(v_categories)>0 THEN
      INSERT INTO public.saved_searches(user_id,search_name,query_filters,alert_enabled)
        VALUES(v_uid,'Onboarding Category Preferences',jsonb_build_object('category_ids',v_categories),false);
    END IF;
  END IF;
  IF v_recruiter THEN
    -- Onboarding is not the recruiter verification/profile editing path.
    -- Existing recruiter type and verified profile context remain unchanged.
    v_recruiter_country := coalesce(nullif(btrim(p_data->>'recruiterCountry'),''),v_country);
    IF NOT EXISTS(SELECT 1 FROM public.countries WHERE country_code=v_recruiter_country AND is_active)
       OR coalesce(p_data->>'recruiterType','INDIVIDUAL') NOT IN ('INDIVIDUAL','BUSINESS','ORGANIZATION')
       OR length(coalesce(p_data->>'businessName',''))>200 OR length(coalesce(p_data->>'recruiterDescription',''))>5000
       OR length(coalesce(p_data->>'recruiterCity',''))>150 OR length(coalesce(p_data->>'recruiterWebsite',''))>500 THEN
      RAISE EXCEPTION 'Invalid recruiter profile data' USING ERRCODE='22023';
    END IF;
    INSERT INTO public.user_roles(user_id,role) VALUES(v_uid,'RECRUITER') ON CONFLICT(user_id,role) DO NOTHING;
    INSERT INTO public.recruiter_profiles(user_id,recruiter_type,business_name,description,country_code,city,website)
      VALUES(v_uid,coalesce(p_data->>'recruiterType','INDIVIDUAL'),nullif(btrim(p_data->>'businessName'),''),
      nullif(btrim(p_data->>'recruiterDescription'),''),v_recruiter_country,
      nullif(btrim(coalesce(p_data->>'recruiterCity',p_data->>'preferredCity')),''),nullif(btrim(p_data->>'recruiterWebsite'),''))
      ON CONFLICT(user_id) DO NOTHING;
  END IF;
  UPDATE public.profiles SET full_name=btrim(p_data->>'fullName'),phone=nullif(btrim(p_data->>'phone'),''),
    preferred_language=v_language,country_code=v_country,onboarding_completed_at=v_now,updated_at=v_now WHERE id=v_uid;
  RETURN v_now;
END;
$$;
REVOKE ALL ON FUNCTION public.save_my_onboarding(jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.save_my_onboarding(jsonb) TO authenticated;
COMMIT;
