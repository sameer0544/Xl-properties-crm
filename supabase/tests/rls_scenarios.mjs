// RLS / attendance scenario tests against an in-memory Postgres (PGlite).
// Run: cd supabase/tests && npm install && npm test
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
const dir = process.argv[2] ?? new URL('../migrations', import.meta.url).pathname;
const db = new PGlite();
const stub = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create publication supabase_realtime;
create schema cron;
create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ select 1::bigint $$;
`;
await db.exec(stub);
for (const f of fs.readdirSync(dir).sort()) {
  let sql = fs.readFileSync(`${dir}/${f}`, 'utf8').replace(/create extension if not exists pg_cron;/, '').replace(/create extension if not exists pgcrypto;/, '');
  try { await db.exec(sql); console.log('OK', f); } catch (e) { console.log('FAIL', f, e.message); process.exit(1); }
}
await db.exec(`grant usage on schema public to authenticated; grant select, insert, update, delete on all tables in schema public to authenticated;`);
const A='00000000-0000-0000-0000-00000000000a', B='00000000-0000-0000-0000-00000000000b', N='00000000-0000-0000-0000-000000000001';
await db.exec(`insert into auth.users values ('${N}','nihal@x.com','{"full_name":"Nihal"}'),('${A}','a@x.com','{"full_name":"Agent A","is_field_staff":true}'),('${B}','b@x.com','{"full_name":"Agent B"}');
update profiles set role='admin' where id='${N}';
insert into leads (full_name, phone, assigned_to) values ('Lead for A','1','${A}'),('Lead for B','2','${B}'),('Unassigned','3',null);
update org_settings set work_days='{1,2,3,4,5,6,7}', work_start='00:00', work_end='23:59:59';`);
async function as(uid, sql) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${uid}',false);`);
  try { return await db.query(sql); } catch (e) { return { error: e.message }; } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false);`); }
}
const show = (label, r) => console.log(label, r.error ? 'ERROR: ' + r.error : JSON.stringify(r.rows));
show('A sees leads:', await as(A, `select full_name from leads order by 1`));
show('Admin sees leads:', await as(N, `select full_name from leads order by 1`));
show('A sets status on own lead:', await as(A, `update leads set status='contacted' where full_name='Lead for A' returning status`));
show('A tries to reassign own lead:', await as(A, `update leads set assigned_to='${B}' where full_name='Lead for A'`));
show('A tries to edit B lead:', await as(A, `update leads set status='won' where full_name='Lead for B' returning id`));
show('Admin assigns unassigned to A:', await as(N, `update leads set assigned_to='${A}' where full_name='Unassigned' returning assigned_by is not null as has_by`));
show('A activities count:', await as(A, `select type from lead_activities order by created_at`));
show('B (not field staff) check in:', await as(B, `select id from check_in(1,2)`));
show('A check in:', await as(A, `select (check_in(25.2,55.3)).check_out_at is null as open`));
show('A record location:', await as(A, `select record_location(25.21,55.31,10)`));
show('A sees live map (should be empty):', await as(A, `select * from staff_live_locations`));
show('Admin live map:', await as(N, `select lat,lng from staff_live_locations`));
show('A direct insert ping blocked:', await as(A, `insert into location_pings(user_id,session_id,lat,lng,recorded_at) select '${A}', id, 1,1,now() from attendance_sessions`));
await db.exec(`update org_settings set work_days='{}'`);
show('A ping after hours:', await as(A, `select record_location(25.21,55.31,10)`));
show('Session closed:', await as(A, `select check_out_reason from attendance_sessions`));
show('A check in after hours:', await as(A, `select id from check_in(1,2)`));
show('Live map after close:', await as(N, `select count(*) from staff_live_locations`));
show('Attendance report:', await as(N, `select full_name, check_out_reason, ping_count from v_attendance_report`));
show('A lead report:', await as(A, `select full_name, assigned_to_name from v_lead_report order by 1`));
show('A webhook events blocked:', await as(A, `select * from meta_webhook_events`));
