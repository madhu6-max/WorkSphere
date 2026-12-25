
-- =========================================
-- WORKSPHERE: INITIAL DATABASE FOUNDATION
-- =========================================

-- 1. USER PROFILES
CREATE TABLE public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL DEFAULT '',
    phone TEXT,
    country_code CHAR(2),
    preferred_language TEXT DEFAULT 'en',
    avatar_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. USER ROLES
CREATE TABLE public.user_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (
        role IN ('JOB_SEEKER', 'RECRUITER', 'ADMIN')
    ),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, role)
);

-- 3. SKILLS CATALOGUE
CREATE TABLE public.skills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    category TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. INTERESTS CATALOGUE
CREATE TABLE public.interests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    category TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. USER SKILLS
CREATE TABLE public.user_skills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    skill_id UUID NOT NULL REFERENCES public.skills(id) ON DELETE CASCADE,
    skill_level TEXT CHECK (
        skill_level IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'EXPERT')
    ),
    years_experience NUMERIC(4,1) DEFAULT 0,
    UNIQUE(user_id, skill_id)
);

-- 6. USER INTERESTS
CREATE TABLE public.user_interests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    interest_id UUID NOT NULL REFERENCES public.interests(id) ON DELETE CASCADE,
    UNIQUE(user_id, interest_id)
);

-- 7. WORKER PROFILES
CREATE TABLE public.worker_profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    bio TEXT,
    experience_years NUMERIC(4,1) DEFAULT 0,
    preferred_job_types TEXT[],
    preferred_country CHAR(2),
    preferred_city TEXT,
    willing_to_relocate BOOLEAN DEFAULT FALSE,
    availability_status TEXT DEFAULT 'AVAILABLE',
    profile_visibility BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. RECRUITER PROFILES
CREATE TABLE public.recruiter_profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    recruiter_type TEXT NOT NULL CHECK (
        recruiter_type IN ('INDIVIDUAL', 'BUSINESS', 'ORGANIZATION')
    ),
    business_name TEXT,
    description TEXT,
    country_code CHAR(2),
    city TEXT,
    website TEXT,
    verification_status TEXT DEFAULT 'UNVERIFIED',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- =========================================
-- ENABLE ROW LEVEL SECURITY
-- =========================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_interests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.worker_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recruiter_profiles ENABLE ROW LEVEL SECURITY;

-- =========================================
-- PROFILE SECURITY
-- =========================================

CREATE POLICY "Users can view own profile"
ON public.profiles FOR SELECT
TO authenticated
USING (id = (SELECT auth.uid()));

CREATE POLICY "Users can insert own profile"
ON public.profiles FOR INSERT
TO authenticated
WITH CHECK (id = (SELECT auth.uid()));

CREATE POLICY "Users can update own profile"
ON public.profiles FOR UPDATE
TO authenticated
USING (id = (SELECT auth.uid()))
WITH CHECK (id = (SELECT auth.uid()));

-- =========================================
-- USER ROLE SECURITY
-- =========================================

CREATE POLICY "Users can view own roles"
ON public.user_roles FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can add permitted roles to own account"
ON public.user_roles FOR INSERT
TO authenticated
WITH CHECK (
    user_id = (SELECT auth.uid())
    AND role IN ('JOB_SEEKER', 'RECRUITER')
);

-- No client-side ADMIN role assignment.

-- =========================================
-- PUBLIC CATALOGUE READ ACCESS
-- =========================================

CREATE POLICY "Authenticated users can view skills"
ON public.skills FOR SELECT
TO authenticated
USING (true);

CREATE POLICY "Authenticated users can view interests"
ON public.interests FOR SELECT
TO authenticated
USING (true);

-- =========================================
-- USER SKILLS SECURITY
-- =========================================

CREATE POLICY "Users can manage own skills"
ON public.user_skills FOR ALL
TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

-- =========================================
-- USER INTERESTS SECURITY
-- =========================================

CREATE POLICY "Users can manage own interests"
ON public.user_interests FOR ALL
TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

-- =========================================
-- WORKER PROFILE SECURITY
-- =========================================

CREATE POLICY "Users can view own worker profile"
ON public.worker_profiles FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can create own worker profile"
ON public.worker_profiles FOR INSERT
TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update own worker profile"
ON public.worker_profiles FOR UPDATE
TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

-- =========================================
-- RECRUITER PROFILE SECURITY
-- =========================================

CREATE POLICY "Users can view own recruiter profile"
ON public.recruiter_profiles FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can create own recruiter profile"
ON public.recruiter_profiles FOR INSERT
TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update own recruiter profile"
ON public.recruiter_profiles FOR UPDATE
TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));
