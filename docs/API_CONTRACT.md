# NammaAuto Shivamogga — Shared API & Design Contract

**Project Root:** `/home/amar/shivamogga-auto-portal`  
**Backend Base URL:** `http://127.0.0.1:8000` (FastAPI serves `/api/*`, `/ws`, and built frontend SPA from `frontend/dist/`)  
**Frontend Dev URL:** `http://127.0.0.1:5173` (Vite proxies `/api` and `/ws` to `http://127.0.0.1:8000`)

## Brand & Design Tokens
- **App Name:** `NammaAuto Shivamogga` (Subtitle: `Shivamogga Traffic Police • Prepaid Auto & Passenger Safety Portal`)
- **Palette:** Civic Navy `#0f2942` (primary police/authority brand), Auto Amber `#f59e0b` (accent/rickshaw CTA), Emerald `#059669` (verified/active), Crimson `#dc2626` (suspended/expired/alert), Surface Slate `#f8fafc`, Card White `#ffffff`, Text Slate `#0f172a`
- **Role-based Navigation:**
  - Public: `/`, `/login`, `/register`, `/driver-register`, `/verify`, `/verify/:token`
  - Passenger: `/passenger`, `/stands`, `/book`, `/fare-calculator`, `/trips`, `/grievances`
  - Driver: `/driver`, `/driver/trips`, `/driver/qr`
  - Traffic Police: `/police`, `/police/registrations`, `/police/permits`, `/police/fares`, `/police/inspections`, `/police/violations`, `/police/grievances`, `/police/reports`
  - Admin (also accessible by police admin): `/admin`

## Demo Seed Accounts (Password for all: `Demo@1234`)
*(Clearly marked as sample demonstration accounts — never real citizen PII)*
- **Passenger:** `passenger@shivamogga.demo` (`role: passenger`, Name: `Ananya Rao`)
- **Driver (Active):** `driver1@shivamogga.demo` (`role: driver`, Name: `Ramesh Gowda`, Auto: `KA-14-A-4821`, Stand: City Bus Stand, Status: `active`, Online: `true`)
- **Driver (Active):** `driver2@shivamogga.demo` (`role: driver`, Name: `Suresh Naik`, Auto: `KA-14-B-2190`, Stand: Railway Station, Status: `active`, Online: `true`)
- **Driver (Expiring Permit):** `driver3@shivamogga.demo` (`role: driver`, Name: `Mahesh Shetty`, Auto: `KA-14-C-7732`, Stand: Kuvempu University Gate, Status: `active`, Online: `false`)
- **Driver (Suspended - Demo):** `driver4@shivamogga.demo` (`role: driver`, Name: `Kiran Kumar`, Auto: `KA-14-D-9045`, Status: `suspended`, Online: `false`)
- **Driver (Pending Approval):** `driver5@shivamogga.demo` (`role: driver`, Name: `Prakash Hegde`, Auto: `KA-14-E-3318`, Status: `pending`)
- **Traffic Police Officer:** `police@shivamogga.demo` (`role: police`, Name: `PSI Raghavendra M`, Badge: `SMG-TP-104`)
- **System Administrator:** `admin@shivamogga.demo` (`role: admin`, Name: `ACP Kavitha Bhat`, Badge: `SMG-ADM-01`)

## Enums
- `role`: `passenger` | `driver` | `police` | `admin`
- `registration_status`: `pending` | `active` | `suspended` | `expired` | `rejected`
- `permit_status`: `active` | `expiring_soon` | `expired` | `suspended`
- `trip_status`: `requested` | `accepted` | `arrived` | `in_progress` | `completed` | `cancelled` | `rejected`
- `grievance_category`: `overcharging` | `refusal_of_service` | `misconduct` | `unsafe_driving` | `permit_mismatch` | `suspicious_activity` | `other`
- `grievance_status`: `submitted` | `acknowledged` | `under_investigation` | `resolved` | `dismissed`
- `severity`: `low` | `medium` | `high` | `critical`

## Auth & Session
- `POST /api/auth/register` — passenger self-registration `{full_name, email, phone, password}` -> `{access_token, user}` (also sets HttpOnly cookie `nammaauto_token`)
- `POST /api/auth/register-driver` — multipart OR JSON driver+vehicle registration `{full_name, email, phone, password, address, license_number, license_expiry, emergency_contact, vehicle_reg_number, vehicle_type, chassis_no, fuel_type, seating_capacity, permit_number, permit_expiry, insurance_expiry, fc_expiry, home_stand_id}` -> `{access_token, user, driver, vehicle}` (status=`pending`)
- `POST /api/auth/login` — `{email, password}` -> `{access_token, user, driver?, vehicle?}`
- `POST /api/auth/logout` — clears cookie
- `GET /api/auth/me` — returns current `{user, driver?, vehicle?}`
- `GET /api/auth/demo-accounts` — public list of demo credentials (emails + roles + note, never hashes)

## Public & Reference Data
- `GET /api/health` — `{status: "ok", db: "sqlite", version, active_fare_version}`
- `GET /api/stands` — list of Shivamogga authorized auto stands `{id, code, name, area, address, lat, lng, capacity, is_prepaid, operating_hours, available_autos}`
- `GET /api/stands/landmarks` — combined list of stands & popular Shivamogga landmarks for pickup/destination dropdowns `{id, name, area, lat, lng, type: "stand"|"landmark"}`
- `GET /api/fares/current` — active standardized fare rule `{id, version, label, minimum_fare, base_distance_km, per_km_rate, night_surcharge_pct, night_start_hour, night_end_hour, waiting_per_min, luggage_fee, prepaid_fee, effective_from, notes}`
- `GET /api/fares/history` — all fare rule versions (publicly readable for transparency)
- `POST /api/fares/calculate` — `{pickup_lat, pickup_lng, drop_lat, drop_lng, pickup_name?, drop_name?, wait_minutes?, luggage_count?, is_night?}` -> `{distance_km, straight_line_km, road_factor, est_duration_min, fare_rule_version, base_fare, extra_distance_km, distance_charge, waiting_charge, luggage_charge, prepaid_fee, night_surcharge, total_fare, is_night, estimation_method}`
- `GET /api/verify/{token}` — **PUBLIC QR verification** (NO sensitive PII: returns masked phone/licence, driver photo URL, name, driver_code, vehicle_reg_number, vehicle_type, fuel_type, home_stand_name, registration_status, permit_status, permit_expiry, verification_badge: `ACTIVE`|`EXPIRED`|`SUSPENDED`|`PENDING`|`UNAUTHORISED`, message, rating_avg, total_trips, active_since, qr_token). If token unknown -> `404` or `verification_badge: "UNAUTHORISED"`.
- `GET /api/verify/{token}/details` — **POLICE/ADMIN ONLY** full verification record (unmasked licence, phone, address, permit, documents, inspections, violations, recent complaints)
- `POST /api/verify/{token}/report-mismatch` — public/auth mismatch report `{reporter_name?, reporter_phone?, description, evidence_type?}` -> creates grievance with category `permit_mismatch`
- `GET /api/qr/{token}.png` — returns real PNG QR code image encoding the public verification URL/token (e.g. `http://127.0.0.1:8000/verify/{token}` or path)

## Documents & Uploads
- `POST /api/documents/upload` — authenticated multipart `{owner_type: "driver"|"vehicle"|"grievance", owner_id, doc_type, file}` (allowed: jpg/jpeg/png/webp/pdf, max 5MB; stored outside public static dir with UUID filename)
- `GET /api/documents/{doc_id}/file` — authenticated owner/police/admin download/view (for driver `photo` type, also served via public safe route `GET /api/public/driver-photo/{driver_code}` so QR verify shows driver portrait)
- `GET /api/documents` — list docs filtered by `owner_type`, `owner_id` (auth scoped)

## Bookings & Trips
- `POST /api/bookings` — (passenger) `{pickup_name, pickup_lat, pickup_lng, drop_name, drop_lat, drop_lng, stand_id?, wait_minutes?, luggage_count?, is_night?, preferred_driver_id?, notes?}` -> creates trip with `trip_ref` (`SMG-TRIP-...`), calculates authoritative fare server-side, runs smart driver matching (sorts active/online/valid-permit drivers near pickup minus complaint penalty), assigns best available driver or leaves `requested` for driver acceptance, broadcasts via WebSocket.
- `GET /api/trips` — role-scoped list (passenger: own, driver: assigned/available, police/admin: all with filters `status`, `stand_id`, `driver_id`, `search`)
- `GET /api/trips/{trip_id}` — full trip detail + fare snapshot + driver/vehicle summary + feedback
- `GET /api/trips/{trip_id}/receipt` — structured digital receipt JSON
- `GET /api/trips/{trip_id}/receipt.pdf` — real downloadable ReportLab PDF digital trip receipt
- `POST /api/trips/{trip_id}/accept` — (driver) accepts `requested` trip
- `POST /api/trips/{trip_id}/reject` — (driver) rejects `requested` trip `{reason?}` (auto-reassigns to next eligible driver if available)
- `POST /api/trips/{trip_id}/start` — (driver) `accepted`/`arrived` -> `in_progress`
- `POST /api/trips/{trip_id}/complete` — (driver) `in_progress` -> `completed` `{actual_wait_minutes?, notes?}` (locks final receipt)
- `POST /api/trips/{trip_id}/cancel` — (passenger/police) cancels unstarted trip `{reason?}`
- `POST /api/trips/{trip_id}/feedback` — (passenger, completed trip) `{rating: 1..5, comment?, fare_paid?, overcharged_flag?}` (if `overcharged_flag` is true, offers/creates grievance alert)

## Driver Operations
- `GET /api/driver/me` — driver profile, vehicle, permit status, QR tokens, alerts (expiring docs/permits), stats
- `PATCH /api/driver/availability` — `{is_online: bool, current_stand_id?: int, lat?: float, lng?: float}`
- `GET /api/driver/requests` — incoming `requested` & active trips for this driver
- `POST /api/driver/issues` — report operational issue `{issue_type, description, stand_id?}` (creates notification for Traffic Police)
- `POST /api/driver/renew-request` — request renewal of registration/permit `{notes?}`

## Grievances / Safety Complaints
- `POST /api/grievances/classify` — preview auto-categorizer `{description}` -> `{category, severity, confidence, matched_keywords, note: "AI-assisted suggestion — officer reviews before enforcement"}`
- `POST /api/grievances` — (passenger/public with optional auth) multipart OR JSON `{trip_id?, driver_id?, vehicle_id?, driver_code?, vehicle_reg_number?, category?, description, reporter_name?, reporter_phone?, charged_amount?, expected_amount?, incident_location?}` -> auto-categorizes if omitted/auto, generates `complaint_ref` (`SMG-CMP-...`), checks repeat complaints for driver/vehicle, notifies police via WebSocket
- `GET /api/grievances` — role-scoped (passenger: own; police/admin: all with filters `status`, `category`, `severity`, `driver_id`, `search`)
- `GET /api/grievances/track/{complaint_ref}` — public/passenger status tracker by complaint reference number (privacy-safe)
- `GET /api/grievances/{id}` — detail + timeline + evidence docs (owner or police/admin)
- `PATCH /api/grievances/{id}` — (police/admin) `{status, assigned_officer_id?, officer_notes?, resolution_summary?, category?}` (logs audit trail + notifies reporter)

## Traffic Police & Admin Operations
- `GET /api/police/dashboard` — centralized KPIs: totals (drivers, verified/active/pending/suspended, vehicles, online drivers, bookings, completed trips, total/avg fare, pending/resolved complaints), expiring permits (30 days), repeat complaint offenders (`>=2`), stand-wise stats, recent audit/activity feed
- `GET /api/police/drivers` — list all drivers + linked vehicle + permit + complaint count + trip count (filters: `status`, `search`, `stand_id`)
- `GET /api/police/drivers/{id}` — full driver dossier (docs, permits, trips, inspections, violations, grievances)
- `POST /api/police/drivers/{id}/status` — `{status: active|suspended|expired|rejected|pending, notes}` (updates driver & vehicle status, generates audit trail, notifies driver)
- `POST /api/police/drivers/{id}/renew` — `{license_expiry?, permit_expiry?, insurance_expiry?, fc_expiry?, notes?}`
- `GET /api/police/vehicles` — list all vehicles + QR token + permit + compliance status
- `POST /api/police/vehicles` — police can register a vehicle directly
- `PATCH /api/police/vehicles/{id}` — update vehicle/permit details
- `GET /api/police/permits` — permit registry with expiry countdowns & `expiring_soon`/`expired` filter
- `POST /api/police/permits` — issue or renew permit `{vehicle_id, permit_number, permit_type, valid_from, valid_until, status, remarks}`
- `PATCH /api/police/permits/{id}` — update permit status/validity
- `POST /api/police/fares` — publish new standardized fare rule version `{label, minimum_fare, base_distance_km, per_km_rate, night_surcharge_pct, night_start_hour, night_end_hour, waiting_per_min, luggage_fee, prepaid_fee, notes}` (deactivates prior version, preserves history, audit logs)
- `GET /api/police/inspections` & `POST /api/police/inspections` — record digital inspection `{driver_id, vehicle_id, checklist: {meter_ok, docs_ok, qr_visible, uniform_ok, vehicle_condition_ok, fare_chart_displayed}, result: pass|warning|fail, remarks}`
- `GET /api/police/violations` & `POST /api/police/violations` & `PATCH /api/police/violations/{id}` — record & manage violations `{driver_id, vehicle_id, violation_type, fine_amount, location, description, enforcement_action, officer_remarks, status}`
- `GET /api/police/reports/summary` — rich analytics JSON (daily trips/revenue, category breakdown, stand utilization, driver ratings/complaints, compliance rates, demand hotspots)
- `GET /api/police/reports/export.csv?type=trips|drivers|complaints|violations|fares` — downloadable CSV report
- `GET /api/police/reports/export.pdf` — downloadable ReportLab PDF compliance & operations report
- `GET /api/notifications` & `POST /api/notifications/{id}/read` & `POST /api/notifications/read-all` — role/user-scoped alerts
- `GET /api/admin/users` & `PATCH /api/admin/users/{id}` — (admin) manage user roles/active state
- `GET /api/admin/audit-logs` — (police/admin) paginated immutable audit trail
- `GET /api/admin/settings` & `PATCH /api/admin/settings` — (admin) system configs (e.g. road tortuosity factor, repeat complaint threshold, permit warning days)

## WebSocket
- `WS /ws` — real-time JSON events: `{type: "booking_created"|"trip_updated"|"grievance_created"|"grievance_updated"|"driver_status"|"inspection_recorded"|"violation_recorded"|"fare_updated"|"notification", payload: {...}, ts}`
