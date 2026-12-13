# XL Properties CRM

Custom real estate CRM for XL Properties. **Phase one** covers:

1. **Facebook Lead Ads → CRM.** A Meta `leadgen` webhook (Supabase Edge Function) brings each new lead into the CRM within seconds.
2. **Lead assignment.** The admin (Nihal) assigns leads to team members from the web dashboard, one at a time or in bulk. Agents see **only their own leads**, enforced by Postgres row-level security.
3. **Live location for field staff.** Tracked **only while checked in, during work hours**. The database refuses check-ins and location updates outside work hours and auto-checks-out at the end of the day.
4. **Reports.** Dashboard KPIs plus a reports page with **Excel export** (agent performance, leads, attendance).

```
┌──────────────┐  leadgen webhook   ┌───────────────────────────────┐
│ Meta Lead Ads│ ─────────────────▶ │ Edge Function                 │
└──────────────┘                    │ meta-leadgen-webhook          │
                                    └──────────────┬────────────────┘
                                                   ▼
┌──────────────────────┐   RLS    ┌───────────────────────────────┐   RLS   ┌──────────────────────┐
│ Next.js dashboard    │ ◀──────▶ │ Supabase Postgres + Auth      │ ◀─────▶ │ Flutter app          │
│ (admin + agents)     │ realtime │ leads · profiles · attendance │ realtime│ (agents, field staff)│
└──────────────────────┘          │ location_pings · live map     │         └──────────────────────┘
                                  └───────────────────────────────┘
```

| Folder | What it is |
|---|---|
| [`supabase/`](supabase) | SQL migrations (schema, RLS, check-in rules, report views, cron jobs), the Meta webhook edge function, DB tests |
| [`web/`](web) | Next.js 16 admin/agent dashboard |
| [`mobile/`](mobile) | Flutter app for agents and field staff |
| [`docs/`](docs) | Setup guide and design notes |

## Quick start

See **[docs/SETUP.md](docs/SETUP.md)** for the full walkthrough (Supabase project, Meta app and webhook, first admin account, web deploy, mobile build).

```bash
# Database
supabase link --project-ref jswspdpqqdwyddjsdwvh
supabase db push

# Webhook
supabase secrets set META_APP_SECRET=... META_VERIFY_TOKEN=... META_PAGE_ACCESS_TOKEN=...
supabase functions deploy meta-leadgen-webhook --no-verify-jwt

# Web
cd web && cp .env.example .env.local && npm install && npm run dev

# Mobile
cd mobile && flutter pub get
flutter run   # Supabase URL and publishable key are preset in lib/config.dart

# Database tests (no Supabase needed: runs on an in-memory Postgres)
cd supabase/tests && npm install && npm test
```

## Roles

| | Admin | Agent | Agent + field staff |
|---|---|---|---|
| See leads | all | own only | own only |
| Assign / reassign leads | ✅ | ❌ | ❌ |
| Update status, notes, follow-up | all | own leads | own leads |
| Check in / location tracked | — | ❌ | ✅ (work hours only) |
| Live map, reports, Excel export, team | ✅ | ❌ | ❌ |
