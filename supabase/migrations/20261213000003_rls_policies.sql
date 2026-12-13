-- Row-level security.
-- Admin (Nihal) sees everything; each agent sees only their own leads,
-- their own attendance and their own location history.

alter table public.org_settings         enable row level security;
alter table public.profiles             enable row level security;
alter table public.leads                enable row level security;
alter table public.lead_activities      enable row level security;
alter table public.meta_webhook_events  enable row level security;  -- no policies: service role only
alter table public.attendance_sessions  enable row level security;
alter table public.location_pings       enable row level security;
alter table public.staff_live_locations enable row level security;

-- org_settings ---------------------------------------------------------------
create policy "settings readable by signed-in users" on public.org_settings
  for select to authenticated using (true);
create policy "settings editable by admin" on public.org_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- profiles -------------------------------------------------------------------
create policy "read own profile or admin reads all" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());
create policy "admin updates profiles" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
-- Inserts come from the auth trigger; deletes cascade from auth.users.

-- leads ----------------------------------------------------------------------
create policy "agent sees own leads, admin sees all" on public.leads
  for select to authenticated
  using (public.is_admin() or assigned_to = auth.uid());

create policy "admin creates leads" on public.leads
  for insert to authenticated with check (public.is_admin());

-- Column-level restrictions for agents are enforced by leads_guard_update().
create policy "agent updates own leads, admin updates all" on public.leads
  for update to authenticated
  using (public.is_admin() or assigned_to = auth.uid())
  with check (public.is_admin() or assigned_to = auth.uid());

create policy "admin deletes leads" on public.leads
  for delete to authenticated using (public.is_admin());

-- lead_activities ------------------------------------------------------------
create policy "activities follow lead visibility" on public.lead_activities
  for select to authenticated
  using (public.is_admin() or exists (
    select 1 from public.leads l where l.id = lead_id and l.assigned_to = auth.uid()));

create policy "log notes/calls on visible leads" on public.lead_activities
  for insert to authenticated
  with check (
    actor_id = auth.uid()
    and type in ('note', 'call', 'follow_up')
    and (public.is_admin() or exists (
      select 1 from public.leads l where l.id = lead_id and l.assigned_to = auth.uid()))
  );

-- attendance / location: read-only through RLS, writes only via RPCs ----------
create policy "own attendance or admin" on public.attendance_sessions
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

create policy "own pings or admin" on public.location_pings
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

create policy "live map is admin only" on public.staff_live_locations
  for select to authenticated using (public.is_admin());

-- Function grants ------------------------------------------------------------
revoke execute on function public.check_in(double precision, double precision) from public, anon;
revoke execute on function public.check_out(double precision, double precision) from public, anon;
revoke execute on function public.record_location(double precision, double precision, real, real, real, timestamptz) from public, anon;
revoke execute on function public.admin_check_out(uuid) from public, anon;
grant execute on function public.check_in(double precision, double precision) to authenticated;
grant execute on function public.check_out(double precision, double precision) to authenticated;
grant execute on function public.record_location(double precision, double precision, real, real, real, timestamptz) to authenticated;
grant execute on function public.admin_check_out(uuid) to authenticated;

-- Realtime: dashboard live map and lead list, mobile "my leads".
-- Realtime respects the RLS policies above.
alter publication supabase_realtime add table public.staff_live_locations;
alter publication supabase_realtime add table public.leads;
