# NammaAuto Shivamogga

**Integrated Prepaid Auto-Rickshaw Booking, Verified Driver & Vehicle Management, and Standardized Fare Web Application**

*Built for **Problem Statement 6 (PS 6)** — PES Trust Hackathon, Shivamogga (29–30 December 2026)*  
*Domain Partner Context: Shivamogga Traffic Police • Civic Mobility & Passenger Safety*  
*Repository:* [https://github.com/amar5395/nammaauto-shivamogga](https://github.com/amar5395/nammaauto-shivamogga) • *Presentation Deck:* `docs/shivamogga.pptx`

---

## Table of Contents
1. [Problem Statement & Solution Overview](#problem-statement--solution-overview)
2. [Key Features & 8 Core Modules](#key-features--8-core-modules)
3. [Quick Start (`./start.sh`)](#quick-start-startsh)
4. [Development Mode & VS Code Integration](#development-mode--vs-code-integration)
5. [Demo Accounts & Credentials](#demo-accounts--credentials)
6. [Automated Testing (`pytest`)](#automated-testing-pytest)
7. [Real Implementation vs. Simulated Integrations](#real-implementation-vs-simulated-integrations)
8. [Sample Data, Open-Source & AI Transparency Disclosure](#sample-data-open-source--ai-transparency-disclosure)
9. [Project Structure & Documentation](#project-structure--documentation)

---

## Problem Statement & Solution Overview

**NammaAuto Shivamogga** unites three stakeholders on a single real-time web platform:

| Stakeholder | Core Value |
| :--- | :--- |
| **Passengers / Citizens** | Pre-booking from authorized stands, transparent standardized fare calculation before riding, QR driver/vehicle verification, downloadable PDF receipts, and grievance tracking with evidence upload. |
| **Auto Drivers** | Digital registration & renewal tracking, online/offline stand availability, real-time trip request dispatch, printable QR ID Card & Vehicle Sticker, and earnings/compliance tracking. |
| **Traffic Police & Admin** | Centralized KPI dashboard, driver/vehicle/permit approval workflows, versioned fare rule management, QR-linked digital 6-point inspections, violation logging, AI-assisted grievance triage, repeat-offender alerts (`>=2`), immutable audit trail, and PDF/CSV exports. |
| **Turbo Auto AI Copilot (All Screens)** | Animated auto-rickshaw floating assistant (`POST /api/bot/message`, `POST /api/bot/pay-and-ticket`) supporting **Write + Speak** (browser `SpeechRecognition` `en-IN` with live waveform & auto-send + optional `speechSynthesis` voice replies). Knows the entire website (all 21+ screens, 8 PS 6 modules, demo accounts, QR privacy, fare math, smart matching & honest disclosures) and executes real actions across all roles: **Passengers/Public** (instant booking → respective-passenger simulated online payment → digital prepaid ticket + QR PDF, fare chart, cancel trip, 1–5★ feedback, file/track grievance, QR verify, notifications, quick navigate), **Drivers** (online/offline toggle, accept/reject/start/complete trips, earnings/permit/QR, report issue, renew permit), **Traffic Police** (live KPIs, approve/suspend/reject drivers, acknowledge/resolve grievances, expiring/repeat alerts, PDF/CSV exports, audit logs), and **Admin** (activate/deactivate users, edit system settings). |

**Flagship Demo Flow:** *City Bus Stand → Kuvempu University (Shankaraghatta)* — one-click booking preset, transparent fare estimate, smart driver matching, QR verification (public vs. police view), live WebSocket trip lifecycle, downloadable ReportLab PDF receipt, rating, and grievance filing.

---

## Key Features & 8 Core Modules

1. **Public Portal & QR Verification** (`/`, `/verify`, `/verify/:token`) — Instant scan via camera (`html5-qrcode`), image upload, or manual token lookup. Shows **ACTIVE / EXPIRED / SUSPENDED / PENDING / UNAUTHORISED** badge with **zero PII in the QR payload**.
2. **Auth & Role-Based Access Control** (`/login`, `/register`, `/driver-register`) — Salted `scrypt` password hashing, HMAC-SHA256 JWT (HttpOnly cookie + Bearer header), and RBAC across `passenger`, `driver`, `police`, and `admin`.
3. **Authorized Auto Stand Locator** (`/stands`) — Interactive Leaflet map centered on Shivamogga (`13.9299, 75.5681`) with 12 authorized stands, 10 landmarks, prepaid indicators, operating hours, and live availability counts.
4. **Standardized Fare Engine** (`/fare-calculator`, `/police/fares`) — Authoritative server-side formula (minimum fare + per-km + waiting + luggage + prepaid fee + night surcharge) with historical version preservation and documented `1.28×` Haversine road-tortuosity factor.
5. **Prepaid Booking & Trip Lifecycle** (`/book`, `/trips`, `/driver/trips`) — Smart driver matching (proximity to pickup minus repeat-complaint penalty), real-time WebSocket updates on `/ws`, trip states (`requested` → `accepted` → `in_progress` → `completed`), feedback, and downloadable PDF receipt (`/api/trips/{id}/receipt.pdf`).
6. **Driver Operations & Printable QR Identity** (`/driver`, `/driver/qr`) — Availability toggle, incoming trip dispatch queue, expiry alerts, operational issue reporting, renewal requests, and printable Driver ID Card + Vehicle Sticker (`/api/qr/{token}.png`).
7. **Traffic Police Command Center** (`/police`, `/police/registrations`, `/police/permits`, `/police/inspections`, `/police/violations`, `/police/reports`) — Approval dossiers, permit countdowns (30-day expiry alerts), 6-point QR-linked inspections, violation enforcement, repeat-offender alerts (`>=2`), Recharts analytics, CSV & PDF report exports.
8. **Human-in-the-Loop Grievances & Admin Governance** (`/grievances`, `/police/grievances`, `/admin`) — Weighted keyword NLP complaint auto-categorizer (explicitly flagged for officer review before enforcement), unique `SMG-CMP-...` tracking, evidence uploads, user/role management, immutable append-only audit logs, and runtime settings.

---

## Quick Start (`./start.sh`)

> **Prerequisites:** Linux/macOS with Python 3.10+, Node.js 18+/npm, and the backend virtualenv at `backend/.venv`.

```bash
cd /home/amar/shivamogga-auto-portal
./start.sh
```

`start.sh` automatically:
1. Verifies `backend/.venv` exists
2. Builds the React/Vite production bundle into `frontend/dist/` if missing (pass `./start.sh --rebuild` to force a rebuild)
3. Activates the backend virtualenv and launches FastAPI + WebSocket + built SPA on **`http://127.0.0.1:8000`**

| Endpoint | URL |
| :--- | :--- |
| **Web Application (SPA)** | `http://127.0.0.1:8000` |
| **Interactive API Docs (Swagger)** | `http://127.0.0.1:8000/docs` |
| **Health Check** | `http://127.0.0.1:8000/api/health` |
| **WebSocket Live Events** | `ws://127.0.0.1:8000/ws` |

---

## Development Mode & VS Code Integration

### Manual Two-Terminal Dev Mode
```bash
# Terminal 1 — FastAPI Backend with hot reload (:8000)
cd /home/amar/shivamogga-auto-portal/backend
source .venv/bin/activate
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# Terminal 2 — Vite React Dev Server with /api & /ws proxy (:5173)
cd /home/amar/shivamogga-auto-portal/frontend
npm install   # first time only
npm run dev -- --host 127.0.0.1 --port 5173
```

### VS Code Tasks & Debug Configurations (`F5`)
Open `/home/amar/shivamogga-auto-portal` in VS Code to use the pre-configured files under `.vscode/`:
- **Launch (`F5`):**
  - `NammaAuto: FastAPI Backend (uvicorn :8000)`
  - `NammaAuto: Run Backend Tests (pytest)`
  - `NammaAuto: Full Stack (Build + Serve :8000)`
  - `NammaAuto: Dev Mode (Backend :8000 + Vite :5173)` (compound)
- **Tasks (`Ctrl+Shift+B` / Tasks: Run Task):**
  - `Start Full Stack (./start.sh)` *(default build task)*
  - `Backend: Start FastAPI (:8000)`
  - `Frontend: Dev Server (Vite :5173)`
  - `Frontend: Production Build`
  - `Backend: Run Pytest Suite`

---

## Demo Accounts & Credentials

> **Password for all seeded demo accounts:** `Demo@1234`  
> *These are synthetic demonstration accounts created for hackathon evaluation — zero real citizen PII is included.*

| Role | Name | Email | Vehicle / Badge | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Passenger** | Ananya Rao | `passenger@shivamogga.demo` | — | Active |
| **Driver (Active)** | Ramesh Gowda | `driver1@shivamogga.demo` | `KA-14-A-4821` (City Bus Stand) | Active / Online |
| **Driver (Active)** | Suresh Naik | `driver2@shivamogga.demo` | `KA-14-B-2190` (Railway Station) | Active / Online |
| **Driver (Expiring Permit)** | Mahesh Shetty | `driver3@shivamogga.demo` | `KA-14-C-7732` (Kuvempu Univ. Gate) | Active / Offline |
| **Driver (Suspended)** | Kiran Kumar | `driver4@shivamogga.demo` | `KA-14-D-9045` | Suspended |
| **Driver (Pending)** | Prakash Hegde | `driver5@shivamogga.demo` | `KA-14-E-3318` | Pending Approval |
| **Traffic Police** | PSI Raghavendra M | `police@shivamogga.demo` | Badge: `SMG-TP-104` | Active |
| **System Admin** | ACP Kavitha Bhat | `admin@shivamogga.demo` | Badge: `SMG-ADM-01` | Active |

*(Quick-fill demo buttons are also provided on `/login` for fast judge walkthroughs.)*

---

## Automated Testing (`pytest`)

```bash
cd /home/amar/shivamogga-auto-portal/backend
PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 ./.venv/bin/pytest -v tests
```

> **Note:** `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` prevents system-level ROS Humble pytest plugins (if installed globally) from interfering with the isolated virtualenv test run.  
> **Verified Result:** `8 passed, 2 warnings in 1.57s`

Test coverage in `backend/tests/test_api.py` validates:
- Authentication, salted `scrypt` login, JWT cookie/Bearer extraction, and strict RBAC
- Standardized fare calculation (`1.28×` Haversine road factor, night surcharge, waiting, luggage, prepaid fee)
- Public QR verification PII masking vs. Police/Admin full dossier view & unknown-token handling
- Full trip lifecycle (`book` → `accept` → `start` → `complete` → PDF receipt → feedback)
- Grievance weighted-keyword auto-categorization and repeat-offender alert (`>=2`) trigger
- Historical fare version preservation on fare updates
- Inspection/violation recording with immutable audit trail entries
- CSV and ReportLab PDF report exports

---

## Real Implementation vs. Simulated Integrations

In compliance with PES Trust Hackathon honesty guidelines, here is the exact boundary between live implemented functionality and simulated external dependencies:

| Component | Status | Implementation Details |
| :--- | :--- | :--- |
| **Auth, RBAC, Salted scrypt + JWT** | **Real / Live** | Full backend enforcement via HttpOnly cookie & Bearer JWT across all endpoints. |
| **SQLite WAL Relational Database** | **Real / Live** | Persistent schema with foreign keys, indexes, and immutable audit log table. |
| **Prepaid Booking, Dispatch & Lifecycle** | **Real / Live** | Server-side authoritative fare calculation, smart driver scoring, and state machine. |
| **Real-Time WebSocket Events (`/ws`)** | **Real / Live** | Broadcasts bookings, trip status changes, grievances, inspections, violations, and fare updates. |
| **QR Generation & Verification** | **Real / Live** | `qrcode` PNG generation, opaque non-PII tokens, camera/image scanner via `html5-qrcode`. |
| **Digital Receipts & Compliance Reports** | **Real / Live** | Server-generated downloadable ReportLab PDFs and CSV exports. |
| **Safe Document Uploads** | **Real / Live** | Extension + 5 MB size check, UUID filenames stored outside public static directory. |
| **Complaint Auto-Categorizer** | **Real / Rule-Based NLP** | Deterministic weighted keyword classifier with explicit human-in-the-loop officer review notice. |
| **Distance / Route Estimation** | **Approximated** | Haversine great-circle × `1.28` configurable road tortuosity factor (no paid routing API). |
| **SMS / WhatsApp Notifications** | **Simulated** | Delivered as in-app persistent notifications + WebSocket alerts instead of telecom SMS/WA gateways. |
| **UPI / Card Payment Gateway** | **Simulated** | Prepaid booking records authoritative fare & digital receipt without live Razorpay/UPI settlement. |
| **Live Vehicle GPS Telemetry** | **Simulated** | Stand coordinates and manual driver availability stand/lat-lng updates replace hardware GPS trackers. |
| **Vahan / Sarathi Govt. APIs** | **Simulated** | Licence, RC, permit, FC, and insurance checks run against local seeded records and officer uploads. |

---

## Sample Data, Open-Source & AI Transparency Disclosure

- **Sample Data Notice:** All driver names, `KA-14` registration plates, badge IDs, phone numbers, trips, grievances, inspections, and generated driver portrait avatars are **synthetic demonstration records** created solely for Shivamogga PS 6 evaluation. Stand coordinates correspond to public Shivamogga landmarks (e.g., City Bus Stand, Railway Station, Kuvempu University Shankaraghatta).
- **Open-Source Libraries Used:**
  - *Backend:* FastAPI, Uvicorn, Pydantic, Python-Multipart, `qrcode`, Pillow, ReportLab, Pytest, HTTPX, Python `sqlite3` & `hashlib.scrypt`.
  - *Frontend:* React 18, React Router, Vite, Tailwind CSS, Lucide React, Leaflet & React-Leaflet (OpenStreetMap tiles), Recharts, `html5-qrcode`, `clsx`, `tailwind-merge`.
  - *Documentation & Deck:* `python-pptx`, ReportLab, LibreOffice (`soffice`), `pdftoppm`.
- **AI Assistance Disclosure:** AI coding assistants were used to accelerate boilerplate scaffolding, UI polish, documentation drafting, test generation, and slide deck formatting under human review and verification. The application's complaint categorizer uses deterministic, transparent weighted keywords (zero black-box external LLM calls at runtime) and explicitly requires Traffic Police officer review before any enforcement action.

---

## Project Structure & Documentation

```text
shivamogga-auto-portal/
├── start.sh                    # One-command build + serve launcher (:8000)
├── .vscode/                    # VS Code settings, launch (F5), and tasks
├── docs/
│   ├── API_CONTRACT.md         # Shared REST + WebSocket API & design contract
│   ├── ARCHITECTURE.md         # Layered architecture, schema, security & trade-offs
│   └── shivamogga.pptx         # Editable 16:9 hackathon presentation deck
├── backend/
│   ├── app/                    # FastAPI app, SQLite DB, security, services, WS, seed
│   ├── tests/test_api.py       # Automated pytest integration test suite
│   └── uploads/                # Non-public UUID-named uploads & sample avatars
└── frontend/
    ├── src/lib/                # API client, AuthProvider, WebSocket hook, toast, formatters
    ├── src/components/         # Layout, StandMap, QrScannerModal, PrintableQrCard, etc.
    └── src/pages/              # Public, Passenger, Driver, Police & Admin screens
```

- See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for architecture diagrams, database design, security model, fare & matching formulas, and trade-off analysis.
- See [docs/API_CONTRACT.md](docs/API_CONTRACT.md) for the complete endpoint specification.
- Presentation Deck: `docs/shivamogga.pptx` and `/home/amar/Downloads/shivamogga.pdf`.
