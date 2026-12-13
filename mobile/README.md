# XL Properties: mobile app (Flutter)

For agents and field staff:

- **My leads**: live list of leads assigned to you (RLS: you never receive anyone else's), filter by status, overdue follow-ups.
- **Lead detail**: call (with a prompt to log the outcome), WhatsApp, update status, notes and next follow-up, activity timeline.
- **Duty** (field staff only): check in / check out. While checked in during work hours, the app sends your location every `location_ping_seconds` (default 60 s, plus a heartbeat every 5 min when stationary). Tracking stops at check-out, when work hours end (enforced by the server), or when the server reports the session closed.

## Run

```bash
flutter pub get
flutter run
# The XL Properties project URL and publishable key are preset in lib/config.dart.
# To point at another project:
#   flutter run --dart-define=SUPABASE_URL=... --dart-define=SUPABASE_PUBLISHABLE_KEY=...
```

Release builds take the same `--dart-define` flags (`flutter build apk --release ...`, `flutter build ipa ...`). Set the bundle ID / application ID (`com.xlproperties.xl_crm`) to the one you register in the stores.

## Platform setup (already applied)

**Android** (`android/app/src/main/AndroidManifest.xml`): `ACCESS_FINE_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `POST_NOTIFICATIONS`, `WAKE_LOCK`. The geolocator plugin runs a location foreground service with a persistent "XL Properties: on duty" notification while checked in. On Android 14+ Google Play asks you to declare the foreground-service location use in the Play Console. Describe it as "location of field staff during their working shift, only after they check in".

**iOS** (`ios/Runner/Info.plist`): `NSLocationWhenInUseUsageDescription`, `NSLocationAlwaysAndWhenInUseUsageDescription`, `UIBackgroundModes: location`. iOS shows the blue location indicator while tracking. App Review will ask why background location is needed. Same explanation as above.

## Known limitations (phase one)

- If the OS kills the app (force-quit, aggressive battery savers on some Android brands), tracking pauses until the app is reopened. The session stays open and the server still auto-closes it at the end of work hours. Ask staff to exempt the app from battery optimisation.
- Pings queued while offline are kept in memory (up to 500) and sent when the connection returns. They are lost if the app is killed while offline.
