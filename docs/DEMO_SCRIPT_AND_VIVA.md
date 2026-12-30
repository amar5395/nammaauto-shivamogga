# NammaAuto Shivamogga — 5-Minute Hackathon Demo Script & Viva Q&A Cheat Sheet

**Problem Statement:** PS 6 — Integrated Prepaid Auto-Rickshaw Booking, Verified Driver & Vehicle Management, Standardized Fare & Traffic Police Portal  
**Event:** PES Trust Hackathon, Shivamogga (29–30 December 2026)  
**Repository:** https://github.com/amar5395/nammaauto-shivamogga (`main` @ `74698c9`, CI Green)  
**Local URL:** `http://127.0.0.1:8000` • **LAN Mobile URL:** `http://<laptop-ip>:8000` • **Swagger API:** `/docs`

---

## Demo Accounts Quick Card (Shared Password: `Demo@1234`)
*(Fictional `KA-14` sample records — zero real citizen PII)*

| Role | Email | Key Demo Detail |
| :--- | :--- | :--- |
| **Passenger** | `passenger@shivamogga.demo` | `Ananya Rao` — Book, pay (simulated), PDF ticket, contest challan |
| **Driver (Active)** | `driver1@shivamogga.demo` | `Ramesh Gowda`, `KA-14-A-4821`, QR: `NMA-DRV-4821-ACT` |
| **Driver (Expiring Permit)** | `driver3@shivamogga.demo` | `Mahesh Shetty`, `KA-14-C-7732`, QR: `NMA-DRV-7732-EXP` |
| **Driver (Suspended / Repeat)** | `driver4@shivamogga.demo` | `Kiran Kumar`, `KA-14-D-9045`, QR: `NMA-DRV-9045-SUS` |
| **Driver (Pending Approval)** | `driver5@shivamogga.demo` | `Prakash Hegde`, `KA-14-E-3318`, QR: `NMA-DRV-3318-PND` |
| **Traffic Police Officer** | `police@shivamogga.demo` | `PSI Raghavendra M` (`SMG-TP-104`) — Reviews, challans, reports |
| **System Admin** | `admin@shivamogga.demo` | `ACP Kavitha Bhat` (`SMG-ADM-01`) — Settings, users, integrations |

**Sample Public e-Challan Lookups (`/challans`):** `KA-14-D-9045` (Issued), `KA-14-B-2190` (Contested — Sec. 133 different driver), `KA-14-C-7732` (Paid/Compounded).

---

## Part 1: 5-Minute Live Judge Demo Script

### `0:00 – 0:30` | Hook, Problem & Landing Page (`/`)
- **Open:** `http://127.0.0.1:8000`
- **Point at:** 3D auto-rickshaw hero (`Auto3DStage`), live tariff snapshot (`₹35` min / `1.5 km`, `₹16/km`, `+50%` night, `₹5` prepaid), and the **4-card Trust Strip** (`12 Stands • 10 km Max Limit • ₹35 Base Min • 0 PII QR`).
- **Say:** *"Passengers in Shivamogga face overcharging, unverified autos, and zero easy grievance path — while Traffic Police lack one central system. NammaAuto Shivamogga connects **Citizens, Auto Drivers, and Traffic Police** on one real full-stack web app — with real FastAPI logic, a 24-table relational database, WebSockets, QR verification, an AI copilot, and a legally defensible e-Challan workflow."*

### `0:30 – 1:20` | Standardized Fare Map & 10 km Limit (`/fare-calculator` → `/book`)
- **Click:** **Fare Chart** (`/fare-calculator`)
- **Show:**
  1. Default legal city ride: **City Bus Stand → JNNCE Campus Stand (`5.20 km`, `₹99` day / `₹146` night, `✓ Within 10 km Limit`)**.
  2. Real **Shivamogga road-following route** along Savalanga Road (via free OSRM, with offline dashed fallback).
  3. Tap **Swap Pickup ↔ Drop**, or click **Pick Drop on Map** and tap anywhere on Shivamogga.
  4. Manually select **Kuvempu University** to show the **`>10 km Limit • ₹500 Fine`** warning banner!
- **Click:** **Book This Route** → show typeable **`LocationAutocomplete`** (type `"gopi"`, picks real stand/landmark or live OpenStreetMap Shivamogga street!) — zero rigid dropdowns, no waiting-time clutter.
- **Say:** *"Our backend enforces the exact approved tariff rule and Shivamogga's **10 km single-trip auto limit** — warning citizens upfront before boarding."*

### `1:20 – 2:15` | Turbo — Write + Speak Auto Copilot (Bottom-Right Orb)
- **Show:** Point at the **glowing aurora-ring circular auto-rickshaw icon** (`Turbo`).
- **Double-click & hold** Turbo → drag it smoothly across the screen and drop it (*"Users can place Turbo anywhere without blocking the page, and it remembers its spot!"*).
- **Single-click** Turbo → open chat.
  1. Click **`Bus Stand → JNNCE (5.2 km • ₹99)`** (or tap the **Mic** icon and **speak** it!) → instant `Prepaid Trip Summary` (`3–6 ms` deterministic backend!) showing **`Paying as: <Passenger>`**!
  2. Complete **simulated online payment** → instant **Digital Prepaid Ticket (`TKT-SMG-...`)** with scannable **QR** & downloadable **PDF**!
  3. Ask a **Kannada question** (e.g., *"ಶಿವಮೊಗ್ಗದಲ್ಲಿ ಆಟೋ ಬಾಡಿಗೆ ಹೇಗೆ ಲೆಕ್ಕ ಹಾಕಲಾಗುತ್ತದೆ?"*) → live **Google Gemini (`gemini-3.1-flash-lite`)** replies fluently in Kannada with the **`Gemini AI`** sparkle badge!
- **Say:** *"Notice the hybrid AI architecture: booking, fares, and tickets run deterministically on our real backend in milliseconds — **zero hallucinated prices!** — while **Google Gemini** handles open-ended English & Kannada questions plus Licence/RC OCR."*

### `2:15 – 2:50` | Privacy-First QR Verification (`/verify/NMA-DRV-4821-ACT`)
- **Click:** **Verify QR** → **Active Driver (Ramesh)**.
- **Show:** Hologram-shimmer **VERIFIED & ACTIVE** badge, embossed yellow **`KA-14-A-4821`** plate, **masked** phone (`******2201`) & licence (`KA14*********821`).
- **Click:** **Unauthorised QR Test** → clear red **`UNAUTHORISED`** block!
- **Say:** *"We put **zero personal data inside the QR code** — only an opaque token URL (`/verify/NMA-DRV-4821-ACT`). Anyone scanning gets safe public verification; only logged-in Traffic Police see full licence, inspection & violation records."*

### `2:50 – 3:45` | Driver Ops + Police Command Center (`/driver` → `/police`)
- **Quick Login:** `driver1@shivamogga.demo` → show **Online/Offline toggle**, **`10 km` compliance strip**, live incoming ride requests (**Accept / Reject / Start / Complete**), and **Printable QR ID Card & Vehicle Sticker** (`/driver/qr`).
- **Quick Login:** `police@shivamogga.demo` → **`/police`** Command Center:
  - KPIs, **`>10 km` Over-Distance Enforcement** card, **Expiring Permits (30d)**, **Repeat Offenders (`>=2` complaints)**, Recharts charts, live WebSocket feed.
  - Mention: *"When a driver completes a **`>10 km`** trip, the backend logs an alert **and** queues a **`pending_officer_review`** e-Challan — **never** punishing blindly without officer verification!"*

### `3:45 – 4:30` | Legally Defensible e-Challan System (`/police/challans` → `/challans` → `/police/challan-compliance`)
- **On `/police/challans`:** open **`SMG-CHL-2601` / `SMG-CHL-2603`** → show **original evidence image**, click **`Verify SHA-256 Hash Now`** (*"Proves the evidence file on disk was never tampered with!"*), point at **AI ANPR low-confidence flag**, **Sec. 133 owner ≠ driver note**, **MV Act 1988 section dropdown**, and the **mandatory officer authority confirmation checkbox**!
- **On `/challans` (Public Citizen Portal):** search **`KA-14-D-9045`** (issued; pending detections are strictly hidden from public!) → show **Download Notice PDF** (with evidence thumbnail, SHA-256 & BSA 2023 Sec. 63 metadata) and **Contest / Submit Objection** modal (wrong plate, different driver, insufficient evidence, etc.)! Mention **Sec. 184 / 185 non-compoundable offences** cannot be paid directly — sent to court!
- **On `/police/challan-compliance`:** flash the **10-Stage Workflow**, **10 Safeguards**, **10-Point Pre-Launch Legal Clearance Checklist**, **MV Act 1988 table (Sec. 136A)**, and **append-only SHA-256 Chain-of-Custody Log**.

### `4:30 – 5:00` | Engineering Rigor, Cloud Backup & Honesty (`/admin`)
- **Quick Login:** `admin@shivamogga.demo` → **System Admin → `API Integrations`**.
- **Show:** **Google Gemini AI (`LIVE`)**, **Supabase Cloud (`LIVE`, private `nammaauto-backups` bucket w/ uploaded JSON snapshot)**, **Razorpay Test Mode (`Simulated Demo` — optional plug-in)**.
- **Close with:** *"14/14 automated pytest tests passing, green GitHub Actions CI, zero secrets in Git, clean React + FastAPI single-origin architecture — and we clearly disclose every simulated external system."*

---

## Part 2: Top 18 Judge Viva Questions & Crisp Answers

1. **What is the core problem you're solving?**
   Commuters in Shivamogga face overcharging, unverified autos, refusal of service, and no unified grievance system; Traffic Police lack centralized visibility over permits, fares, complaints, and legally defensible e-Challans.

2. **Why React + FastAPI + SQLite instead of Google Maps / Firebase / Next.js?**
   - **React + Vite + Tailwind:** fast, clean modular UI for 24 role-specific screens.
   - **FastAPI (Python):** Pydantic validation, auto Swagger `/docs`, native WebSockets, easy ReportLab PDFs & QR/SHA-256 logic, super fast (`3–6 ms`).
   - **SQLite WAL (local) → PostgreSQL (production):** zero-config, portable, supports real FKs/CHECKs/transactions locally; cleanly swappable to Supabase PostgreSQL for city-wide scale.

3. **How does your database work? Is data actually saved?**
   Yes — **24 normalized tables** in `backend/data/nammaauto.db` (WAL mode, `foreign_keys = ON`), plus **live cloud backup snapshots** uploaded to our private Supabase Storage bucket (`nammaauto-backups`). Refreshing or restarting keeps everything intact.

4. **Why didn't you use paid Google Maps or Razorpay live keys?**
   Zero billing/leak risk during development & demos, no rate-limit surprises. We use free **OpenStreetMap + OSRM + Nominatim** with offline fallbacks, **Google Gemini (`gemini-3.1-flash-lite`)** for real multilingual AI & OCR, and **Supabase** for cloud backups. **Razorpay Test Mode** is already wired with **real HMAC-SHA256 signature verification** — ready to activate with test keys anytime.

5. **Are any API keys exposed in your GitHub repository?**
   **Zero.** Full-history Git scan verified no `.env`, `.jwt_secret`, or `.db` files were ever committed. Secrets live only in gitignored `backend/.env` (`chmod 600`), and the local Admin key-setup endpoint strictly blocks remote IPs (`403` outside `127.0.0.1`).

6. **How does QR verification protect driver privacy?**
   The QR code encodes **only an opaque token URL** (`/verify/NMA-DRV-4821-ACT`) — **never** phone numbers, Aadhaar, or licence numbers. Public scans return masked data (`******2201`, `KA14*********821`) and photo/permit status; only authenticated Traffic Police see full dossiers.

7. **How is the fare calculated? What about night charges & distance accuracy?**
   Standardized server-side formula: `min_fare` (for first `1.5 km`) + `extra_km × per_km_rate` + `luggage_fee` + `prepaid_fee` + optional `night_surcharge` (`+50%`, 22:00–05:00). Distance uses **Haversine × `1.28` Shivamogga road-tortuosity factor** (e.g., CBS → JNNCE estimates `5.20 km` vs. OSRM's real road `5.47 km`), while the map draws the real OSRM road path. Fare rules are **versioned** — old rules stay preserved!

8. **Why warn instead of hard-blocking `>10 km` bookings?**
   In a real city system, a passenger or officer still needs visibility into *attempted* or *actual* over-distance rides for enforcement and demo purposes. So we warn prominently everywhere upfront (`>10 km Limit • ₹500 Fine`), and when a trip **completes** beyond 10 km, the backend automatically logs an open violation **and** queues a **`pending_officer_review`** e-Challan.

9. **Can your AI chatbot (Turbo) hallucinate a wrong fare or fake booking?**
   **No.** Turbo uses a **hybrid architecture**: all tasks (booking, fares, tickets, QR verify, cancel, rate, driver/police/admin actions) execute via our **deterministic rule-based engine** calling real SQLite APIs (`3–6 ms`). **Google Gemini** is called *only* for open-ended / Kannada fallback Q&A and Licence/RC OCR — with a strict grounded system prompt that forbids fabricating bookings, payments, or court orders.

10. **What does Indian law say about online traffic challans?**
    Online challans are **not** automatically illegal. Electronic enforcement is governed primarily by **Motor Vehicles Act, 1988 — Section 136A** (electronic monitoring & enforcement) and **CMVR 1989 — Rule 167** (introduced via MoRTH **G.S.R. 575(E), 11 Aug 2021**), plus **Bharatiya Sakshya Adhiniyam, 2023 — Section 63** for electronic evidence records.

11. **Is there a universal court order listing "unopposed e-Challan rules"?**
    **No** — and we explicitly do **not** fabricate one. Courts invalidate specific challans when they violate statutory rules or fairness (wrong plate, missing proof, no notice, wrong person penalised, unauthorised issuing body, or no right to contest). We link directly to official sources (India Code, MoRTH, Supreme Court, Karnataka High Court, Parivahan).

12. **What happens if an ANPR camera misreads `KA-14-4821` as `KA-14-4881`?**
    Every detection enters **`pending_officer_review`** — **never** auto-issued! Low-confidence AI flags alert the officer to verify the original photo side-by-side with vehicle records before approving, or reject with a mandatory reason.

13. **What if the vehicle owner wasn't the person driving?**
    We include an explicit **MV Act Section 133** liability note (*owner ≠ driver automatically*) and let citizens contest with reason **`Different Driver`** so the competent authority investigates properly instead of blindly penalising ownership.

14. **How do you prove e-Challan evidence wasn't modified or tampered with?**
    On upload, we compute a real **`SHA-256` hash** of the exact file bytes on disk and store it with device ID, timestamp, and BSA 2023 Sec. 63 metadata. Clicking **`Verify SHA-256 Integrity`** re-reads the file, recomputes the hash, compares it live, and records every view/check in the append-only **`challan_evidence_logs`** table.

15. **Can serious offences like drunken driving be paid online?**
    **No.** Our backend checks `is_compoundable` on `mv_act_sections`: compoundable offences allow compounding (**Sec. 200**), while non-compoundable offences like **Sec. 184 (Dangerous Driving)** and **Sec. 185 (Drunken Driving)** **block online payment** and direct referral to court.

16. **Can your software legally issue government fines by itself?**
    **No — and we state that prominently.** A private software tool cannot acquire statutory enforcement powers simply by existing. Formal Karnataka Police / Transport Department authorization, approved penalty notifications, and legal review (our 10-point Pre-Launch Clearance Checklist) are mandatory before live enforcement.

17. **What is real vs. simulated in this prototype?**
    - **Real:** Auth (`scrypt` + HS256 JWT + RBAC), 24-table SQLite WAL DB, fare/10 km engine, smart driver matching, zero-PII QR PNGs + camera/file scanner, WebSocket live sync, ReportLab PDFs/CSVs, SHA-256 evidence hashing & chain-of-custody, **live Google Gemini (`gemini-3.1-flash-lite`)** English/Kannada Q&A & OCR, **live Supabase Storage** cloud backup snapshots, OSRM road routes & Nominatim search, 14/14 `pytest` + CI.
    - **Simulated (Disclosed):** Online UPI/Card payment (Razorpay Test Mode ready to plug in), SMS/WhatsApp notice delivery (in-app/PDF prototype), live GPS vehicle stream, CCTV/ANPR camera feed (watermarked demo evidence PNGs), Govt. Vahan/Sarathi/Parivahan APIs.

18. **What happens if Wi-Fi drops during your live demo?**
    The entire app runs **locally on `http://127.0.0.1:8000`**! Maps gracefully fall back to dashed routes + local stands; Turbo falls back to its fast `3–6 ms` local engine; QR generation, PDF receipts, e-Challan SHA-256 checks, and all 24 SQLite tables keep working **100% offline**.

---

## Part 3: Pre-Demo 30-Second Checklist & Honesty Statement
- [ ] Run `./start.sh` (or verify `http://127.0.0.1:8000/api/health` returns `ok`).
- [ ] Open 2 browser tabs side-by-side: **Tab 1: Passenger / Landing**, **Tab 2: Traffic Police** (so judges see live WebSocket sync!).
- [ ] Keep **demo credentials** (`Demo@1234`) handy and test Turbo mic permission beforehand.
- [ ] Be transparent about **AI tools & open-source libraries used** (Antigravity AI assistant for coding/design/testing, React, Vite, Tailwind, Leaflet/OSM/OSRM/Nominatim, Recharts, `html5-qrcode`, FastAPI, SQLite, ReportLab, `qrcode`, Pillow, Google Gemini API, Supabase).
- [ ] Mention: **every member understands the architecture, trade-offs, and limitations** — no fake/hardcoded claims.
