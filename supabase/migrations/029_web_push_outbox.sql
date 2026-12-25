-- Optional explicit per-device Web Push consent; default preference alone is not consent.
BEGIN;
CREATE TABLE public.notification_push_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 endpoint text NOT NULL UNIQUE CHECK(octet_length(endpoint) BETWEEN 20 AND 2048),
 p256dh text NOT NULL CHECK(length(p256dh)=87),
 auth_key text NOT NULL CHECK(length(auth_key)=22),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notification_push_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_push_devices FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.notification_push_devices TO service_role;
CREATE INDEX notification_push_devices_user_idx ON public.notification_push_devices(user_id);

CREATE TABLE public.notification_push_outbox (
 notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
 device_id uuid NOT NULL REFERENCES public.notification_push_devices(id) ON DELETE CASCADE,
 PRIMARY KEY(notification_id,device_id),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PROCESSING','ACCEPTED','SKIPPED','FAILED')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 lease_token uuid,
 lease_until timestamptz,
 result_code text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notification_push_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_push_outbox FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.notification_push_outbox TO service_role;
CREATE INDEX notification_push_outbox_work_idx ON public.notification_push_outbox(status,next_attempt_at,lease_until);
CREATE INDEX notification_push_outbox_device_idx ON public.notification_push_outbox(device_id);

-- Only the authenticated HTTP server registers a validated subscription. The
-- endpoint is globally unique and cannot be claimed by a different user.
CREATE FUNCTION public.register_notification_push_device(p_user_id uuid,p_endpoint text,p_p256dh text,p_auth_key text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_id uuid;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Server required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.profiles WHERE id=p_user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Profile missing' USING ERRCODE='P0002'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.notification_preferences WHERE user_id=p_user_id AND push_enabled IS TRUE AND frequency='INSTANT')
 THEN RAISE EXCEPTION 'Save instant push preferences first' USING ERRCODE='55000'; END IF;
 SELECT id INTO v_id FROM public.notification_push_devices WHERE user_id=p_user_id AND endpoint=p_endpoint;
 IF v_id IS NULL AND (SELECT count(*) FROM public.notification_push_devices WHERE user_id=p_user_id)>=5
 THEN RAISE EXCEPTION 'Device limit reached' USING ERRCODE='55000'; END IF;
 INSERT INTO public.notification_push_devices(user_id,endpoint,p256dh,auth_key)
 VALUES(p_user_id,p_endpoint,p_p256dh,p_auth_key)
 ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth_key=excluded.auth_key,updated_at=now()
 WHERE notification_push_devices.user_id=excluded.user_id RETURNING id INTO v_id;
 IF v_id IS NULL THEN RAISE EXCEPTION 'Device is already registered to another account' USING ERRCODE='55000'; END IF;
 RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.register_notification_push_device(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_notification_push_device(uuid,text,text,text) TO service_role;

CREATE FUNCTION public.queue_notification_push()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 -- Individual registration is explicit consent; no backfill of historic notices.
 IF EXISTS(SELECT 1 FROM public.notification_preferences WHERE user_id=NEW.user_id AND push_enabled IS TRUE AND frequency='INSTANT') THEN
   INSERT INTO public.notification_push_outbox(notification_id,device_id)
     SELECT NEW.id,d.id FROM public.notification_push_devices d WHERE d.user_id=NEW.user_id
     ON CONFLICT(notification_id,device_id) DO NOTHING;
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_notification_push() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_queue_notification_push AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION public.queue_notification_push();

CREATE FUNCTION public.claim_notification_push(p_limit integer DEFAULT 5)
RETURNS SETOF public.notification_push_outbox LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 UPDATE public.notification_push_outbox SET status='FAILED',result_code='RETRY_WINDOW_EXPIRED',
   lease_token=NULL,lease_until=NULL,updated_at=now()
 WHERE (status='PENDING' OR (status='PROCESSING' AND lease_until<=now()))
   AND (attempts>=5 OR created_at<=now()-interval '6 hours');
 RETURN QUERY WITH work AS (
   SELECT notification_id,device_id FROM public.notification_push_outbox
   WHERE (status='PENDING' OR (status='PROCESSING' AND lease_until<=now()))
   AND next_attempt_at<=now() AND attempts<5 AND created_at>now()-interval '6 hours'
   ORDER BY next_attempt_at,created_at,notification_id,device_id
   FOR UPDATE SKIP LOCKED LIMIT greatest(1,least(coalesce(p_limit,5),10))
 )
 UPDATE public.notification_push_outbox o SET status='PROCESSING',attempts=o.attempts+1,
   lease_token=gen_random_uuid(),lease_until=now()+interval '10 minutes',updated_at=now()
 FROM work WHERE o.notification_id=work.notification_id AND o.device_id=work.device_id RETURNING o.*;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_push(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_push(integer) TO service_role;

CREATE FUNCTION public.finish_notification_push(p_notification_id uuid,p_device_id uuid,p_lease_token uuid,
 p_status text,p_result_code text,p_delay_seconds integer DEFAULT 60)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE v_count integer;
BEGIN
 IF p_status IS NULL OR p_status NOT IN('PENDING','ACCEPTED','SKIPPED','FAILED') THEN
   RAISE EXCEPTION 'Invalid delivery status' USING ERRCODE='22023';
 END IF;
 UPDATE public.notification_push_outbox SET status=p_status,result_code=left(p_result_code,80),
   lease_token=NULL,lease_until=NULL,next_attempt_at=now()+make_interval(secs=>greatest(0,least(coalesce(p_delay_seconds,60),3600))),
   updated_at=now()
 WHERE notification_id=p_notification_id AND device_id=p_device_id AND status='PROCESSING'
 AND lease_token=p_lease_token AND lease_until>now();
 GET DIAGNOSTICS v_count=ROW_COUNT;
 RETURN v_count=1;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_notification_push(uuid,uuid,uuid,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_notification_push(uuid,uuid,uuid,text,text,integer) TO service_role;
-- Turning global push off invalidates pending work immediately; re-enabling
-- cannot revive already-suppressed notifications. In-flight provider requests may finish.
CREATE FUNCTION public.cancel_push_on_preference_opt_out()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   UPDATE public.notification_push_outbox o SET status='SKIPPED',result_code='CONSENT_WITHDRAWN',
     lease_token=NULL,lease_until=NULL,updated_at=now()
     FROM public.notification_push_devices d WHERE d.id=o.device_id AND d.user_id=OLD.user_id
       AND o.status IN ('PENDING','PROCESSING');
   RETURN OLD;
 END IF;
 IF NEW.push_enabled IS NOT TRUE OR NEW.frequency IS DISTINCT FROM 'INSTANT' THEN
   UPDATE public.notification_push_outbox o SET status='SKIPPED',result_code='CONSENT_WITHDRAWN',
     lease_token=NULL,lease_until=NULL,updated_at=now()
     FROM public.notification_push_devices d WHERE d.id=o.device_id AND d.user_id=NEW.user_id
       AND o.status IN ('PENDING','PROCESSING');
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_push_on_preference_opt_out() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER trg_cancel_push_on_preference_opt_out AFTER UPDATE OF push_enabled,frequency OR DELETE ON public.notification_preferences
 FOR EACH ROW EXECUTE FUNCTION public.cancel_push_on_preference_opt_out();
COMMIT;
