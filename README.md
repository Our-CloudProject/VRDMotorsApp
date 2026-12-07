# VRD.ai – Agri-EV Fleet Telemetry (Stage 1 + Stage 2)

**Smart Farming. Connected Tractors.**

One Expo (React Native + react-native-web) codebase runs on Android, iOS and web, backed by a FastAPI service and MongoDB.

## Stack (approved deviation from the original brief)
| Brief | Stage 1 implementation | Note |
|---|---|---|
| React + Vite + Tailwind | Expo Router (React Native, TypeScript), shared mobile + web UI | Android packaging later through Emergent / EAS builds rather than Capacitor |
| PostgreSQL + PostGIS | MongoDB + `shapely` spatial abstraction (`backend/geo.py`) | Local metric projection, buffer, union and intersection. PostGIS can replace `geo.py` later |
| Leaflet | Leaflet 1.9 inside a WebView (native) or iframe (web) | Esri World Imagery satellite with automatic OpenStreetMap fallback |
| Phone OTP | Emergent-managed Clerk phone sign-in (+91 by default), plus demo accounts | Demo accounts are disabled when `APP_ENV=production` |
| IndexedDB | `@/src/utils/storage` (AsyncStorage, which uses IndexedDB/localStorage on web) | Caches the dashboard, plots, alerts, rentals and preferences |

## Run
- Backend: `uvicorn server:app --host 0.0.0.0 --port 8001` (from `backend/`). On first start it seeds demo data and starts the simulator.
- Frontend: `cd frontend && yarn expo start`
- Environment template: `backend/.env.example`
- Tests: `cd backend && python -m pytest tests_vrd.py -q` (11 critical workflow tests)

## Demo login
On the sign-in screen, tap a **Demo accounts** button: Farm Owner, Operator, Rental Customer, or Tenant B Owner (for the isolation test). Clerk test phone `+12015550100` with OTP `424242` also works in preview. See `memory/test_credentials.md`.

## Backend modules
- `core.py`: database connection, settings, authentication (demo JWT or Clerk), role guards, tenant scoping
- `geo.py`: area, point-in-polygon with tolerance, coverage (swath buffer → union → clip to plot), serpentine path generator
- `engine.py`: the single ingestion pipeline `process_record()`, the alert engine (deduplication, geofence N-point confirmation), notification providers (in-app active; FCM, SMS and WhatsApp stubs report `not_configured`), the WebSocket hub, and the offline watcher
- `reports.py`: work-hour classification from telemetry timestamps. Gaps longer than 2 min (active) or 15 min (parked) count as offline/unknown. 12V ignition is never treated as motor run time.
- `billing.py`: invoice totals and the branded PDF (reportlab)
- `sim.py`: seed data (2 tenants, a 5-acre plot near Uruli Kanchan in Pune, 3 demo tractors, 7 days of history) and the 5-second simulator
- `ajjas_adapter.py`: adapter interface. No proprietary VRD hardware endpoints are invented.

Collections: orgs, users, farms, plots, tractors, devices, device_profiles, telemetry (unique `device_id+ts`), shifts, coverage_summaries, alerts, rentals, invoices, guest_links, commands (audit log), notification_prefs, sim_state.

## Hardware ingestion API
OpenAPI docs: `/docs` (tag *Hardware ingestion*).
```
POST /api/v1/telemetry/ingest
X-Device-API-Key: vrd_demo_key_AJJ-L4G-0004
{"device_id":"AJJ-L4G-0004","timestamp":"2026-12-06T09:30:00+05:30","latitude":18.4412,"longitude":74.1832,
 "speed_kmh":4.2,"heading":90,"gps_accuracy_m":2.1,"ignition_12v_status":true,"aux_voltage":12.9}
```
Batch format: `{"records":[...]}` (up to 500 buffered packets).
- Keys are per device and stored as SHA-256 hashes.
- The device must be assigned to a tractor in its own organisation.
- Timestamps must include a timezone. Packets more than 2 min in the future or older than 30 days are rejected.
- Duplicate packets return `duplicate`. Out-of-order packets are stored for history but do not override the latest state.
- Rate limit: 120 requests per minute per device.
- Fields the device profile marks unsupported are stored as `null`, so the system never invents SoC or motor data.

## Feature status
- **Implemented:** dashboard, live map, plots and geofences (drawing, GPS perimeter walk), playback and coverage, utilization reports and CSV export, rentals and invoices (review → finalize → PDF), WhatsApp share link, guest links (expiring and revocable), alerts centre, device manager and capability profiles, settings, EN/HI/MR translations, light/dark mode, offline cache and banner, WebSocket with polling fallback, tenant isolation, role enforcement on the backend.
- **Simulated:** telemetry for VRD-EV-001/002/003, scenario events, motor and implement status, traction SoC and charging, remote immobilization (restart inhibition only, with an audit log).
- **Pending:** official VRD hardware API adapter, FCM/SMS/WhatsApp providers, camera QR scanning (payload paste is supported), Punjabi/Tamil/Telugu translations.
- **Hardware-dependent:** verified motor run-hours, implement sensor, BMS/CAN SoC, tilt and vibration, audio monitoring, real immobilization (disabled until OEM approval and safety testing).

## Safety
Wired GPS trackers must use an OEM-approved, fused auxiliary power connection within the verified device input-voltage range. Never connect standard GPS trackers directly to high-voltage traction batteries.

## Map imagery licensing
Esri World Imagery is used with attribution. Tiles are not cached offline because the provider terms do not permit it. OpenStreetMap is the fallback street map; follow the OSM tile usage policy and use your own tile provider for production volumes.

## Stage 2 – Android, push alerts, sustainability

### Android configuration (`frontend/app.json`)
- App name **VRD.ai**, package/bundle `com.vrdmotors.agriev`, version 1.0.0, versionCode 1, scheme `vrdmotors`
- Icon, adaptive icon (foreground + #1B5E20 background), splash, and monochrome notification icon are in `assets/images/`. The bundled alarm sound is `assets/sounds/vrd_alarm.wav`.
- Permissions: fine/coarse foreground location, camera (QR onboarding), POST_NOTIFICATIONS, VIBRATE and network. Microphone and background location are explicitly blocked.
- **eas.json and build profiles are managed by the Emergent platform** (not stored in this repo). Build an installable APK/AAB with **Publish → Deploy → Generate build**. Signing keys are EAS-managed and never stored in source. Production builds should set `APP_ENV=production` (this disables demo login) and use the deployed HTTPS backend URL.

### Push notifications (Emergent-managed relay → FCM v1 / APNs)
- Channels: `critical_theft_alerts` (MAX importance, vibration, `vrd_alarm.wav`) for geofence breach, wire-cut, tow, vibration, tilt and SOS. `operational_updates` (default importance) for overspeed, shifts, charging complete, low SoC and offline.
- Backend: `push.py`, called once per new (already deduplicated) alert. Recipients are owners plus operators assigned to that tractor, filtered by notification prefs and active registrations. Every send is logged in `push_logs`. While `EMERGENT_PUSH_KEY=placeholder`, sends are logged as `mock_logged`. Simulator alerts are titled `[TEST · SIMULATED]`.
- Endpoints: `POST /api/register-push` (authenticated; stores metadata and a token hash only), `POST /api/unregister-push` (called on logout), `GET /api/push-logs`.
- Tapping a notification opens `/(tabs)/map?id=<tractor>&alert=<alert>` (works for both warm and cold start). Sign-in is enforced first, then the tractor and alert are fetched through tenant-scoped APIs. Another tenant gets a 404.

### Firebase setup
1. In the Firebase console, create or select a project and add an Android app with package `com.vrdmotors.agriev`.
2. Download `google-services.json`, place it at `frontend/google-services.json`, and add `"googleServicesFile": "./google-services.json"` under `expo.android` in app.json. This was left out on purpose so builds don't fail before the file exists.
3. Publish → Deploy → Generate the Android build. When the build asks for the **Google service account JSON** (FCM v1), upload it. That credential stays on the server and is never in the app.
4. Install the APK, sign in, and allow notifications. This registers the device.
5. As the owner, open Simulator → **Simulate geofence breach**. A `[TEST · SIMULATED]` critical alert should arrive.
6. Repeat with the app in the background and with the phone locked. Delivery is not guaranteed if the app was force-stopped or Do Not Disturb blocks the channel.

### Sustainability (`backend/sustain.py`)
- Diesel litres avoided = working hours × L/h
- Fuel savings = (litres × ₹/L) − (EV kWh × ₹/kWh)
- CO₂ (t) = litres × kg/L ÷ 1000. This is avoided diesel **tailpipe** emissions, not lifecycle savings.
- Defaults (editable in Settings, with tractor overrides): 3 L/h, ₹90/L, 2.68 kg/L, 5 kWh/h, ₹9/kWh
- Assumptions are versioned with `effective_from`. Each day uses the values in effect on that day, so a change applies from today and past reports don't change.
- Values come from estimated working hours. Simulator data is labelled SIMULATED. Days with no telemetry show Not Available.

### Data housekeeping
VRD-EV-004 was a temporary ingestion test tractor. It is archived (`archived: true`), not deleted, and hidden from fleet views. Its device key still accepts test packets.
