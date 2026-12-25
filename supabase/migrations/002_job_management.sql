
-- ==================================================
-- WORKSPHERE 02: JOB MANAGEMENT DATABASE
-- Run this script ONCE.
-- ==================================================

-- 1. JOB CATEGORIES
CREATE TABLE public.job_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    parent_id UUID REFERENCES public.job_categories(id),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. JOBS
CREATE TABLE public.jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    recruiter_id UUID NOT NULL
        REFERENCES auth.users(id) ON DELETE CASCADE,

    category_id UUID REFERENCES public.job_categories(id),
    custom_category TEXT,

    title TEXT NOT NULL,
    description TEXT NOT NULL,
    requirements TEXT,

    vacancies INTEGER NOT NULL DEFAULT 1
        CHECK (vacancies > 0),

    filled_vacancies INTEGER NOT NULL DEFAULT 0
        CHECK (filled_vacancies >= 0),

    salary_min NUMERIC(12,2),
    salary_max NUMERIC(12,2),
    currency_code CHAR(3),
    payment_frequency TEXT CHECK (
        payment_frequency IN (
            'HOURLY', 'DAILY', 'WEEKLY',
            'MONTHLY', 'YEARLY', 'PER_TASK'
        )
    ),

    employment_type TEXT CHECK (
        employment_type IN (
            'FULL_TIME', 'PART_TIME', 'TEMPORARY',
            'SEASONAL', 'DAILY_WAGE', 'CONTRACT',
            'FREELANCE', 'INTERNSHIP', 'RECURRING'
        )
    ),

    work_mode TEXT CHECK (
        work_mode IN ('ONSITE', 'REMOTE', 'HYBRID')
    ),

    country_code CHAR(2),
    state_region TEXT,
    city TEXT,
    locality TEXT,
    postal_code TEXT,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,

    working_hours TEXT,
    holidays TEXT,
    experience_required TEXT,

    resume_requirement TEXT DEFAULT 'OPTIONAL'
        CHECK (
            resume_requirement IN (
                'NOT_REQUIRED', 'OPTIONAL', 'MANDATORY'
            )
        ),

    urgent BOOLEAN DEFAULT FALSE,
    accommodation_provided BOOLEAN DEFAULT FALSE,
    relocation_support BOOLEAN DEFAULT FALSE,
    work_permit_support BOOLEAN DEFAULT FALSE,

    start_date DATE,
    end_date DATE,

    status TEXT DEFAULT 'DRAFT'
        CHECK (
            status IN (
                'DRAFT', 'PUBLISHED', 'PAUSED',
                'FILLED', 'CLOSED', 'EXPIRED'
            )
        ),

    published_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),

    CONSTRAINT valid_salary_range CHECK (
        salary_min IS NULL OR salary_max IS NULL
        OR salary_min <= salary_max
    ),

    CONSTRAINT valid_filled_vacancies CHECK (
        filled_vacancies <= vacancies
    )
);

-- 3. SKILLS REQUIRED FOR JOBS
CREATE TABLE public.job_skills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL
        REFERENCES public.jobs(id) ON DELETE CASCADE,
    skill_id UUID NOT NULL
        REFERENCES public.skills(id) ON DELETE CASCADE,
    is_required BOOLEAN DEFAULT TRUE,
    UNIQUE(job_id, skill_id)
);

-- 4. JOB TRANSLATIONS
CREATE TABLE public.job_translations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL
        REFERENCES public.jobs(id) ON DELETE CASCADE,
    language_tag TEXT NOT NULL,
    translated_title TEXT,
    translated_description TEXT,
    translated_requirements TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(job_id, language_tag)
);

-- 5. RESUME METADATA
CREATE TABLE public.resumes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id UUID NOT NULL
        REFERENCES auth.users(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    storage_path TEXT NOT NULL UNIQUE,
    file_type TEXT,
    file_size BIGINT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. JOB APPLICATIONS
CREATE TABLE public.applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    job_id UUID NOT NULL
        REFERENCES public.jobs(id) ON DELETE CASCADE,

    worker_id UUID NOT NULL
        REFERENCES auth.users(id) ON DELETE CASCADE,

    resume_id UUID REFERENCES public.resumes(id)
        ON DELETE SET NULL,

    cover_message TEXT,

    status TEXT DEFAULT 'APPLIED'
        CHECK (
            status IN (
                'APPLIED', 'SHORTLISTED', 'INTERVIEW',
                'ACCEPTED', 'REJECTED', 'WITHDRAWN',
                'JOINED', 'COMPLETED'
            )
        ),

    recruiter_notes TEXT,
    applied_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),

    UNIQUE(job_id, worker_id)
);

-- 7. INTERVIEWS
CREATE TABLE public.interviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    application_id UUID NOT NULL
        REFERENCES public.applications(id) ON DELETE CASCADE,

    scheduled_at TIMESTAMPTZ NOT NULL,
    time_zone TEXT,
    interview_mode TEXT CHECK (
        interview_mode IN ('ONLINE', 'PHONE', 'IN_PERSON')
    ),

    meeting_link TEXT,
    location TEXT,

    status TEXT DEFAULT 'SCHEDULED'
        CHECK (
            status IN (
                'SCHEDULED', 'RESCHEDULED',
                'COMPLETED', 'CANCELLED'
            )
        ),

    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==================================================
-- INDEXES FOR COMMON SEARCHES
-- ==================================================

CREATE INDEX idx_jobs_recruiter
ON public.jobs(recruiter_id);

CREATE INDEX idx_jobs_status
ON public.jobs(status);

CREATE INDEX idx_jobs_location
ON public.jobs(country_code, state_region, city);

CREATE INDEX idx_jobs_category
ON public.jobs(category_id);

CREATE INDEX idx_jobs_created
ON public.jobs(created_at DESC);

CREATE INDEX idx_applications_worker
ON public.applications(worker_id);

CREATE INDEX idx_applications_job
ON public.applications(job_id);

CREATE INDEX idx_applications_status
ON public.applications(status);

CREATE INDEX idx_interviews_application
ON public.interviews(application_id);

-- ==================================================
-- ENABLE ROW LEVEL SECURITY
-- ==================================================

ALTER TABLE public.job_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_translations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resumes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interviews ENABLE ROW LEVEL SECURITY;

-- ==================================================
-- JOB CATEGORY POLICIES
-- ==================================================

CREATE POLICY "Anyone can view active job categories"
ON public.job_categories FOR SELECT
TO anon, authenticated
USING (is_active = TRUE);

-- ==================================================
-- JOB POLICIES
-- ==================================================

CREATE POLICY "Users can view published jobs and own jobs"
ON public.jobs FOR SELECT
TO anon, authenticated
USING (
    status = 'PUBLISHED'
    OR recruiter_id = (SELECT auth.uid())
);

CREATE POLICY "Recruiters can create their own jobs"
ON public.jobs FOR INSERT
TO authenticated
WITH CHECK (
    recruiter_id = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1 FROM public.recruiter_profiles rp
        WHERE rp.user_id = (SELECT auth.uid())
    )
);

CREATE POLICY "Recruiters can update their own jobs"
ON public.jobs FOR UPDATE
TO authenticated
USING (recruiter_id = (SELECT auth.uid()))
WITH CHECK (recruiter_id = (SELECT auth.uid()));

CREATE POLICY "Recruiters can delete their own jobs"
ON public.jobs FOR DELETE
TO authenticated
USING (recruiter_id = (SELECT auth.uid()));

-- ==================================================
-- JOB SKILLS POLICIES
-- ==================================================

CREATE POLICY "Users can view skills of accessible jobs"
ON public.job_skills FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_skills.job_id
    )
);

CREATE POLICY "Recruiters can add skills to own jobs"
ON public.job_skills FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_skills.job_id
        AND j.recruiter_id = (SELECT auth.uid())
    )
);

CREATE POLICY "Recruiters can remove skills from own jobs"
ON public.job_skills FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_skills.job_id
        AND j.recruiter_id = (SELECT auth.uid())
    )
);

-- ==================================================
-- JOB TRANSLATION POLICIES
-- ==================================================

CREATE POLICY "Users can view translations of accessible jobs"
ON public.job_translations FOR SELECT
TO anon, authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_translations.job_id
        AND (
            j.status = 'PUBLISHED'
            OR j.recruiter_id = (SELECT auth.uid())
        )
    )
);

CREATE POLICY "Recruiters can add translations to own jobs"
ON public.job_translations FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = job_translations.job_id
        AND j.recruiter_id = (SELECT auth.uid())
    )
);

-- ==================================================
-- RESUME POLICIES
-- ==================================================

CREATE POLICY "Workers can view own resumes"
ON public.resumes FOR SELECT
TO authenticated
USING (worker_id = (SELECT auth.uid()));

CREATE POLICY "Recruiters can view resumes shared through applications"
ON public.resumes FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.applications a
        JOIN public.jobs j ON j.id = a.job_id
        WHERE a.resume_id = resumes.id
        AND j.recruiter_id = (SELECT auth.uid())
        AND a.status <> 'WITHDRAWN'
    )
);

CREATE POLICY "Workers can upload own resume records"
ON public.resumes FOR INSERT
TO authenticated
WITH CHECK (worker_id = (SELECT auth.uid()));

CREATE POLICY "Workers can delete own resume records"
ON public.resumes FOR DELETE
TO authenticated
USING (worker_id = (SELECT auth.uid()));

-- ==================================================
-- APPLICATION POLICIES
-- ==================================================

CREATE POLICY "Workers and relevant recruiters can view applications"
ON public.applications FOR SELECT
TO authenticated
USING (
    worker_id = (SELECT auth.uid())
    OR EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = applications.job_id
        AND j.recruiter_id = (SELECT auth.uid())
    )
);

CREATE POLICY "Workers can apply to published jobs"
ON public.applications FOR INSERT
TO authenticated
WITH CHECK (
    worker_id = (SELECT auth.uid())
    AND EXISTS (
        SELECT 1 FROM public.jobs j
        WHERE j.id = applications.job_id
        AND j.status = 'PUBLISHED'
        AND j.filled_vacancies < j.vacancies
        AND j.recruiter_id <> (SELECT auth.uid())
    )
    AND (
        resume_id IS NULL
        OR EXISTS (
            SELECT 1 FROM public.resumes r
            WHERE r.id = applications.resume_id
            AND r.worker_id = (SELECT auth.uid())
        )
    )
);

-- ==================================================
-- INTERVIEW POLICIES
-- ==================================================

CREATE POLICY "Application participants can view interviews"
ON public.interviews FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.applications a
        JOIN public.jobs j ON j.id = a.job_id
        WHERE a.id = interviews.application_id
        AND (
            a.worker_id = (SELECT auth.uid())
            OR j.recruiter_id = (SELECT auth.uid())
        )
    )
);

CREATE POLICY "Application participants can create interviews"
ON public.interviews FOR INSERT
TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.applications a
        JOIN public.jobs j ON j.id = a.job_id
        WHERE a.id = interviews.application_id
        AND (
            a.worker_id = (SELECT auth.uid())
            OR j.recruiter_id = (SELECT auth.uid())
        )
    )
);

-- ==================================================
-- END OF WORKSPHERE DATABASE PART 2
-- ==================================================
