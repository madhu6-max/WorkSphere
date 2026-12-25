-- Forward migration: combined review state, audit and in-app notification in one DB transaction.
BEGIN;

-- Browser/admin JWTs must not assign a profile verification status out of band.
CREATE OR REPLACE FUNCTION public.require_server_recruiter_status_write()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF TG_OP='INSERT' THEN
      IF coalesce(NEW.verification_status,'UNVERIFIED') <> 'UNVERIFIED' THEN
        RAISE EXCEPTION 'Verification status requires a server decision' USING ERRCODE='42501';
      END IF;
    ELSIF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
      RAISE EXCEPTION 'Verification status requires a server decision' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.require_server_recruiter_status_write() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_require_server_recruiter_status_write ON public.recruiter_profiles;
CREATE TRIGGER trg_require_server_recruiter_status_write BEFORE INSERT OR UPDATE ON public.recruiter_profiles
  FOR EACH ROW EXECUTE FUNCTION public.require_server_recruiter_status_write();

-- A pending/cancelled/approved combined application must update the aggregate profile
-- in the same transaction. Old verification types never override the combined state.
CREATE OR REPLACE FUNCTION public.sync_combined_recruiter_status()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  v_profile public.recruiter_profiles%ROWTYPE;
  v_latest public.verification_records%ROWTYPE;
  v_status text;
BEGIN
  IF NEW.verification_type <> 'COMBINED_RECRUITER_VERIFICATION' THEN RETURN NEW; END IF;
  SELECT * INTO v_profile FROM public.recruiter_profiles WHERE user_id=NEW.user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recruiter profile missing' USING ERRCODE='55000';
  END IF;
  SELECT * INTO v_latest FROM public.verification_records
    WHERE user_id=NEW.user_id AND verification_type='COMBINED_RECRUITER_VERIFICATION'
    ORDER BY created_at DESC NULLS LAST,id DESC LIMIT 1;
  v_status := v_latest.verification_status;
  IF v_status='VERIFIED' AND (
      v_latest.submission_payload->>'evidenceUploadComplete' IS DISTINCT FROM 'true'
      OR (v_latest.expires_at IS NOT NULL AND v_latest.expires_at<=now())
      OR v_latest.submission_payload->>'recruiterType' IS DISTINCT FROM v_profile.recruiter_type
      OR v_latest.submission_payload->>'countryCode' IS DISTINCT FROM btrim(v_profile.country_code)
    ) THEN v_status := 'EXPIRED'; END IF;
  UPDATE public.recruiter_profiles SET verification_status=v_status,updated_at=now()
    WHERE user_id=NEW.user_id AND verification_status IS DISTINCT FROM v_status;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_combined_recruiter_status() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_sync_combined_recruiter_status ON public.verification_records;
CREATE TRIGGER trg_sync_combined_recruiter_status
  AFTER INSERT OR UPDATE OF verification_status,submission_payload,expires_at ON public.verification_records
  FOR EACH ROW EXECUTE FUNCTION public.sync_combined_recruiter_status();

CREATE OR REPLACE FUNCTION public.admin_review_verification(
  p_actor_id uuid,p_record_id uuid,p_status text,p_notes text DEFAULT NULL,p_expires_at timestamptz DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  v_record public.verification_records%ROWTYPE;
  v_profile public.recruiter_profiles%ROWTYPE;
  v_latest_id uuid;
  v_old_status text;
  v_notes text := nullif(btrim(p_notes),'');
  v_now timestamptz := now();
  v_expiry timestamptz;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Server service role required' USING ERRCODE='42501';
  END IF;
  -- A trusted server supplies the actual authenticated actor (never the body).
  -- A role lock prevents concurrent revocation during the decision.
  PERFORM 1 FROM public.user_roles WHERE user_id=p_actor_id AND role='ADMIN' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ADMIN role required' USING ERRCODE='42501'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('VERIFIED','REJECTED','CHANGES_REQUESTED','EXPIRED')
     OR length(coalesce(v_notes,''))>1000
     OR (p_status IN ('REJECTED','CHANGES_REQUESTED') AND v_notes IS NULL)
     OR (p_expires_at IS NOT NULL AND NOT isfinite(p_expires_at)) THEN
    RAISE EXCEPTION 'Invalid verification decision or notes' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_record FROM public.verification_records WHERE id=p_record_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verification record not found' USING ERRCODE='P0002'; END IF;
  IF v_record.user_id=p_actor_id THEN RAISE EXCEPTION 'Self verification forbidden' USING ERRCODE='42501'; END IF;
  -- A lost HTTP acknowledgement can be retried, without duplicate audit or delivery.
  IF v_record.verification_status=p_status AND v_record.reviewer_id=p_actor_id
     AND v_record.admin_notes IS NOT DISTINCT FROM v_notes
     AND (p_expires_at IS NULL OR p_expires_at IS NOT DISTINCT FROM v_record.expires_at) THEN
    RETURN to_jsonb(v_record);
  END IF;
  v_old_status:=v_record.verification_status;
  IF NOT coalesce(((v_old_status='PENDING' AND p_status IN ('VERIFIED','REJECTED','CHANGES_REQUESTED'))
       OR (v_old_status='VERIFIED' AND p_status='EXPIRED')),false) THEN
    RAISE EXCEPTION 'Application has already been reviewed or transition is not allowed' USING ERRCODE='55000';
  END IF;
  IF v_record.verification_type IN ('INDIVIDUAL_RECRUITER','BUSINESS_REGISTRATION','ORGANIZATION_REGISTRATION',
        'RECRUITER_LEVEL_1_IDENTITY','RECRUITER_LEVEL_2_COMPANY','RECRUITER_LEVEL_3_PHYSICAL')
        AND p_status='VERIFIED' THEN
    RAISE EXCEPTION 'Legacy recruiter verification must be replaced by a combined application' USING ERRCODE='55000';
  END IF;
  IF v_record.verification_type='COMBINED_RECRUITER_VERIFICATION' THEN
    IF v_record.submission_payload->>'evidenceUploadComplete' IS DISTINCT FROM 'true'
        OR v_record.document_path IS NULL
        OR jsonb_array_length(coalesce(v_record.evidence_files,'[]'::jsonb))=0 THEN
      RAISE EXCEPTION 'Application evidence is incomplete' USING ERRCODE='55000';
    END IF;
    SELECT * INTO v_profile FROM public.recruiter_profiles WHERE user_id=v_record.user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Recruiter profile missing' USING ERRCODE='55000'; END IF;
    SELECT id INTO v_latest_id FROM public.verification_records
      WHERE user_id=v_record.user_id AND verification_type=v_record.verification_type
      ORDER BY created_at DESC NULLS LAST,id DESC LIMIT 1;
    IF v_latest_id IS DISTINCT FROM p_record_id THEN
      RAISE EXCEPTION 'Application has been superseded' USING ERRCODE='55000';
    END IF;
    IF p_status='VERIFIED' AND (
      v_record.submission_payload->>'recruiterType' IS DISTINCT FROM v_profile.recruiter_type
      OR v_record.submission_payload->>'countryCode' IS DISTINCT FROM btrim(v_profile.country_code)
    ) THEN RAISE EXCEPTION 'Recruiter profile changed after evidence submission' USING ERRCODE='55000'; END IF;
  END IF;
  IF p_status='VERIFIED' AND v_record.verification_type='JOB_CATEGORY_EVIDENCE' AND v_record.document_path IS NULL THEN
    RAISE EXCEPTION 'Attach category evidence before approval' USING ERRCODE='55000';
  END IF;

  v_expiry:=coalesce(p_expires_at,v_record.expires_at);
  IF p_status='VERIFIED' THEN
    IF v_record.verification_type='COMBINED_RECRUITER_VERIFICATION' THEN
      v_expiry:=coalesce(v_expiry,v_now+interval '365 days');
    END IF;
    IF v_expiry IS NOT NULL AND v_expiry<=v_now THEN
      RAISE EXCEPTION 'Approval expiry must be in the future' USING ERRCODE='22023';
    END IF;
  END IF;

  UPDATE public.verification_records SET verification_status=p_status,notes=v_notes,admin_notes=v_notes,
    reviewer_id=p_actor_id,verified_at=CASE WHEN p_status='VERIFIED' THEN v_now ELSE v_record.verified_at END,
    expires_at=v_expiry,reviewed_at=v_now,rejection_reason=CASE WHEN p_status='REJECTED' THEN v_notes END,
    reverification_due_at=v_expiry WHERE id=p_record_id RETURNING * INTO v_record;
  -- The combined profile is updated by the synchronous trigger. Both these inserts
  -- are part of the same transaction; a hard insert error rolls back the decision.
  INSERT INTO public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    VALUES(p_actor_id,'ADMIN_VERIFICATION_DECISION','verification_records',p_record_id,
      jsonb_build_object('target_user_id',v_record.user_id,'previous_status',v_old_status,'verification_status',p_status));
  INSERT INTO public.notifications(user_id,notification_type,title,message)
    VALUES(v_record.user_id,'VERIFICATION_UPDATE','Verification '||p_status,
      'Your verification status has changed. Open WORKSPHERE to view the decision and any instructions.');
  -- Existing preference trigger may suppress a notification intentionally.
  RETURN to_jsonb(v_record);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_review_verification(uuid,uuid,text,text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_verification(uuid,uuid,text,text,timestamptz) TO service_role;
COMMIT;
