-- Proposed category guard, generated from application rules; test in staging before applying.
BEGIN;
CREATE OR REPLACE FUNCTION public.enforce_category_verification_on_jobs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 v_needle text; v_bucket text; v_country text; v_remote boolean; v_expiry boolean; v_ok boolean;
BEGIN
 IF NEW.status IS DISTINCT FROM 'PUBLISHED' THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' THEN
  IF OLD.status = 'PUBLISHED'
   AND NEW.category_id IS NOT DISTINCT FROM OLD.category_id
   AND NEW.custom_category IS NOT DISTINCT FROM OLD.custom_category
   AND NEW.country_code IS NOT DISTINCT FROM OLD.country_code
   AND NEW.work_mode IS NOT DISTINCT FROM OLD.work_mode
   AND NEW.recruiter_id IS NOT DISTINCT FROM OLD.recruiter_id
   AND auth.uid() IS DISTINCT FROM NEW.recruiter_id THEN RETURN NEW; END IF;
 END IF;
 SELECT lower(trim(COALESCE(c.name,'') || ' ' || COALESCE(NEW.custom_category,''))) INTO v_needle
 FROM (SELECT 1) seed LEFT JOIN public.job_categories c ON c.id=NEW.category_id;
 v_bucket := CASE
  WHEN strpos(v_needle, 'domestic') > 0 OR strpos(v_needle, 'household') > 0 OR strpos(v_needle, 'babysit') > 0 OR strpos(v_needle, 'elderly care') > 0 OR strpos(v_needle, 'housekeeping') > 0 OR strpos(v_needle, 'maid') > 0 THEN 'DOMESTIC'
  WHEN strpos(v_needle, 'agriculture') > 0 OR strpos(v_needle, 'farming') > 0 OR strpos(v_needle, 'forestry') > 0 OR strpos(v_needle, 'crop') > 0 OR strpos(v_needle, 'livestock') > 0 OR strpos(v_needle, 'dairy') > 0 OR strpos(v_needle, 'horticulture') > 0 THEN 'AGRICULTURE'
  WHEN strpos(v_needle, 'driving') > 0 OR strpos(v_needle, 'transport') > 0 OR strpos(v_needle, 'chauffeur') > 0 OR strpos(v_needle, 'fleet') > 0 OR strpos(v_needle, 'truck') > 0 OR v_needle ~ '(^|[^a-z0-9])bus([^a-z0-9]|$)' THEN 'DRIVING'
  WHEN strpos(v_needle, 'delivery') > 0 OR strpos(v_needle, 'courier') > 0 OR strpos(v_needle, 'logistics') > 0 OR strpos(v_needle, 'warehouse') > 0 OR strpos(v_needle, 'dispatch') > 0 THEN 'DELIVERY'
  WHEN strpos(v_needle, 'retail') > 0 OR strpos(v_needle, 'sales') > 0 OR strpos(v_needle, 'customer service') > 0 OR strpos(v_needle, 'store') > 0 OR strpos(v_needle, 'shop') > 0 OR strpos(v_needle, 'cashier') > 0 THEN 'RETAIL'
  WHEN strpos(v_needle, 'hospitality') > 0 OR strpos(v_needle, 'food') > 0 OR strpos(v_needle, 'beverage') > 0 OR strpos(v_needle, 'hotel') > 0 OR strpos(v_needle, 'restaurant') > 0 OR strpos(v_needle, 'catering') > 0 OR strpos(v_needle, 'kitchen') > 0 THEN 'HOSPITALITY'
  WHEN strpos(v_needle, 'healthcare') > 0 OR strpos(v_needle, 'caregiving') > 0 OR strpos(v_needle, 'nursing') > 0 OR strpos(v_needle, 'medical') > 0 OR strpos(v_needle, 'clinic') > 0 OR strpos(v_needle, 'pharmacy') > 0 OR strpos(v_needle, 'patient') > 0 THEN 'HEALTHCARE'
  WHEN strpos(v_needle, 'construction') > 0 OR strpos(v_needle, 'civil') > 0 OR strpos(v_needle, 'masonry') > 0 OR strpos(v_needle, 'carpentry') > 0 OR strpos(v_needle, 'scaffolding') > 0 THEN 'CONSTRUCTION'
  WHEN strpos(v_needle, 'skilled trades') > 0 OR strpos(v_needle, 'maintenance') > 0 OR strpos(v_needle, 'electrical') > 0 OR strpos(v_needle, 'plumbing') > 0 OR strpos(v_needle, 'welding') > 0 OR strpos(v_needle, 'hvac') > 0 OR strpos(v_needle, 'mechanic') > 0 THEN 'SKILLED_TRADES'
  WHEN strpos(v_needle, 'security') > 0 OR strpos(v_needle, 'facility management') > 0 OR strpos(v_needle, 'patrol') > 0 OR strpos(v_needle, 'guard') > 0 THEN 'SECURITY'
  WHEN strpos(v_needle, 'education') > 0 OR strpos(v_needle, 'training') > 0 OR strpos(v_needle, 'tutoring') > 0 OR strpos(v_needle, 'school') > 0 OR strpos(v_needle, 'coaching') > 0 THEN 'EDUCATION'
  WHEN strpos(v_needle, 'manufacturing') > 0 OR strpos(v_needle, 'factory') > 0 OR strpos(v_needle, 'production') > 0 OR strpos(v_needle, 'garment') > 0 OR strpos(v_needle, 'assembly') > 0 THEN 'MANUFACTURING'
  WHEN strpos(v_needle, 'energy') > 0 OR strpos(v_needle, 'utilities') > 0 OR strpos(v_needle, 'environment') > 0 OR strpos(v_needle, 'solar') > 0 OR strpos(v_needle, 'water') > 0 THEN 'ENERGY'
  WHEN strpos(v_needle, 'cleaning') > 0 OR strpos(v_needle, 'sanitation') > 0 OR strpos(v_needle, 'janitorial') > 0 OR strpos(v_needle, 'waste') > 0 THEN 'CLEANING'
  WHEN strpos(v_needle, 'beauty') > 0 OR strpos(v_needle, 'wellness') > 0 OR strpos(v_needle, 'salon') > 0 OR v_needle ~ '(^|[^a-z0-9])spa([^a-z0-9]|$)' OR strpos(v_needle, 'fitness') > 0 THEN 'BEAUTY'
  WHEN strpos(v_needle, 'animal care') > 0 OR strpos(v_needle, 'veterinary') > 0 OR strpos(v_needle, 'kennel') > 0 OR v_needle ~ '(^|[^a-z0-9])pet([^a-z0-9]|$)' THEN 'ANIMAL_CARE'
  WHEN strpos(v_needle, 'information technology') > 0 OR strpos(v_needle, 'software') > 0 OR strpos(v_needle, 'engineering') > 0 OR strpos(v_needle, 'administration') > 0 OR strpos(v_needle, 'office') > 0 OR strpos(v_needle, 'clerical') > 0 OR strpos(v_needle, 'finance') > 0 OR strpos(v_needle, 'accounting') > 0 OR strpos(v_needle, 'legal') > 0 OR strpos(v_needle, 'media') > 0 OR strpos(v_needle, 'design') > 0 OR strpos(v_needle, 'creative') > 0 OR strpos(v_needle, 'technology') > 0 OR strpos(v_needle, 'business') > 0 THEN 'CORPORATE_DIGITAL'
  WHEN strpos(v_needle, 'general labor') > 0 OR strpos(v_needle, 'seasonal') > 0 OR strpos(v_needle, 'loading') > 0 OR strpos(v_needle, 'moving') > 0 OR strpos(v_needle, 'event') > 0 THEN 'GENERAL_LABOR'
 ELSE 'GENERAL' END;
 v_remote := v_bucket IN ('AGRICULTURE','DRIVING','DELIVERY','RETAIL','HOSPITALITY','CONSTRUCTION','SKILLED_TRADES','SECURITY','EDUCATION','MANUFACTURING','ENERGY','CLEANING','BEAUTY','ANIMAL_CARE','GENERAL_LABOR','GENERAL');
 v_expiry := v_bucket IN ('DRIVING','HOSPITALITY','HEALTHCARE','CONSTRUCTION','SECURITY','MANUFACTURING','ENERGY');
 IF NEW.work_mode = 'REMOTE' AND (v_remote OR (v_bucket='CORPORATE_DIGITAL' AND EXISTS (
 SELECT 1 FROM public.recruiter_profiles WHERE user_id=NEW.recruiter_id AND recruiter_type IN ('BUSINESS','ORGANIZATION')
 ))) THEN RETURN NEW; END IF;
 SELECT upper(COALESCE(NULLIF(trim(NEW.country_code),''), NULLIF(trim(country_code),''), 'DEFAULT'))
 INTO v_country FROM public.recruiter_profiles WHERE user_id=NEW.recruiter_id;
 SELECT COALESCE((SELECT vr.verification_status='VERIFIED' AND vr.document_path IS NOT NULL
  AND (NOT v_expiry OR vr.expires_at IS NOT NULL) AND (vr.expires_at IS NULL OR vr.expires_at > now())
  FROM public.verification_records vr WHERE vr.user_id=NEW.recruiter_id
  AND vr.verification_type='JOB_CATEGORY_EVIDENCE'
  AND vr.submission_payload->>'categoryBucket'=v_bucket
  AND upper(vr.submission_payload->>'countryCode')=v_country
  ORDER BY vr.created_at DESC NULLS LAST, vr.id DESC LIMIT 1),false) INTO v_ok;
 IF NOT v_ok THEN
  IF TG_OP='UPDATE' THEN
   IF OLD.status='FILLED' AND NEW.filled_vacancies < OLD.filled_vacancies THEN
    NEW.status := 'PAUSED'; RETURN NEW;
   END IF;
  END IF;
  RAISE EXCEPTION 'Category and country verification required before publishing' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_category_verification_on_jobs() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS trg_require_category_verification ON public.jobs;
CREATE TRIGGER trg_require_category_verification BEFORE INSERT OR UPDATE ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.enforce_category_verification_on_jobs();
COMMIT;
