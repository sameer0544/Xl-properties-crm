-- XL Properties CRM: phase one core schema
-- Profiles, leads, lead activity log, Meta webhook event log, org settings.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.user_role as enum ('admin', 'agent');

create type public.lead_status as enum (
  'new', 'contacted', 'qualified', 'site_visit', 'negotiation', 'won', 'lost'
);

-- ---------------------------------------------------------------------------
-- Organisation settings (single row)
-- ---------------------------------------------------------------------------
create table public.org_settings (
  id                      int primary key default 1 check (id = 1),
  agency_name             text not null default 'XL Properties',
  timezone                text not null default 'Asia/Dubai',  -- IANA name; set to the agency's real zone
  work_start              time not null default '09:00',
  work_end                time not null default '19:00',
  work_days               int[] not null default '{1,2,3,4,5,6}', -- ISO weekday: 1 = Monday … 7 = Sunday
  location_ping_seconds   int not null default 60 check (location_ping_seconds between 15 and 900),
  location_retention_days int not null default 90 check (location_retention_days between 1 and 730),
  updated_at              timestamptz not null default now()
);
insert into public.org_settings default values;

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  full_name      text not null default '',
  email          text,
  phone          text,
  role           public.user_role not null default 'agent',
  is_field_staff boolean not null default false,  -- only field staff can check in / be tracked
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email, phone, is_field_staff)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1), ''),
    new.email,
    new.raw_user_meta_data ->> 'phone',
    coalesce((new.raw_user_meta_data ->> 'is_field_staff')::boolean, false)
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Helper used by RLS policies. SECURITY DEFINER so it can read profiles
-- without recursing through profiles' own policies.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and active
  );
$$;

-- ---------------------------------------------------------------------------
-- Leads
-- ---------------------------------------------------------------------------
create table public.leads (
  id                uuid primary key default gen_random_uuid(),
  source            text not null default 'facebook',  -- facebook | manual | …
  meta_leadgen_id   text unique,
  meta_page_id      text,
  meta_form_id      text,
  meta_ad_id        text,
  meta_ad_name      text,
  meta_adset_name   text,
  meta_campaign_name text,
  meta_platform     text,          -- fb | ig
  full_name         text,
  email             text,
  phone             text,
  custom_fields     jsonb not null default '{}'::jsonb,  -- every other form answer
  status            public.lead_status not null default 'new',
  assigned_to       uuid references public.profiles (id) on delete set null,
  assigned_by       uuid references public.profiles (id) on delete set null,
  assigned_at       timestamptz,
  notes             text,
  next_follow_up_at timestamptz,
  lead_created_at   timestamptz not null default now(),  -- when the lead was submitted on Meta
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index leads_assigned_to_idx on public.leads (assigned_to);
create index leads_status_idx on public.leads (status);
create index leads_created_at_idx on public.leads (lead_created_at desc);

create table public.lead_activities (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid not null references public.leads (id) on delete cascade,
  actor_id   uuid references public.profiles (id) on delete set null,
  type       text not null check (type in ('created', 'assigned', 'status_change', 'note', 'call', 'follow_up')),
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index lead_activities_lead_idx on public.lead_activities (lead_id, created_at desc);

-- Agents may only change status, notes and follow-up date on their own leads.
-- Admins (and the service role, where auth.uid() is null) may change anything.
create or replace function public.leads_guard_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  allowed constant text[] := array['status', 'notes', 'next_follow_up_at', 'updated_at'];
begin
  new.updated_at := now();

  if new.assigned_to is distinct from old.assigned_to then
    new.assigned_at := case when new.assigned_to is null then null else now() end;
    new.assigned_by := auth.uid();
  end if;

  if auth.uid() is not null and not public.is_admin() then
    if (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
      raise exception 'Agents can only update status, notes and follow-up date'
        using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create trigger leads_guard_update
  before update on public.leads
  for each row execute function public.leads_guard_update();

create or replace function public.leads_log_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.lead_activities (lead_id, actor_id, type, detail)
    values (new.id, auth.uid(), 'created', jsonb_build_object('source', new.source));
    if new.assigned_to is not null then
      insert into public.lead_activities (lead_id, actor_id, type, detail)
      values (new.id, auth.uid(), 'assigned', jsonb_build_object('to', new.assigned_to));
    end if;
  else
    if new.assigned_to is distinct from old.assigned_to then
      insert into public.lead_activities (lead_id, actor_id, type, detail)
      values (new.id, auth.uid(), 'assigned',
              jsonb_build_object('from', old.assigned_to, 'to', new.assigned_to));
    end if;
    if new.status is distinct from old.status then
      insert into public.lead_activities (lead_id, actor_id, type, detail)
      values (new.id, auth.uid(), 'status_change',
              jsonb_build_object('from', old.status, 'to', new.status));
    end if;
  end if;
  return new;
end $$;

create trigger leads_log_activity
  after insert or update on public.leads
  for each row execute function public.leads_log_activity();

-- ---------------------------------------------------------------------------
-- Meta webhook event log (service role only): audit trail + retry queue
-- ---------------------------------------------------------------------------
create table public.meta_webhook_events (
  id           bigint generated always as identity primary key,
  leadgen_id   text not null unique,
  page_id      text,
  form_id      text,
  payload      jsonb not null,
  status       text not null default 'received' check (status in ('received', 'processed', 'failed')),
  attempts     int not null default 0,
  last_error   text,
  lead_id      uuid references public.leads (id) on delete set null,
  received_at  timestamptz not null default now(),
  processed_at timestamptz
);
