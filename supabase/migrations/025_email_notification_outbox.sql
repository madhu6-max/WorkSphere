-- Proposed migration: opt-in instant email only. Apply to staging after 019–024.
BEGIN;
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS email_opt_in boolean NOT NULL DEFAULT false;
-- Existing email_enabled defaulted true, so do NOT infer consent from it.
ALTER TABLE public.notification_preferences ALTER COLUMN email_enabled SET DEFAULT false;
CREATE TABLE IF NOT EXISTS public.notification_email_outbox (
  notification_id uuid PRIMARY KEY REFERENCES public.notifications(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PROCESSING','ACCEPTED','SKIPPED','FAILED')),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_until timestamptz,
  result_code text,
  provider_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notification_email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_email_outbox FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_email_outbox TO service_role;
CREATE INDEX IF NOT EXISTS notification_email_outbox_work_idx
  ON public.notification_email_outbox(status,next_attempt_at,lease_until);

CREATE OR REPLACE FUNCTION public.queue_notification_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.notification_preferences p
    WHERE p.user_id=NEW.user_id AND p.email_opt_in IS TRUE
      AND p.email_enabled IS TRUE AND p.frequency='INSTANT') THEN
    INSERT INTO public.notification_email_outbox(notification_id)
      VALUES (NEW.id) ON CONFLICT (notification_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.queue_notification_email() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_queue_notification_email ON public.notifications;
CREATE TRIGGER trg_queue_notification_email AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION public.queue_notification_email();

-- Worker claims are atomic; stale leases can be reclaimed. No user-facing RPC.
CREATE OR REPLACE FUNCTION public.claim_notification_emails(p_limit integer DEFAULT 5)
RETURNS SETOF public.notification_email_outbox
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.notification_email_outbox SET status='FAILED',result_code='RETRY_WINDOW_EXPIRED',
    lease_token=NULL,lease_until=NULL,updated_at=now()
  WHERE (status='PENDING' OR (status='PROCESSING' AND lease_until<=now()))
    AND (attempts>=5 OR created_at<=now()-interval '20 hours');
  RETURN QUERY
  WITH candidate AS (
    SELECT o.notification_id FROM public.notification_email_outbox o
      WHERE (o.status='PENDING' OR (o.status='PROCESSING' AND o.lease_until<=now()))
        AND o.next_attempt_at<=now() AND o.attempts<5
        AND o.created_at>now()-interval '20 hours'
      ORDER BY o.next_attempt_at,o.created_at,o.notification_id
      FOR UPDATE SKIP LOCKED LIMIT greatest(1,least(coalesce(p_limit,5),10))
  )
  UPDATE public.notification_email_outbox o
    SET status='PROCESSING',attempts=o.attempts+1,lease_token=gen_random_uuid(),
      lease_until=now()+interval '10 minutes',updated_at=now()
    FROM candidate c WHERE o.notification_id=c.notification_id RETURNING o.*;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_emails(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_emails(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.finish_notification_email(
 p_notification_id uuid,p_lease_token uuid,p_status text,p_result_code text,
 p_provider_message_id text DEFAULT NULL,p_delay_seconds integer DEFAULT 60)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count integer;
BEGIN
  IF p_status NOT IN ('ACCEPTED','SKIPPED','FAILED','PENDING') THEN
    RAISE EXCEPTION 'Invalid email outcome';
  END IF;
  UPDATE public.notification_email_outbox SET
    status=CASE WHEN p_status='PENDING' AND attempts>=5 THEN 'FAILED' ELSE p_status END,
    result_code=left(p_result_code,64),provider_message_id=left(p_provider_message_id,128),
    next_attempt_at=now()+make_interval(secs=>greatest(30,least(coalesce(p_delay_seconds,60),3600))),
    lease_token=NULL,lease_until=NULL,updated_at=now()
  WHERE notification_id=p_notification_id AND status='PROCESSING'
    AND lease_token=p_lease_token AND lease_until>now();
  GET DIAGNOSTICS v_count=ROW_COUNT;
  RETURN v_count=1;
END;
$$;
REVOKE ALL ON FUNCTION public.finish_notification_email(uuid,uuid,text,text,text,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_notification_email(uuid,uuid,text,text,text,integer) TO service_role;
COMMIT;
