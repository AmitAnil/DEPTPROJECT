-- =============================================================================
-- Faculty can schedule events too (same calendar as admins)
-- =============================================================================
-- * Any active DeptDocs user may schedule an event and assign its report to a
--   colleague (or to an email address); the organizer gets the same email, to-do
--   item and daily reminders as before.
-- * Only admins and the person who scheduled an event may cancel it.
-- * Faculty may assign an email address only if that address is allowed to sign up
--   (Users & Access → "Who can sign up"); only admins add addresses to that list.
-- * The NFA uploaded with the form is attached by attach_event_nfa(), so the person
--   who scheduled the event needs no write access to the organizer's report.
-- Safe to run more than once.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Helpers
-- -----------------------------------------------------------------------------

-- An active, signed-in DeptDocs user.
create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (select 1 from public.profiles where id = auth.uid() and is_active);
$$;
revoke all on function public.is_active_user() from public, anon;
grant execute on function public.is_active_user() to authenticated;

-- Same rule as the sign-up check (enforce_signup_allowlist): an empty list allows everyone.
create or replace function public.signup_email_allowed(p_email text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
    addr   text := lower(btrim(coalesce(p_email, '')));
    domain text := split_part(lower(btrim(coalesce(p_email, ''))), '@', 2);
begin
    if not exists (select 1 from public.signup_allowlist) then return true; end if;
    return exists (
        select 1 from public.signup_allowlist a
        where lower(a.entry) = addr or lower(a.entry) = domain or domain like '%.' || lower(a.entry)
    );
end $$;
revoke all on function public.signup_email_allowed(text) from public, anon;
grant execute on function public.signup_email_allowed(text) to authenticated;

-- Admins, or the person who scheduled the event.
create or replace function public.can_manage_event(p_event uuid)
returns boolean language sql stable security definer set search_path = '' as $$
    select public.is_admin() or (public.is_active_user() and exists (
        select 1 from public.events where id = p_event and created_by = auth.uid()));
$$;
revoke all on function public.can_manage_event(uuid) from public, anon;
grant execute on function public.can_manage_event(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Scheduling: admins and faculty
-- -----------------------------------------------------------------------------

create or replace function public.schedule_event(
    p_title text, p_date date, p_start time, p_end time, p_organizer uuid,
    p_template uuid, p_data jsonb, p_today date,
    p_organizer_email text default null, p_organizer_name text default null
)
returns table (event_id uuid, report_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
    v_report uuid;
    v_event uuid;
    v_title text := btrim(coalesce(p_title, ''));
    v_email text := lower(btrim(coalesce(p_organizer_email, '')));
    v_name text := nullif(btrim(coalesce(p_organizer_name, '')), '');
    v_organizer uuid := p_organizer;
    v_when text;
    v_by text;
    v_admin boolean := public.is_admin();
begin
    if not (v_admin or public.is_active_user()) then
        raise exception 'Please sign in to schedule events.' using errcode = '42501';
    end if;
    if v_title = '' then raise exception 'Please enter the event title.'; end if;
    if p_date is null then raise exception 'Please choose the event date.'; end if;
    if p_start is not null and p_end is not null and p_end < p_start then
        raise exception 'The end time must be after the start time.';
    end if;

    -- A typed email that belongs to a DeptDocs user is treated as picking that user.
    if v_organizer is null and v_email <> '' then
        if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
            raise exception 'Please enter a valid organizer email.';
        end if;
        select id into v_organizer from public.profiles where lower(email) = v_email and is_active limit 1;
        if v_organizer is null and exists (select 1 from public.profiles where lower(email) = v_email) then
            raise exception 'That person''s DeptDocs account is deactivated.';
        end if;
    end if;
    if v_organizer is null and v_email = '' then
        raise exception 'Please choose or type the organizer.';
    end if;
    -- Only admins may let a new address sign up.
    if v_organizer is null and not v_admin and not public.signup_email_allowed(v_email) then
        raise exception '% is not allowed to sign up to DeptDocs. Choose a colleague from the list, or ask an admin to allow that address.', v_email
            using errcode = '42501';
    end if;

    v_when := to_char(p_date, 'FMDay, FMDD FMMonth YYYY') || coalesce(' at ' || to_char(p_start, 'HH24:MI'), '');
    v_by := coalesce(public.display_name(auth.uid()), 'a colleague');

    if v_organizer is not null then
        if not exists (select 1 from public.profiles where id = v_organizer and is_active) then
            raise exception 'Please choose an active organizer.';
        end if;
        insert into public.reports (owner_id, title, status, data, template_id)
        values (v_organizer, v_title, 'draft', coalesce(p_data, '{}'::jsonb), p_template)
        returning id into v_report;

        insert into public.events (title, event_date, start_time, end_time, organizer_id, report_id, created_by, last_reminder_on)
        values (v_title, p_date, p_start, p_end, v_organizer, v_report, auth.uid(), p_today)
        returning id into v_event;

        if v_organizer <> auth.uid() then
            perform public.notify_user(v_organizer,
                format('Event scheduled: "%s"', v_title),
                format('%s made you the organizer of "%s" on %s. Please prepare its activity report in DeptDocs. '
                    || 'Daily reminders start 7 days before the event and continue until the report is submitted.', v_by, v_title, v_when),
                '/home/new?id=' || v_report);
        end if;
    else
        -- Not on DeptDocs yet: keep the report data on the event until they sign up.
        insert into public.events (title, event_date, start_time, end_time, organizer_id, organizer_email, organizer_name,
                                   report_data, report_template, created_by, last_reminder_on)
        values (v_title, p_date, p_start, p_end, null, v_email, v_name,
                coalesce(p_data, '{}'::jsonb), p_template, auth.uid(), p_today)
        returning id into v_event;

        -- Let them sign up (admins only; faculty were checked above).
        if v_admin and exists (select 1 from public.signup_allowlist) then
            insert into public.signup_allowlist (entry, note)
            values (v_email, format('Organizer of "%s" (added automatically)', left(v_title, 100)))
            on conflict (entry) do nothing;
        end if;

        perform public.queue_outbound_email(v_email, v_name,
            format('Event scheduled: "%s"', v_title),
            format('%s made you the organizer of "%s" on %s. Please sign up to DeptDocs with this email address (%s) '
                || 'to prepare its activity report: the event and a prefilled report will be waiting in your account. '
                || 'Daily reminders start 7 days before the event and continue until the report is submitted.', v_by, v_title, v_when, v_email),
            '/signup');
    end if;

    insert into public.activity_logs (user_id, action_type, description, target_id)
    values (auth.uid(), 'EVENT_SCHEDULED',
        format('scheduled "%s" on %s for %s', v_title, to_char(p_date, 'DD Mon YYYY'),
            coalesce(public.display_name(v_organizer), v_name, v_email)), v_event);

    return query select v_event, v_report;
end $$;

revoke all on function public.schedule_event(text, date, time, time, uuid, uuid, jsonb, date, text, text) from public, anon;
grant execute on function public.schedule_event(text, date, time, time, uuid, uuid, jsonb, date, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Cancelling: admins and the person who scheduled the event
-- -----------------------------------------------------------------------------

create or replace function public.cancel_event(p_event uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
    e record;
    v_status text;
    v_msg text;
begin
    if not public.can_manage_event(p_event) then
        raise exception 'Only admins and the person who scheduled this event can cancel it.' using errcode = '42501';
    end if;
    select * into e from public.events where id = p_event;
    if not found then return; end if;

    select status::text into v_status from public.reports where id = e.report_id;
    delete from public.events where id = p_event;
    if v_status = 'draft' then
        delete from public.reports where id = e.report_id;
    end if;

    v_msg := format('The event "%s" on %s was cancelled.', e.title, to_char(e.event_date, 'FMDay, FMDD FMMonth YYYY'));
    if e.organizer_id is not null and e.organizer_id <> auth.uid() then
        perform public.notify_user(e.organizer_id, format('Event cancelled: "%s"', e.title),
            v_msg || case when v_status = 'draft' then ' Its draft report was removed, and you will get no more reminders.' else '' end,
            '/home');
    elsif e.organizer_id is null and e.organizer_email is not null then
        perform public.queue_outbound_email(e.organizer_email, e.organizer_name, format('Event cancelled: "%s"', e.title),
            v_msg || ' You will get no more reminders about it.', null);
    end if;

    insert into public.activity_logs (user_id, action_type, description, target_id)
    values (auth.uid(), 'EVENT_CANCELLED', format('cancelled "%s" (%s)', e.title, to_char(e.event_date, 'DD Mon YYYY')), p_event);
end $$;

revoke all on function public.cancel_event(uuid) from public, anon;
grant execute on function public.cancel_event(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Attaching the NFA uploaded with the schedule form
-- -----------------------------------------------------------------------------
-- p_file is the attachment record the app built after uploading (source, pages, ...);
-- its files must sit in the event's report folder, or the event's own folder.

create or replace function public.attach_event_nfa(p_event uuid, p_field text, p_file jsonb, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare
    e record;
    v_folder text;
    v_ref text := coalesce(p_file->>'source', '');
begin
    if not public.can_manage_event(p_event) then
        raise exception 'Only admins and the person who scheduled this event can add its NFA.' using errcode = '42501';
    end if;
    if coalesce(p_field, '') !~ '^[a-zA-Z][a-zA-Z0-9_]{0,49}$' then
        raise exception 'Invalid report field.';
    end if;
    if jsonb_typeof(p_file) is distinct from 'object' then
        raise exception 'Invalid file.';
    end if;
    select * into e from public.events where id = p_event;
    if not found then raise exception 'That event no longer exists.'; end if;

    v_folder := coalesce(e.report_id, e.id)::text;
    if v_ref not like 'sb://reports/' || v_folder || '/%' then
        raise exception 'The NFA must be uploaded to this event''s folder.';
    end if;

    update public.events set nfa_ref = v_ref, nfa_name = left(coalesce(p_name, ''), 300) where id = p_event;
    if e.report_id is not null then
        -- Only while the organizer has not submitted it yet.
        update public.reports set data = jsonb_set(coalesce(data, '{}'::jsonb), array[p_field], jsonb_build_array(p_file))
        where id = e.report_id and status::text = 'draft';
    else
        update public.events set report_data = jsonb_set(coalesce(report_data, '{}'::jsonb), array[p_field], jsonb_build_array(p_file))
        where id = p_event;
    end if;
end $$;

revoke all on function public.attach_event_nfa(uuid, text, jsonb, text) from public, anon;
grant execute on function public.attach_event_nfa(uuid, text, jsonb, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Uploading the NFA: the person who scheduled the event may write to its folders
-- -----------------------------------------------------------------------------

create or replace function public.storage_can_write_report_file(object_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
    folder text := (storage.foldername(object_name))[1];
begin
    if auth.uid() is null or folder is null then return false; end if;
    if folder = auth.uid()::text then return true; end if;
    if folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
    if exists (
        select 1 from public.reports r
        where r.id = folder::uuid and r.status::text = 'draft'
          and (r.owner_id = auth.uid() or public.is_report_editor(r.id) or public.is_admin())
    ) then
        return true;
    end if;
    -- The NFA of an event: its own folder (organizer not signed up yet) or its draft report's folder.
    return exists (
        select 1 from public.events ev
        where (ev.id = folder::uuid
               or (ev.report_id = folder::uuid and exists (
                    select 1 from public.reports r where r.id = ev.report_id and r.status::text = 'draft')))
          and (public.is_admin() or (ev.created_by = auth.uid() and public.is_active_user()))
    );
end $$;

commit;
