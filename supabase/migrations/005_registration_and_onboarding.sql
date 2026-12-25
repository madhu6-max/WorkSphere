
begin;

-- 1. Track onboarding completion
alter table public.profiles
add column if not exists onboarding_completed_at timestamptz;

-- 2. Automatically create a profile and initial role after signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    user_full_name text;
begin
    user_full_name :=
        coalesce(
            nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
            nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
            'New user'
        );

    insert into public.profiles (id, full_name)
    values (new.id, user_full_name)
    on conflict (id) do nothing;

    insert into public.user_roles (user_id, role)
    values (new.id, 'JOB_SEEKER')
    on conflict do nothing;

    return new;
end;
$$;

-- 3. Create the signup trigger
drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_user();

-- 4. Prevent onboarding completion without at least one skill
--    and at least one interest
create or replace function public.validate_onboarding_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    skill_count integer;
    interest_count integer;
begin
    if new.onboarding_completed_at is not null
       and (
           old.onboarding_completed_at is null
           or new.onboarding_completed_at is distinct from old.onboarding_completed_at
       )
    then
        select count(*)
        into skill_count
        from public.user_skills
        where user_id = new.id;

        select count(*)
        into interest_count
        from public.user_interests
        where user_id = new.id;

        if skill_count < 1 or interest_count < 1 then
            raise exception
                'Add at least one skill and one interest before completing onboarding.';
        end if;
    end if;

    return new;
end;
$$;

drop trigger if exists validate_profile_onboarding on public.profiles;

create trigger validate_profile_onboarding
before update of onboarding_completed_at on public.profiles
for each row
execute function public.validate_onboarding_completion();

-- 5. Reset onboarding if a user removes their last skill
--    or last interest
create or replace function public.reset_onboarding_after_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    remaining_skills integer;
    remaining_interests integer;
    affected_user_id uuid;
begin
    affected_user_id := old.user_id;

    select count(*)
    into remaining_skills
    from public.user_skills
    where user_id = affected_user_id;

    select count(*)
    into remaining_interests
    from public.user_interests
    where user_id = affected_user_id;

    if remaining_skills < 1 or remaining_interests < 1 then
        update public.profiles
        set onboarding_completed_at = null,
            updated_at = now()
        where id = affected_user_id;
    end if;

    return old;
end;
$$;

drop trigger if exists reset_onboarding_after_skill_delete
on public.user_skills;

create trigger reset_onboarding_after_skill_delete
after delete on public.user_skills
for each row
execute function public.reset_onboarding_after_removal();

drop trigger if exists reset_onboarding_after_interest_delete
on public.user_interests;

create trigger reset_onboarding_after_interest_delete
after delete on public.user_interests
for each row
execute function public.reset_onboarding_after_removal();

commit;
