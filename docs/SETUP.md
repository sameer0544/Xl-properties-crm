# Setup guide

## 1. Supabase project

1. Create a project at supabase.com. Pick the region nearest the agency.
2. Install the Supabase CLI, then from the repo root:
   ```bash
   supabase link --project-ref jswspdpqqdwyddjsdwvh   # XL Properties project
   supabase db push            # applies supabase/migrations/*
   ```
3. **Set the agency's time zone and work hours.** Check-in and tracking are only allowed inside these hours:
   ```sql
   update org_settings set
     timezone   = 'Asia/Kolkata',        -- IANA name (default: Indian Standard Time)
     work_start = '09:00',
     work_end   = '19:00',
     work_days  = '{1,2,3,4,5,6}',       -- ISO weekdays, 1 = Monday … 7 = Sunday
     location_ping_seconds   = 60,
     location_retention_days = 90;
   ```
4. Under **Authentication → Providers**, keep Email enabled and turn **off** "Allow new users to sign up". Staff accounts are created by the admin from the Team page.
5. Check that **pg_cron** is enabled (Database → Extensions). The last migration schedules:
   - `xl-auto-check-out`: every 5 min, closes any open check-in once work hours are over;
   - `xl-purge-location-pings`: daily, deletes raw location history older than `location_retention_days`.

### First admin account

Create Nihal's user in **Authentication → Users → Add user** (with a password, "auto confirm"), then promote it:

```sql
update profiles set role = 'admin', full_name = 'Nihal' where email = 'nihal@example.com';
```

Every other account is created from the dashboard's **Team** page.

## 2. Meta (Facebook) Lead Ads webhook

1. **Deploy the function**
   ```bash
   supabase secrets set \
     META_APP_SECRET=<App secret from Meta app → Settings → Basic> \
     META_VERIFY_TOKEN=<any long random string you choose> \
     META_PAGE_ACCESS_TOKEN=<long-lived Page access token> \
     META_GRAPH_VERSION=v21.0          # optional; set to the current Graph API version
   supabase functions deploy meta-leadgen-webhook --no-verify-jwt
   ```
   Webhook URL: `https://jswspdpqqdwyddjsdwvh.supabase.co/functions/v1/meta-leadgen-webhook`

2. **Meta app** (developers.facebook.com, type Business):
   - Add the **Webhooks** product → *Page* object → subscribe to the **`leadgen`** field with the URL above and your `META_VERIFY_TOKEN`.
   - Permissions needed for the Page token: `leads_retrieval`, `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `pages_manage_ads`. Using the app with a Page you don't administer requires App Review / Business verification.
   - Subscribe the app to the Page:
     ```bash
     curl -X POST "https://graph.facebook.com/v21.0/<PAGE_ID>/subscribed_apps?subscribed_fields=leadgen&access_token=<PAGE_ACCESS_TOKEN>"
     ```
   - In **Meta Business Suite → Settings → Leads access**, make sure the app (and the system user / person behind the token) is allowed to read leads.
   - Use a **long-lived token**, ideally a Business Manager *system user* token, which does not expire. A short-lived token works for a few hours and then every import fails.

3. **Test** with Meta's [Lead Ads Testing Tool](https://developers.facebook.com/tools/lead-ads-testing). Pick the Page and form, then "Create lead". The lead should appear in the dashboard's Leads page within seconds.

How it works: each notification is checked against `X-Hub-Signature-256` and written to `meta_webhook_events`. The full lead is then fetched from the Graph API and inserted into `leads`, de-duplicated on `meta_leadgen_id`. Standard fields (name, email, phone) are mapped to columns, and every other form answer goes into `custom_fields`. If the Graph call fails (expired token, say), the event is kept as `failed` and the dashboard shows a **Retry now** button.

## 3. Web dashboard (Next.js)

```bash
cd web
cp .env.example .env.local      # fill in URL, anon key, service role key
npm install
npm run dev                     # http://localhost:3000
```

Deploy to Vercel (or any Node host) with the same environment variables. `SUPABASE_SECRET_KEY` (the `sb_secret_...` key; the legacy `SUPABASE_SERVICE_ROLE_KEY` name also works) is used **server-side only**: to create staff accounts and to read webhook health. Set **Authentication → URL configuration → Site URL** to the deployed URL.

## 4. Mobile app (Flutter)

See [mobile/README.md](../mobile/README.md).

## 5. Privacy and location tracking notes

- Only users marked **Field staff** on the Team page can check in. Office agents are never tracked.
- The database enforces work hours. `check_in` fails outside hours. `record_location` refuses pings and closes the session once hours end, and a cron job closes forgotten sessions.
- The admin sees **only the latest position** of checked-in staff on the live map. The position is removed at check-out. Raw history is kept for `location_retention_days`, then purged.
- Android shows a persistent "On duty" notification while tracking. iOS shows the blue location indicator.
- Before rollout, tell staff in writing what is collected, when, and why, and check local employment and data-protection rules (for example UAE PDPL or India's DPDP Act, depending on where the agency operates).
