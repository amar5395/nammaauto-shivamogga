# NammaAuto Shivamogga — Architecture & Technical Design

**Problem Statement 6 (PS 6)** • PES Trust Hackathon, Shivamogga (29–30 December 2026)  
**Target Domain:** Integrated Prepaid Auto-Rickshaw Booking, Verified Driver & Vehicle Management, and Standardized Fare Web Application

---

## 1. High-Level System Architecture

NammaAuto Shivamogga uses a clean, single-host layered architecture that serves the React SPA, REST API, and real-time WebSocket stream from one FastAPI origin (`http://127.0.0.1:8000`), avoiding CORS friction in production builds while supporting hot-reload proxying in Vite dev mode (`http://127.0.0.1:5173`).

```mermaid
flowchart TB
    subgraph Client["Presentation Layer (React 18 + Vite + Tailwind CSS)"]
        PUB["Public & QR Verify<br/>(/, /verify, /login)"]
        PAX["Passenger Portal<br/>(/passenger, /stands, /book, /trips, /grievances)"]
        DRV["Driver Portal<br/>(/driver, /driver/trips, /driver/qr)"]
        POL["Traffic Police & Admin<br/>(/police/*, /admin)"]
        MAP["Leaflet + OpenStreetMap<br/>& html5-qrcode & Recharts"]
    end

    subgraph API["Application Layer (FastAPI + Uvicorn)"]
        AUTH["Auth & RBAC<br/>(scrypt + HMAC-SHA256 JWT)"]
        REST["REST Endpoints<br/>(/api/auth, /stands, /fares,<br/>/bookings, /verify, /grievances, /police)"]
        WS["WebSocket Hub<br/>(WS /ws Live Broadcasts)"]
        SVC["Domain Services<br/>(Fare Engine, Smart Match,<br/>Keyword NLP, Expiry Alerts)"]
    end

    subgraph Data["Persistence & Document Layer"]
        DB["SQLite 3 (WAL Mode + FKs)<br/>19 Relational Tables"]
        FS["Private Uploads Store<br/>(UUID names, max 5MB)"]
        QR["QR PNG Engine<br/>(qrcode + Pillow, Zero PII)"]
        PDF["Document Generator<br/>(ReportLab PDF & CSV)"]
    end

    Client <-->|"HTTP/JSON + Multipart<br/>(HttpOnly Cookie / Bearer)"| REST
    Client <-->|"Real-Time Events"| WS
    REST --> AUTH
    REST --> SVC
    SVC --> DB
    SVC --> FS
    SVC --> QR
    SVC --> PDF
    REST --> WS
```

---

## 2. Database Design Highlights (SQLite WAL)

SQLite runs with **`PRAGMA journal_mode=WAL`** and **`PRAGMA foreign_keys=ON`** for safe concurrent reads/writes and referential integrity across 19 tables:

| Domain | Tables | Key Relationships & Guarantees |
| :--- | :--- | :--- |
| **Identity & RBAC** | `users`, `drivers`, `vehicles` | One-to-one user↔driver link; vehicle linked to owner driver & home stand; unique opaque `qr_token` per driver and vehicle. |
| **Geography** | `auto_stands`, `landmarks` | 12 authorized Shivamogga stands (prepaid flags, capacity, hours, lat/lng) + 10 key landmarks for pickup/drop selection. |
| **Compliance & Docs** | `permits`, `documents`, `renewal_requests`, `operational_issues` | Tracks licence/permit/FC/insurance validity dates for 30-day expiry countdowns; uploaded files store UUID paths outside static dir. |
| **Fares & Trips** | `fare_rules`, `trips`, `feedback` | `fare_rules` is versioned (publishing a new rule deactivates the old without mutating history); every `trip` snapshots its exact fare calculation. |
| **Enforcement** | `inspections`, `violations` | 6-point digital inspection checklist linked to QR verification; violations track fine ₹, enforcement action, and resolution status. |
| **Safety & Grievances** | `grievances`, `grievance_events` | Auto-categorized complaints with unique `SMG-CMP-...` reference, timeline events, evidence attachments, and repeat-offender counts (`>=2`). |
| **Governance** | `notifications`, `audit_logs`, `settings` | Role/user alerts; **append-only `audit_logs`** capturing approvals, fare revisions, inspections, violations, and grievance actions; runtime config table. |

---

## 3. Security & Privacy Architecture

1. **Password Hashing:** Salted `scrypt` via Python's standard `hashlib.scrypt` with constant-time verification (`hmac.compare_digest`). No plaintext passwords or weak hashes.
2. **Session & Auth:** HMAC-SHA256 signed JWT issued both in an **`HttpOnly` cookie** (`nammaauto_token`) and JSON `access_token` (`Authorization: Bearer`) for flexible web/API usage. Signing secret loads from environment or a persisted local secret file (`backend/.jwt_secret`, gitignored).
3. **Strict RBAC Enforcement:** FastAPI dependencies (`get_current_user`, `require_roles`, `optional_user`) isolate Passenger, Driver, Traffic Police, and Admin routes server-side.
4. **Zero-PII Opaque QR Codes:**
   - QR code PNG (`/api/qr/{token}.png`) encodes **only** the public verification path/URL containing a random opaque token (`/verify/{token}`).
   - **Public verification (`GET /api/verify/{token}`):** Masks phone and licence numbers; shows driver name, stylized photo, vehicle number, stand, permit status badge (`ACTIVE` / `EXPIRED` / `SUSPENDED` / `PENDING` / `UNAUTHORISED`), rating, and total trips.
   - **Police/Admin view (`GET /api/verify/{token}/details`):** Unlocks unmasked licence, phone, address, uploaded documents, inspections, violations, and recent complaints strictly for authorized officers.
5. **Safe File Uploads:** Allowed extensions strictly limited to `jpg`, `jpeg`, `png`, `webp`, and `pdf` (max 5 MB). Saved outside the public static directory with UUID filenames and served through authenticated owner/police/admin endpoints (except safe public driver portraits).
6. **Immutable Audit Trail:** Every administrative decision (approve/reject/suspend driver, fare rule publication, inspection, violation, grievance resolution) appends an immutable row to `audit_logs` with actor, role, timestamp, action, entity, and details.

---

## 4. Standardized Fare Engine & Smart Logic

### Distance Estimation
Because no paid routing API is used in this offline-friendly prototype, trip distance is computed via **Haversine great-circle distance** multiplied by a configurable **road tortuosity factor (`1.28×`)**, configurable by Admin under `/admin`:

```text
straight_line_km = haversine(pickup_lat, pickup_lng, drop_lat, drop_lng)
distance_km      = round(straight_line_km × 1.28, 2)
est_duration_min = estimate based on Shivamogga average auto speed
```

### Authoritative Server-Side Fare Formula
All fares are calculated exclusively on the backend and snapshotted onto each trip:

```text
extra_km        = max(0, distance_km - base_distance_km)
distance_charge = extra_km × per_km_rate
waiting_charge  = wait_minutes × waiting_per_min
luggage_charge  = luggage_count × luggage_fee
subtotal        = minimum_fare + distance_charge + waiting_charge + luggage_charge + prepaid_fee
night_surcharge = subtotal × (night_surcharge_pct / 100)   [if night window or night toggle]
total_fare      = round(subtotal + night_surcharge, 2)
```

*(Publishing a new fare rule marks the previous rule inactive while preserving complete historical auditability and never altering past trip receipts.)*

### Smart Driver Matching Engine
When a passenger books a prepaid trip, eligible drivers (`status = active`, `is_online = true`, valid/non-expired permit) are ranked server-side by proximity to the pickup stand/coordinates minus a complaint penalty weighted by recent grievances, ensuring safer and closer drivers receive priority dispatch. If a driver rejects a request, the backend attempts automatic reassignment to the next eligible driver.

### Human-in-the-Loop Grievance Auto-Categorizer
`POST /api/grievances/classify` runs a **deterministic, weighted keyword NLP scorer** across categories (`overcharging`, `refusal_of_service`, `misconduct`, `unsafe_driving`, `permit_mismatch`, `suspicious_activity`, `other`). It returns:
- Suggested `category` & `severity`
- `confidence` score & exact `matched_keywords`
- Explicit disclaimer: *"AI-assisted suggestion — officer reviews before enforcement"*

No black-box LLM makes enforcement decisions. Drivers/vehicles accumulating `>= 2` complaints trigger an automatic **repeat-offender alert** on the Police Dashboard and Grievance Queue.

---

## 5. Key Design Decisions & Trade-offs

| Decision | Chosen Option | Alternative Considered | Rationale & Trade-off |
| :--- | :--- | :--- | :--- |
| **Database** | SQLite (WAL mode) | PostgreSQL | Zero-setup local hackathon reliability & portability. Trade-off: lower multi-writer concurrency; migration path to PostgreSQL for city-wide production. |
| **Backend Framework** | FastAPI (Python) | Node.js / Express | Native Pydantic validation, auto Swagger docs, built-in WebSockets, easy ReportLab/QR/NLP integration. |
| **QR Payload** | Opaque server token | Embedded driver JSON | Zero PII leakage, instant server-side revocation (suspended auto turns crimson immediately on scan). Trade-off: requires server connectivity. |
| **Distance API** | Haversine × `1.28` | Google Maps / Mapbox API | Zero API key costs, works offline/reliably during demos, transparent configurable factor. Trade-off: approximate vs. turn-by-turn road routing (OSRM planned for production). |
| **Complaint Triage** | Deterministic weighted NLP | External LLM API | Explainable matched keywords, zero hallucination risk, instant local response, zero API cost/privacy leak. Trade-off: simpler nuance detection than fine-tuned models. |
| **Frontend Mapping** | Leaflet + OpenStreetMap | Google Maps JS SDK | Free, open-source, lightweight, crisp custom SVG markers for Shivamogga stands. |

---

## 6. Deployment Roadmap

1. **Phase 1 — Hackathon Prototype (Current):** Single-host FastAPI + SQLite WAL + React SPA (`./start.sh`), seeded synthetic `KA-14` data, full end-to-end flows with verified pytest suite.
2. **Phase 2 — Shivamogga Pilot:** Prepaid kiosk deployment at City Bus Stand & Railway Station; real RTO-verified driver onboarding; printed tamper-evident QR stickers; Police tablet inspection workflow.
3. **Phase 3 — City-Wide Production:** PostgreSQL + Redis pub/sub, self-hosted OSRM road routing, SMS/WhatsApp OTP & trip alerts (MSG91/Twilio), UPI prepaid settlement (Razorpay/BharatQR), hardware GPS feed integration, and Vahan/Sarathi government API verification.

---

## 7. Real vs. Simulated Integrations

| Capability | Status | Notes |
| :--- | :--- | :--- |
| Auth, RBAC, JWT, scrypt | **Real** | Server-side enforcement on all protected APIs |
| SQLite WAL + Audit Logs | **Real** | Persistent relational DB with FK constraints |
| Fare Engine & Smart Dispatch | **Real** | Server-authoritative math + version history |
| WebSocket Live Feed (`/ws`) | **Real** | Live updates across Passenger, Driver & Police |
| QR PNG & Camera/File Scanner | **Real** | Opaque tokens, zero PII, `html5-qrcode` |
| ReportLab PDF Receipts & Reports | **Real** | Generated server-side on demand + CSV exports |
| Weighted NLP Auto-Categorizer | **Real** | Deterministic keyword engine + officer review |
| Road Distance Calculation | **Approximated** | Haversine × `1.28` configurable tortuosity factor |
| SMS / WhatsApp Gateways | **Simulated** | In-app notifications + WebSocket push |
| UPI / Card Payment Gateway | **Simulated** | Recorded prepaid fare receipt without live settlement |
| Hardware GPS Telemetry | **Simulated** | Stand-based coordinates & manual toggle updates |
| Vahan / Sarathi Govt APIs | **Simulated** | Local permit/RC records + uploaded documents |

---

## 8. Setup, Run & Disclosure

- **Launch:** `./start.sh` → `http://127.0.0.1:8000` (Swagger: `/docs`)
- **Tests:** `cd backend && PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 ./.venv/bin/pytest -v tests` *(verified: 8/8 passing in 1.57s)*
- **Demo Accounts:** See [README.md](../README.md#demo-accounts--credentials) (password: `Demo@1234`, synthetic data only).
- **AI & Open-Source Disclosure:** Built with open-source libraries (FastAPI, React, Vite, Tailwind, Leaflet, Recharts, `html5-qrcode`, `qrcode`, ReportLab, `python-pptx`). AI coding assistants were used to accelerate scaffolding, UI refinement, documentation, tests, and slide preparation under human review; runtime complaint classification is deterministic and human-in-the-loop.
