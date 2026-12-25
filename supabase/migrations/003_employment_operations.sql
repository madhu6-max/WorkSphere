
-- ==================================================
-- WORKSPHERE 03: EMPLOYMENT OPERATIONS
-- Run this script ONCE.
-- ==================================================

-- 16. SAVED JOBS
CREATE TABLE public.saved_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    saved_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(worker_id, job_id)
);

ALTER TABLE public.saved_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Workers manage their saved jobs"
ON public.saved_jobs FOR ALL
TO authenticated
USING (worker_id = (SELECT auth.uid()))
WITH CHECK (worker_id = (SELECT auth.uid()));

-- 17. JOB COMPARISONS
CREATE TABLE public.job_comparisons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    added_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(worker_id, job_id)
);

ALTER TABLE public.job_comparisons ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Workers manage their job comparisons"
ON public.job_comparisons FOR ALL
TO authenticated
USING (worker_id = (SELECT auth.uid()))
WITH CHECK (worker_id = (SELECT auth.uid()));

-- 18. WORKER AVAILABILITY
CREATE TABLE public.worker_availability (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    availability_status TEXT NOT NULL DEFAULT 'AVAILABLE'
        CHECK (
            availability_status IN (
                'AVAILABLE',
                'AVAILABLE_FROM_DATE',
                'WEEKENDS_ONLY',
                'PART_TIME_ONLY',
                'TEMPORARILY_UNAVAILABLE',
                'EMPLOYED'
            )
        ),
    available_from DATE,
    available_until DATE,
    preferred_days TEXT[],
    preferred_hours TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.worker_availability ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Workers view own availability"
ON public.worker_availability FOR SELECT
TO authenticated
USING (worker_id = (SELECT auth.uid()));

CREATE POLICY "Workers create own availability"
ON public.worker_availability FOR INSERT
TO authenticated
WITH CHECK (worker_id = (SELECT auth.uid()));

CREATE POLICY "Workers update own availability"
ON public.worker_availability FOR UPDATE
TO authenticated
USING (worker_id = (SELECT auth.uid()))
WITH CHECK (worker_id = (SELECT auth.uid()));

CREATE POLICY "Workers delete own availability"
ON public.worker_availability FOR DELETE
TO authenticated
USING (worker_id = (SELECT auth.uid()));

-- 19. JOB SCHEDULES
CREATE TABLE public.job_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
    day_of_week SMALLINT CHECK (day_of_week BETWEEN 0 AND 6),
    start_time TIME,
    end_time TIME,
    is_holiday BOOLEAN DEFAULT FALSE,
    notes TEXT
);

ALTER TABLE public.job_schedules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view schedules of accessible jobs"
ON public.job_schedules FOR SELECT
TO anon, authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_schedules.job_id
        AND (
            j.status = 'PUBLISHED'
            OR j.recruiter_id = (SELECT auth.uid())
        )
    )
);

CREATE POLICY "Recruiters manage schedules of own jobs"
ON public.job_schedules FOR ALL
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_schedules.job_id
        AND j.recruiter_id = (SELECT auth.uid())
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_schedules.job_id
        AND j.recruiter_id = (SELECT auth.uid())
    )
);

-- 20. EMPLOYMENT RECORDS
CREATE TABLE public.employment_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    application_id UUID NOT NULL UNIQUE
        REFERENCES public.applications(id),
    job_id UUID NOT NULL REFERENCES public.jobs(id),
    worker_id UUID NOT NULL REFERENCES auth.users(id),
    recruiter_id UUID NOT NULL REFERENCES auth.users(id),

    employment_status TEXT NOT NULL DEFAULT 'OFFERED'
        CHECK (
            employment_status IN (
                'OFFERED',
                'CONFIRMED',
                'JOINED',
                'COMPLETED',
                'CANCELLED'
            )
        ),

    agreed_salary NUMERIC(12,2),
    currency_code CHAR(3),
    payment_frequency TEXT,
    expected_start_date DATE,
    actual_start_date DATE,
    completed_at TIMESTAMPTZ,

    worker_confirmed BOOLEAN DEFAULT FALSE,
    recruiter_confirmed BOOLEAN DEFAULT FALSE,

    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.employment_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Employment participants can view records"
ON public.employment_records FOR SELECT
TO authenticated
USING (
    worker_id = (SELECT auth.uid())
    OR recruiter_id = (SELECT auth.uid())
);

-- Inserts and updates will be performed through
-- authorized backend operations.

-- 21. CONVERSATIONS
CREATE TABLE public.conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES public.jobs(id),
    worker_id UUID NOT NULL REFERENCES auth.users(id),
    recruiter_id UUID NOT NULL REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(job_id, worker_id, recruiter_id),
    CHECK (worker_id <> recruiter_id)
);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Conversation participants can view conversations"
ON public.conversations FOR SELECT
TO authenticated
USING (
    worker_id = (SELECT auth.uid())
    OR recruiter_id = (SELECT auth.uid())
);

CREATE POLICY "Eligible participants can start conversations"
ON public.conversations FOR INSERT
TO authenticated
WITH CHECK (
    (
        worker_id = (SELECT auth.uid())
        OR recruiter_id = (SELECT auth.uid())
    )
    AND EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = conversations.job_id
        AND j.recruiter_id = conversations.recruiter_id
        AND (
            j.status = 'PUBLISHED'
            OR EXISTS (
                SELECT 1 FROM public.applications a
                WHERE a.job_id = j.id
                AND a.worker_id = conversations.worker_id
            )
        )
    )
);

-- 22. MESSAGES
CREATE TABLE public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL
        REFERENCES public.conversations(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES auth.users(id),
    message_content TEXT NOT NULL
        CHECK (char_length(message_content) BETWEEN 1 AND 10000),
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Participants can read conversation messages"
ON public.messages FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.conversations c
        WHERE c.id = messages.conversation_id
        AND (
            c.worker_id = (SELECT auth.uid())
            OR c.recruiter_id = (SELECT auth.uid())
        )
    )
);

CREATE POLICY "Participants can send messages"
ON public.messages FOR INSERT
TO authenticated
WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1 FROM public.conversations c
        WHERE c.id = messages.conversation_id
        AND (
            c.worker_id = (SELECT auth.uid())
            OR c.recruiter_id = (SELECT auth.uid())
        )
    )
);

-- 23. NOTIFICATIONS
CREATE TABLE public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    notification_type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    related_job_id UUID REFERENCES public.jobs(id) ON DELETE SET NULL,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view their notifications"
ON public.notifications FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users update their notifications"
ON public.notifications FOR UPDATE
TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

-- Notification creation will use trusted backend operations.

-- 24. NOTIFICATION PREFERENCES
CREATE TABLE public.notification_preferences (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email_enabled BOOLEAN DEFAULT TRUE,
    push_enabled BOOLEAN DEFAULT TRUE,
    urgent_jobs_enabled BOOLEAN DEFAULT TRUE,
    application_updates_enabled BOOLEAN DEFAULT TRUE,
    message_alerts_enabled BOOLEAN DEFAULT TRUE,
    matching_jobs_enabled BOOLEAN DEFAULT TRUE,
    frequency TEXT DEFAULT 'INSTANT'
        CHECK (frequency IN ('INSTANT', 'DAILY', 'WEEKLY', 'OFF')),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage their notification preferences"
ON public.notification_preferences FOR ALL
TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

-- 25. REVIEWS
CREATE TABLE public.reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employment_record_id UUID NOT NULL
        REFERENCES public.employment_records(id),
    reviewer_id UUID NOT NULL REFERENCES auth.users(id),
    reviewee_id UUID NOT NULL REFERENCES auth.users(id),
    rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(employment_record_id, reviewer_id),
    CHECK (reviewer_id <> reviewee_id)
);

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view employment reviews"
ON public.reviews FOR SELECT
TO authenticated
USING (
    reviewer_id = (SELECT auth.uid())
    OR reviewee_id = (SELECT auth.uid())
);

-- Review creation will be validated by the backend.

-- 26. JOB REPORTS
CREATE TABLE public.job_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID REFERENCES public.jobs(id) ON DELETE SET NULL,
    reported_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    reporter_id UUID NOT NULL REFERENCES auth.users(id),
    reason TEXT NOT NULL,
    description TEXT,
    report_status TEXT DEFAULT 'PENDING'
        CHECK (
            report_status IN (
                'PENDING', 'UNDER_REVIEW',
                'RESOLVED', 'DISMISSED'
            )
        ),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.job_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can submit reports"
ON public.job_reports FOR INSERT
TO authenticated
WITH CHECK (reporter_id = (SELECT auth.uid()));

CREATE POLICY "Users can view their submitted reports"
ON public.job_reports FOR SELECT
TO authenticated
USING (reporter_id = (SELECT auth.uid()));

-- 27. VERIFICATION RECORDS
CREATE TABLE public.verification_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    verification_type TEXT NOT NULL,
    verification_status TEXT DEFAULT 'PENDING'
        CHECK (
            verification_status IN (
                'PENDING', 'VERIFIED',
                'REJECTED', 'EXPIRED'
            )
        ),
    verified_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    reviewer_id UUID REFERENCES auth.users(id),
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.verification_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view their verification records"
ON public.verification_records FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

-- No client-side insert/update/delete policies for
-- verification records. Trusted backend/admin only.

-- ==================================================
-- INDEXES
-- ==================================================

CREATE INDEX idx_saved_jobs_worker
ON public.saved_jobs(worker_id);

CREATE INDEX idx_comparisons_worker
ON public.job_comparisons(worker_id);

CREATE INDEX idx_availability_worker
ON public.worker_availability(worker_id);

CREATE INDEX idx_employment_worker
ON public.employment_records(worker_id);

CREATE INDEX idx_employment_recruiter
ON public.employment_records(recruiter_id);

CREATE INDEX idx_conversations_worker
ON public.conversations(worker_id);

CREATE INDEX idx_conversations_recruiter
ON public.conversations(recruiter_id);

CREATE INDEX idx_messages_conversation
ON public.messages(conversation_id, created_at);

CREATE INDEX idx_notifications_user
ON public.notifications(user_id, is_read, created_at DESC);

CREATE INDEX idx_reports_status
ON public.job_reports(report_status);

CREATE INDEX idx_verification_user
ON public.verification_records(user_id);

-- ==================================================
-- END WORKSPHERE DATABASE PART 3
-- ==================================================
