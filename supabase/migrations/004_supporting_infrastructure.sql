
begin;

-- 1. Global country reference data
create table if not exists public.countries (
    country_code char(2) primary key,
    country_name text not null,
    default_currency char(3),
    default_timezone text,
    is_active boolean not null default true
);

-- 2. Global currency reference data
create table if not exists public.currencies (
    currency_code char(3) primary key,
    currency_name text not null,
    symbol text,
    is_active boolean not null default true
);

-- 3. Supported language reference data
create table if not exists public.languages (
    language_tag text primary key,
    language_name text not null,
    native_name text,
    is_active boolean not null default true
);

-- 4. Saved searches and optional alerts
create table if not exists public.saved_searches (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    search_name text not null,
    query_filters jsonb not null default '{}'::jsonb,
    alert_enabled boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (jsonb_typeof(query_filters) = 'object')
);

-- 5. User blocking
create table if not exists public.user_blocks (
    id uuid primary key default gen_random_uuid(),
    blocker_id uuid not null references auth.users(id) on delete cascade,
    blocked_user_id uuid not null references auth.users(id) on delete cascade,
    reason text,
    created_at timestamptz not null default now(),
    unique (blocker_id, blocked_user_id),
    check (blocker_id <> blocked_user_id)
);

-- 6. AI conversation history
create table if not exists public.ai_conversations (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    conversation_type text not null default 'GENERAL',
    messages jsonb not null default '[]'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (jsonb_typeof(messages) = 'array')
);

-- 7. Job scam and risk assessments
create table if not exists public.job_risk_assessments (
    id uuid primary key default gen_random_uuid(),
    job_id uuid not null references public.jobs(id) on delete cascade,
    risk_score numeric(5,2) not null default 0,
    risk_level text not null default 'LOW',
    detected_signals jsonb not null default '[]'::jsonb,
    review_status text not null default 'PENDING',
    reviewed_by uuid references auth.users(id) on delete set null,
    reviewed_at timestamptz,
    created_at timestamptz not null default now(),
    check (risk_score >= 0 and risk_score <= 100),
    check (risk_level in ('LOW', 'MEDIUM', 'HIGH')),
    check (review_status in ('PENDING', 'APPROVED', 'REJECTED', 'NEEDS_REVIEW'))
);

-- 8. Possible duplicate jobs
create table if not exists public.job_duplicate_checks (
    id uuid primary key default gen_random_uuid(),
    job_id uuid not null references public.jobs(id) on delete cascade,
    possible_duplicate_job_id uuid not null references public.jobs(id) on delete cascade,
    similarity_score numeric(5,2) not null,
    detection_reason jsonb not null default '{}'::jsonb,
    review_status text not null default 'PENDING',
    created_at timestamptz not null default now(),
    check (job_id <> possible_duplicate_job_id),
    check (similarity_score >= 0 and similarity_score <= 100),
    check (review_status in ('PENDING', 'CONFIRMED', 'NOT_DUPLICATE')),
    unique (job_id, possible_duplicate_job_id)
);

-- 9. Security and activity audit records
create table if not exists public.audit_logs (
    id uuid primary key default gen_random_uuid(),
    actor_user_id uuid references auth.users(id) on delete set null,
    action text not null,
    entity_type text not null,
    entity_id uuid,
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
);

-- 10. Appeals for moderation decisions
create table if not exists public.moderation_appeals (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    job_id uuid references public.jobs(id) on delete set null,
    reason text not null,
    details text,
    status text not null default 'PENDING',
    admin_notes text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (status in ('PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'))
);

-- Indexes
create index if not exists idx_saved_searches_user
on public.saved_searches(user_id);

create index if not exists idx_user_blocks_blocker
on public.user_blocks(blocker_id);

create index if not exists idx_ai_conversations_user
on public.ai_conversations(user_id);

create index if not exists idx_job_risk_job
on public.job_risk_assessments(job_id);

create index if not exists idx_job_duplicate_job
on public.job_duplicate_checks(job_id);

create index if not exists idx_audit_logs_actor
on public.audit_logs(actor_user_id);

create index if not exists idx_audit_logs_created
on public.audit_logs(created_at);

create index if not exists idx_moderation_appeals_user
on public.moderation_appeals(user_id);

-- Enable Row Level Security
alter table public.countries enable row level security;
alter table public.currencies enable row level security;
alter table public.languages enable row level security;
alter table public.saved_searches enable row level security;
alter table public.user_blocks enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.job_risk_assessments enable row level security;
alter table public.job_duplicate_checks enable row level security;
alter table public.audit_logs enable row level security;
alter table public.moderation_appeals enable row level security;

-- Reference data can be read by authenticated users
create policy "Authenticated users can read countries"
on public.countries for select to authenticated
using (true);

create policy "Authenticated users can read currencies"
on public.currencies for select to authenticated
using (true);

create policy "Authenticated users can read languages"
on public.languages for select to authenticated
using (true);

-- Users manage only their own saved searches
create policy "Users can view own saved searches"
on public.saved_searches for select to authenticated
using (auth.uid() = user_id);

create policy "Users can create own saved searches"
on public.saved_searches for insert to authenticated
with check (auth.uid() = user_id);

create policy "Users can update own saved searches"
on public.saved_searches for update to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "Users can delete own saved searches"
on public.saved_searches for delete to authenticated
using (auth.uid() = user_id);

-- Users manage only blocks they created
create policy "Users can view own blocks"
on public.user_blocks for select to authenticated
using (auth.uid() = blocker_id);

create policy "Users can create own blocks"
on public.user_blocks for insert to authenticated
with check (auth.uid() = blocker_id);

create policy "Users can delete own blocks"
on public.user_blocks for delete to authenticated
using (auth.uid() = blocker_id);

-- Users can access only their own AI conversations
create policy "Users can view own AI conversations"
on public.ai_conversations for select to authenticated
using (auth.uid() = user_id);

create policy "Users can create own AI conversations"
on public.ai_conversations for insert to authenticated
with check (auth.uid() = user_id);

create policy "Users can update own AI conversations"
on public.ai_conversations for update to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "Users can delete own AI conversations"
on public.ai_conversations for delete to authenticated
using (auth.uid() = user_id);

-- Users can submit and view their own moderation appeals
create policy "Users can view own appeals"
on public.moderation_appeals for select to authenticated
using (auth.uid() = user_id);

create policy "Users can submit own appeals"
on public.moderation_appeals for insert to authenticated
with check (auth.uid() = user_id);

commit;
