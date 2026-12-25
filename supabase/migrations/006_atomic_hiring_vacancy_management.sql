
begin;

-- 1. Protect vacancy count from direct client updates.
create or replace function public.guard_vacancy_count()
returns trigger
language plpgsql
as $$
begin
    if current_user <> 'postgres'
       and (
           new.filled_vacancies is distinct from old.filled_vacancies
           or (
               new.status = 'FILLED'
               and old.status <> 'FILLED'
           )
       )
    then
        raise exception
            'Vacancy counts and FILLED status can only be changed through hiring operations.';
    end if;

    return new;
end;
$$;

alter function public.guard_vacancy_count() owner to postgres;

drop trigger if exists protect_job_vacancy_count
on public.jobs;

create trigger protect_job_vacancy_count
before update on public.jobs
for each row
execute function public.guard_vacancy_count();


-- 2. Recruiter creates a hiring offer.
create or replace function public.create_hiring_offer(
    p_application_id uuid,
    p_expected_start_date date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_job_id uuid;
    v_worker_id uuid;
    v_recruiter_id uuid;
    v_job_status text;
    v_vacancies integer;
    v_filled integer;
    v_application_status text;
    v_employment_id uuid;
    v_currency character;
    v_frequency text;
begin
    if auth.uid() is null then
        raise exception 'Authentication required.';
    end if;

    select
        a.job_id,
        a.worker_id,
        a.status
    into
        v_job_id,
        v_worker_id,
        v_application_status
    from public.applications a
    where a.id = p_application_id;

    if not found then
        raise exception 'Application not found.';
    end if;

    select
        j.recruiter_id,
        j.status,
        j.vacancies,
        j.filled_vacancies,
        j.currency_code,
        j.payment_frequency
    into
        v_recruiter_id,
        v_job_status,
        v_vacancies,
        v_filled,
        v_currency,
        v_frequency
    from public.jobs j
    where j.id = v_job_id
    for update;

    if not found or v_recruiter_id <> auth.uid() then
        raise exception 'You are not authorized to hire for this job.';
    end if;

    if v_job_status <> 'PUBLISHED'
       or v_filled >= v_vacancies then
        raise exception 'No active vacancy is available.';
    end if;

    if v_application_status not in ('SHORTLISTED', 'INTERVIEW') then
        raise exception 'Application is not ready for a hiring offer.';
    end if;

    insert into public.employment_records (
        application_id,
        job_id,
        worker_id,
        recruiter_id,
        employment_status,
        currency_code,
        payment_frequency,
        expected_start_date,
        worker_confirmed,
        recruiter_confirmed
    )
    values (
        p_application_id,
        v_job_id,
        v_worker_id,
        v_recruiter_id,
        'OFFERED',
        v_currency,
        v_frequency,
        p_expected_start_date,
        false,
        true
    )
    returning id into v_employment_id;

    return v_employment_id;
end;
$$;


-- 3. Worker confirms the hiring offer.
create or replace function public.confirm_hiring_offer(
    p_employment_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_record public.employment_records%rowtype;
    v_job public.jobs%rowtype;
    v_new_filled integer;
begin
    if auth.uid() is null then
        raise exception 'Authentication required.';
    end if;

    select *
    into v_record
    from public.employment_records
    where id = p_employment_id
    for update;

    if not found or v_record.worker_id <> auth.uid() then
        raise exception 'Hiring offer not found or access denied.';
    end if;

    if v_record.employment_status <> 'OFFERED'
       or v_record.recruiter_confirmed is not true then
        raise exception 'This offer cannot be confirmed.';
    end if;

    select *
    into v_job
    from public.jobs
    where id = v_record.job_id
    for update;

    if not found
       or v_job.status <> 'PUBLISHED'
       or v_job.filled_vacancies >= v_job.vacancies then
        raise exception 'No vacancy is available for confirmation.';
    end if;

    v_new_filled := v_job.filled_vacancies + 1;

    update public.jobs
    set
        filled_vacancies = v_new_filled,
        status = case
            when v_new_filled >= v_job.vacancies
                then 'FILLED'
            else status
        end,
        updated_at = now()
    where id = v_job.id;

    update public.employment_records
    set
        worker_confirmed = true,
        employment_status = 'CONFIRMED',
        updated_at = now()
    where id = p_employment_id;

    update public.applications
    set
        status = 'ACCEPTED',
        updated_at = now()
    where id = v_record.application_id;
end;
$$;


-- 4. Cancel an offer or confirmed hire before joining.
create or replace function public.cancel_unjoined_employment(
    p_employment_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_record public.employment_records%rowtype;
    v_job public.jobs%rowtype;
    v_new_filled integer;
begin
    if auth.uid() is null then
        raise exception 'Authentication required.';
    end if;

    select *
    into v_record
    from public.employment_records
    where id = p_employment_id
    for update;

    if not found
       or auth.uid() not in (
           v_record.worker_id,
           v_record.recruiter_id
       ) then
        raise exception 'Employment record not found or access denied.';
    end if;

    if v_record.employment_status not in ('OFFERED', 'CONFIRMED') then
        raise exception 'Only unjoined offers or hires can be cancelled.';
    end if;

    select *
    into v_job
    from public.jobs
    where id = v_record.job_id
    for update;

    if not found then
        raise exception 'Associated job not found.';
    end if;

    if v_record.employment_status = 'CONFIRMED' then
        v_new_filled := greatest(v_job.filled_vacancies - 1, 0);

        update public.jobs
        set
            filled_vacancies = v_new_filled,
            status = case
                when status = 'FILLED'
                     and (expires_at is null or expires_at > now())
                    then 'PUBLISHED'
                when status = 'FILLED'
                    then 'EXPIRED'
                else status
            end,
            updated_at = now()
        where id = v_job.id;
    end if;

    update public.employment_records
    set
        employment_status = 'CANCELLED',
        updated_at = now()
    where id = p_employment_id;

    update public.applications
    set
        status = 'WITHDRAWN',
        updated_at = now()
    where id = v_record.application_id;
end;
$$;


-- 5. Set secure ownership and execution permissions.
alter function public.create_hiring_offer(uuid, date)
owner to postgres;

alter function public.confirm_hiring_offer(uuid)
owner to postgres;

alter function public.cancel_unjoined_employment(uuid)
owner to postgres;

revoke all on function public.create_hiring_offer(uuid, date)
from public, anon;

revoke all on function public.confirm_hiring_offer(uuid)
from public, anon;

revoke all on function public.cancel_unjoined_employment(uuid)
from public, anon;

grant execute on function public.create_hiring_offer(uuid, date)
to authenticated;

grant execute on function public.confirm_hiring_offer(uuid)
to authenticated;

grant execute on function public.cancel_unjoined_employment(uuid)
to authenticated;

commit;
