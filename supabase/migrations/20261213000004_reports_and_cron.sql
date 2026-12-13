-- Reporting views (security_invoker so they obey the caller's RLS) and
-- scheduled jobs.

create or replace view public.v_lead_report
with (security_invoker = true) as
select
  l.id,
  l.lead_created_at,
  l.full_name,
  l.phone,
  l.email,
  l.source,
  l.meta_campaign_name,
  l.meta_ad_name,
  l.meta_form_id,
  l.status,
  l.assigned_to,
  p.full_name as assigned_to_name,
  l.assigned_at,
  l.next_follow_up_at,
  l.notes,
  l.custom_fields
from public.leads l
left join public.profiles p on p.id = l.assigned_to;

-- One row per attendance session with its duration and ping count.
create or replace view public.v_attendance_report
with (security_invoker = true) as
select
  a.id as session_id,
  a.user_id,
  p.full_name,
  (a.check_in_at at time zone s.timezone)::date as work_date,
  a.check_in_at,
  a.check_out_at,
  a.check_out_reason,
  round(extract(epoch from (coalesce(a.check_out_at, now()) - a.check_in_at)) / 3600.0, 2) as hours,
  (select count(*) from public.location_pings lp where lp.session_id = a.id) as ping_count
from public.attendance_sessions a
join public.profiles p on p.id = a.user_id
cross join public.org_settings s;

-- Scheduled jobs (pg_cron is available on Supabase; enable it under
-- Database → Extensions if this fails on a self-hosted instance).
create extension if not exists pg_cron;

select cron.schedule('xl-auto-check-out', '*/5 * * * *',
                     $$select public.auto_check_out_after_hours()$$);
select cron.schedule('xl-purge-location-pings', '17 3 * * *',
                     $$select public.purge_old_location_pings()$$);
