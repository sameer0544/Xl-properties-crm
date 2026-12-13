-- Attendance (check-in / check-out) and live location tracking.
--
-- Privacy rules enforced in the database, not only in the app:
--   * only profiles with is_field_staff = true can check in;
--   * check-in is only possible during configured work hours;
--   * a location is only accepted while the user has an open session AND it
--     is within work hours; otherwise the session is closed and the ping is
--     rejected;
--   * open sessions are auto-closed at the end of the work day (pg_cron);
--   * raw pings are purged after org_settings.location_retention_days.

create table public.attendance_sessions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references public.profiles (id) on delete cascade,
  check_in_at       timestamptz not null default now(),
  check_in_lat      double precision,
  check_in_lng      double precision,
  check_out_at      timestamptz,
  check_out_lat     double precision,
  check_out_lng     double precision,
  check_out_reason  text check (check_out_reason in ('manual', 'end_of_work_hours', 'admin')),
  created_at        timestamptz not null default now()
);
-- At most one open session per user.
create unique index attendance_one_open_session
  on public.attendance_sessions (user_id) where check_out_at is null;
create index attendance_user_day_idx on public.attendance_sessions (user_id, check_in_at desc);

create table public.location_pings (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  session_id  uuid not null references public.attendance_sessions (id) on delete cascade,
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  accuracy_m  real,
  speed_mps   real,
  heading     real,
  recorded_at timestamptz not null,
  received_at timestamptz not null default now()
);
create index location_pings_session_idx on public.location_pings (session_id, recorded_at);
create index location_pings_recorded_idx on public.location_pings (recorded_at);

-- Latest position of each checked-in field staff member (drives the live map).
create table public.staff_live_locations (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  session_id  uuid not null references public.attendance_sessions (id) on delete cascade,
  lat         double precision not null,
  lng         double precision not null,
  accuracy_m  real,
  recorded_at timestamptz not null,
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Work-hours helper
-- ---------------------------------------------------------------------------
create or replace function public.within_work_hours(ts timestamptz default now())
returns boolean language sql stable security definer set search_path = public as $$
  select extract(isodow from ts at time zone s.timezone)::int = any (s.work_days)
     and (ts at time zone s.timezone)::time >= s.work_start
     and (ts at time zone s.timezone)::time <  s.work_end
  from public.org_settings s where s.id = 1;
$$;

-- ---------------------------------------------------------------------------
-- RPCs called by the mobile app (the only way to write these tables)
-- ---------------------------------------------------------------------------
create or replace function public.check_in(p_lat double precision default null,
                                           p_lng double precision default null)
returns public.attendance_sessions
language plpgsql security definer set search_path = public as $$
declare
  me  public.profiles;
  s   public.attendance_sessions;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or not me.active then
    raise exception 'not_allowed' using errcode = '42501', hint = 'Account inactive';
  end if;
  if not me.is_field_staff then
    raise exception 'not_field_staff' using errcode = '42501',
      hint = 'Only field staff can check in';
  end if;
  if not public.within_work_hours(now()) then
    raise exception 'outside_work_hours' using errcode = 'P0001',
      hint = 'Check-in is only possible during work hours';
  end if;

  select * into s from public.attendance_sessions
   where user_id = me.id and check_out_at is null;
  if s.id is not null then
    return s;  -- already checked in: idempotent
  end if;

  insert into public.attendance_sessions (user_id, check_in_lat, check_in_lng)
  values (me.id, p_lat, p_lng)
  returning * into s;

  if p_lat is not null and p_lng is not null then
    insert into public.staff_live_locations (user_id, session_id, lat, lng, recorded_at)
    values (me.id, s.id, p_lat, p_lng, now())
    on conflict (user_id) do update
      set session_id = excluded.session_id, lat = excluded.lat, lng = excluded.lng,
          accuracy_m = null, recorded_at = excluded.recorded_at, updated_at = now();
  end if;
  return s;
end $$;

-- Internal: close a session and remove the user from the live map.
create or replace function public._close_session(p_session uuid, p_reason text,
                                                 p_lat double precision default null,
                                                 p_lng double precision default null)
returns public.attendance_sessions
language plpgsql security definer set search_path = public as $$
declare s public.attendance_sessions;
begin
  update public.attendance_sessions
     set check_out_at = now(), check_out_reason = p_reason,
         check_out_lat = p_lat, check_out_lng = p_lng
   where id = p_session and check_out_at is null
  returning * into s;
  delete from public.staff_live_locations where session_id = p_session;
  return s;
end $$;
revoke all on function public._close_session(uuid, text, double precision, double precision) from public, anon, authenticated;

create or replace function public.check_out(p_lat double precision default null,
                                            p_lng double precision default null)
returns public.attendance_sessions
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  select id into sid from public.attendance_sessions
   where user_id = auth.uid() and check_out_at is null;
  if sid is null then
    raise exception 'not_checked_in' using errcode = 'P0001';
  end if;
  return public._close_session(sid, 'manual', p_lat, p_lng);
end $$;

-- Returns 'ok', 'not_checked_in' or 'outside_work_hours'. The app stops
-- tracking on anything but 'ok'. (A status is returned instead of raising so
-- the end-of-hours session close is not rolled back.)
create or replace function public.record_location(p_lat double precision,
                                                  p_lng double precision,
                                                  p_accuracy_m real default null,
                                                  p_speed_mps real default null,
                                                  p_heading real default null,
                                                  p_recorded_at timestamptz default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  s   public.attendance_sessions;
  ts  timestamptz := least(coalesce(p_recorded_at, now()), now());
begin
  select * into s from public.attendance_sessions
   where user_id = auth.uid() and check_out_at is null;
  if s.id is null then
    return 'not_checked_in';
  end if;

  if not public.within_work_hours(now()) then
    perform public._close_session(s.id, 'end_of_work_hours');
    return 'outside_work_hours';
  end if;

  -- Ignore readings taken before the session started (e.g. stale cached fix).
  if ts < s.check_in_at then
    ts := s.check_in_at;
  end if;

  insert into public.location_pings (user_id, session_id, lat, lng, accuracy_m, speed_mps, heading, recorded_at)
  values (s.user_id, s.id, p_lat, p_lng, p_accuracy_m, p_speed_mps, p_heading, ts);

  insert into public.staff_live_locations (user_id, session_id, lat, lng, accuracy_m, recorded_at)
  values (s.user_id, s.id, p_lat, p_lng, p_accuracy_m, ts)
  on conflict (user_id) do update
    set session_id = excluded.session_id, lat = excluded.lat, lng = excluded.lng,
        accuracy_m = excluded.accuracy_m, recorded_at = excluded.recorded_at, updated_at = now()
    where public.staff_live_locations.recorded_at <= excluded.recorded_at;

  return 'ok';
end $$;

-- Admin can force a check-out from the dashboard.
create or replace function public.admin_check_out(p_user uuid)
returns public.attendance_sessions
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select id into sid from public.attendance_sessions
   where user_id = p_user and check_out_at is null;
  if sid is null then return null; end if;
  return public._close_session(sid, 'admin');
end $$;

-- ---------------------------------------------------------------------------
-- Scheduled housekeeping (run by pg_cron, see next migration)
-- ---------------------------------------------------------------------------
create or replace function public.auto_check_out_after_hours()
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  if public.within_work_hours(now()) then
    return 0;
  end if;
  for r in select id from public.attendance_sessions where check_out_at is null loop
    perform public._close_session(r.id, 'end_of_work_hours');
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.purge_old_location_pings()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.location_pings
   where recorded_at < now() - make_interval(days => (select location_retention_days from public.org_settings where id = 1));
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.auto_check_out_after_hours() from public, anon, authenticated;
revoke all on function public.purge_old_location_pings() from public, anon, authenticated;
