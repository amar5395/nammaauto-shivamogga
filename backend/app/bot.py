"""
Turbo — Deterministic Intent, Slot-Extraction, Knowledge & Action Copilot for NammaAuto Shivamogga.

Honestly documented: Uses rule-based intent scoring + alias-aware fuzzy place matching over
Shivamogga's real SQLite stands/landmarks database, then invokes the real fare engine,
smart driver matcher, QR verifier, NLP grievance categorizer, and trip/ticket/alert/admin queries.
Returns structured action cards so the React frontend executes the real REST API endpoints
directly (zero duplicated mutation logic, strict RBAC visibility).
No external opaque LLM calls or hallucinated data.
"""
from __future__ import annotations

import json
import re
import sqlite3
from typing import Any, Optional

from .security import mask_license, mask_phone
from .services import (
    calculate_fare,
    classify_complaint,
    compute_permit_status,
    get_active_fare_rule,
    get_driver_alerts,
    get_system_alerts,
    smart_match_drivers,
)

BOT_NAME = "Turbo"

# Human-friendly aliases mapping citizen phrases to canonical Shivamogga stand/landmark keywords
PLACE_ALIASES: list[tuple[list[str], str]] = [
    (["city bus stand", "ksrtc bus stand", "ksrtc", "cbs", "bus stand", "main bus stand", "private bus stand"], "city bus stand"),
    (["kuvempu university", "kuvempu univ", "kuvempu", "shankaraghatta", "jnana sahyadri", "university", "univ", "ku gate", "ku campus"], "kuvempu university"),
    (["railway station", "train station", "railway", "station road", "town railway", "train"], "railway station"),
    (["mcgann", "mcgann hospital", "teaching hospital", "hospital", "district hospital"], "mcgann"),
    (["sahyadri college", "sahyadri science", "sahyadri"], "sahyadri"),
    (["jnnce", "jawaharlal nehru", "engineering college", "navule"], "jnnce"),
    (["gopi circle", "gopi"], "gopi circle"),
    (["durgigudi", "durgi gudi"], "durgigudi"),
    (["vidyanagar", "vidya nagar"], "vidyanagar"),
    (["bhadravathi", "bhadravati", "bdvt"], "bhadravathi"),
    (["airport", "rashtrakavi", "sogane", "kuvempu airport"], "airport"),
    (["gandhi park", "gandhi bazar", "gandhi bazaar"], "gandhi"),
    (["mega city", "megacity", "mall", "b h road mall"], "mega city"),
    (["holehonnur", "holehonnur circle"], "holehonnur"),
    (["vinoba nagar", "vinobanagar"], "vinoba"),
    (["gopalagowda", "gopala gowda", "gopal gowda"], "gopala"),
    (["sagar road", "pes college", "pes"], "pes"),
    (["kote road", "shivappa nayaka", "palace"], "shivappa"),
    (["alkola", "alkola circle"], "alkola"),
    (["jail road", "central jail"], "jail"),
]

# Comprehensive Website Knowledge Base for Turbo's site_guide intent
SITE_KNOWLEDGE: dict[str, dict[str, Any]] = {
    "overview": {
        "topic": "overview",
        "title": "NammaAuto Shivamogga — PS 6 Portal Guide",
        "summary": (
            "Integrated Prepaid Auto-Rickshaw Booking, Verified Driver & Vehicle Management, "
            "and Standardized Fare Portal designed for Shivamogga Traffic Police (Hackathon PS 6)."
        ),
        "points": [
            "8 Core Modules: Prepaid Booking, Standardized Fare Engine, Driver & Vehicle Registry, Permit Management, QR Identity Verification, Inspections & Violations, Public Grievance & AI-Assisted Triage, Analytics & Reports.",
            "3-Stakeholder Ecosystem: Citizens/Passengers ↔ Verified Auto Drivers ↔ Shivamogga Traffic Police & Admin.",
            "Built with React/Vite/Tailwind/Leaflet + FastAPI/WebSocket + SQLite (WAL) + ReportLab PDF + zero-PII QR engine.",
            "Ask Turbo to 'show all screens', 'how fare works', 'how QR privacy works', 'demo accounts', or 'real vs simulated'.",
        ],
        "links": [
            {"label": "Home Portal", "to": "/"},
            {"label": "Book Prepaid Auto", "to": "/book"},
            {"label": "Verify Driver QR", "to": "/verify"},
        ],
    },
    "screens": {
        "topic": "screens",
        "title": "All 21+ Website Screens & Portals",
        "summary": "Role-organized map of every screen inside NammaAuto Shivamogga:",
        "points": [
            "Public (5): Landing (/), Login (/login), Passenger Register (/register), Driver Register (/driver-register), QR Verify (/verify & /verify/:token).",
            "Passenger (6): Dashboard (/passenger), Stands Map (/stands), Prepaid Booking (/book), Fare Calculator (/fare-calculator), My Trips & PDF Receipts (/trips), Grievance Portal (/grievances).",
            "Driver (3): Driver Dashboard (/driver), Driver Trips (/driver/trips), Printable QR ID & Sticker (/driver/qr).",
            "Traffic Police (8): Command Center (/police), Registrations (/police/registrations), Permits (/police/permits), Fare Management (/police/fares), Inspections (/police/inspections), Violations (/police/violations), Grievances Queue (/police/grievances), Reports & Exports (/police/reports).",
            "System Admin (1): Users & Roles, Immutable Audit Trail & System Settings (/admin).",
        ],
        "links": [
            {"label": "Auto Stands Map", "to": "/stands"},
            {"label": "Fare Calculator", "to": "/fare-calculator"},
            {"label": "Sign In / Switch Role", "to": "/login"},
        ],
    },
    "qr_privacy": {
        "topic": "qr_privacy",
        "title": "Zero-PII QR Verification & Anti-Fraud",
        "summary": (
            "Every registered driver and vehicle gets an opaque QR token (e.g. NMA-DRV-4821-ACT). "
            "ZERO personal data (phone, licence, address) is stored inside the QR code image."
        ),
        "points": [
            "QR PNG encodes ONLY the verification URL (/verify/{token}).",
            "Public scan view shows driver photo, name, auto registration, stand, permit validity, status badge (ACTIVE / EXPIRED / SUSPENDED / PENDING / UNAUTHORISED), and MASKED phone/licence.",
            "Traffic Police / Admin view expands unmasked licence, phone, address, documents, inspections, violations & complaints.",
            "Citizens can immediately tap 'Report Mismatch' if the driver or photo doesn't match the printed sticker.",
        ],
        "links": [
            {"label": "Open QR Verify Scanner", "to": "/verify"},
            {"label": "Try Demo Active Auto", "to": "/verify/NMA-DRV-4821-ACT"},
        ],
    },
    "fare_engine": {
        "topic": "fare_engine",
        "title": "How Standardized Fare Calculation Works",
        "summary": (
            "Fares are computed authoritatively on the server from the active Shivamogga Traffic Police tariff rule — "
            "preventing client tampering and overcharging."
        ),
        "points": [
            "Formula: Minimum Base Fare + (Extra km beyond base slab × Per-km Rate) + Waiting Charge + Luggage Fee + Prepaid Booth Fee + Night Surcharge (if 22:00–05:00).",
            "Distance Method: Haversine straight-line distance × configurable 1.28× Shivamogga road tortuosity factor (no paid Google Maps API required).",
            "Full Version History: Every fare update publishes a new active version while preserving older tariff rules for receipt auditing.",
            "Say 'show current fare chart' to inspect live ₹ rates or 'fare from Railway Station to McGann' for an estimate.",
        ],
        "links": [
            {"label": "Open Fare Calculator", "to": "/fare-calculator"},
            {"label": "Book Prepaid Auto", "to": "/book"},
        ],
    },
    "matching": {
        "topic": "matching",
        "title": "How Smart Auto-Driver Matching Works",
        "summary": "When a passenger books a prepaid ride, the backend deterministically ranks eligible drivers:",
        "points": [
            "Eligibility Filter: Only active, online drivers with valid (non-expired, non-suspended) permits and driving licences.",
            "Transparent Score: Proximity bonus (closer to pickup) + Rating bonus − Repeat-complaint penalty (−12 pts per complaint) − Active trip load penalty − Expiring permit penalty.",
            "If a driver rejects a request, the trip automatically reassigns to the next highest-ranked eligible driver.",
            "Every assignment is broadcast live via WebSocket to the Driver Dashboard.",
        ],
        "links": [
            {"label": "Book Prepaid Auto", "to": "/book"},
            {"label": "Auto Stands Map", "to": "/stands"},
        ],
    },
    "driver_onboarding": {
        "topic": "driver_onboarding",
        "title": "Driver Registration, Documents & Approval",
        "summary": "New auto drivers onboard online in 3 guided steps before Traffic Police inspection and activation:",
        "points": [
            "Step 1–3: Submit personal details, driving licence, vehicle registration/fuel/chassis, and permit/insurance/FC expiry dates.",
            "Optional document/photo uploads (jpg/png/webp/pdf, max 5 MB) are stored outside public static directories with UUID filenames.",
            "New registrations start in PENDING status — they cannot go online until Traffic Police verify docs & approve.",
            "Once approved, drivers receive a printable QR ID Card & Vehicle Sticker at /driver/qr.",
        ],
        "links": [
            {"label": "Driver Registration", "to": "/driver-register"},
            {"label": "Driver QR Page", "to": "/driver/qr"},
        ],
    },
    "grievances_ai": {
        "topic": "grievances_ai",
        "title": "Public Grievances & Human-in-the-Loop AI Triage",
        "summary": (
            "Citizens can report overcharging, refusal of service, misconduct, unsafe driving, permit mismatch, or suspicious activity "
            "and receive a trackable SMG-CMP-... reference ID."
        ),
        "points": [
            "Deterministic Weighted-Keyword NLP suggests category, severity, confidence score, and matched keywords in real time.",
            "Officer-in-the-Loop: AI categorization is strictly advisory — Traffic Police review evidence and confirm before enforcement.",
            "Repeat-Offender Alert: ≥2 non-dismissed complaints on the same driver/vehicle automatically fire a red alert on the Police Dashboard.",
            "Evidence uploads are auth-scoped; public tracking (/api/grievances/track/{ref}) hides reporter phone numbers.",
        ],
        "links": [
            {"label": "Open Grievance Portal", "to": "/grievances"},
        ],
    },
    "demo_accounts": {
        "topic": "demo_accounts",
        "title": "Demo Accounts & Sample Data Notice",
        "summary": "All seeded accounts use fictional KA-14 sample data (zero real citizen PII). Password for ALL demo accounts: Demo@1234",
        "points": [
            "Passenger: passenger@shivamogga.demo (Ananya Rao)",
            "Active Drivers: driver1@shivamogga.demo (KA-14-A-4821), driver2@shivamogga.demo (KA-14-B-2190)",
            "Expiring Permit Demo: driver3@shivamogga.demo (KA-14-C-7732) • Suspended/Repeat Alert Demo: driver4@shivamogga.demo (KA-14-D-9045) • Pending: driver5@shivamogga.demo (KA-14-E-3318)",
            "Traffic Police: police@shivamogga.demo (SMG-TP-104) • Admin: admin@shivamogga.demo (SMG-ADM-01)",
        ],
        "links": [
            {"label": "One-Click Demo Login", "to": "/login"},
        ],
    },
    "disclosures": {
        "topic": "disclosures",
        "title": "Honest Disclosures: Real vs Simulated",
        "summary": "Clear transparency for hackathon evaluation — zero hidden mocks inside core backend logic:",
        "points": [
            "REAL & LIVE: SQLite WAL relational DB (19 tables), scrypt+JWT auth & RBAC, server-side fare engine, smart matching, real QR PNGs, ReportLab PDF receipts/reports, CSV exports, WebSocket live updates, file uploads, audit logs, NLP triage.",
            "SIMULATED FOR DEMO: Online UPI/Card/NetBanking payment confirmation, SMS/WhatsApp OTP & alerts, continuous live GPS telemetry stream, and Vahan/Sarathi Govt API verification.",
            "Distance Estimation: Haversine × 1.28× road factor instead of paid third-party routing APIs.",
            "Assistant: Turbo uses deterministic intent & keyword logic (zero opaque external LLM API calls).",
        ],
        "links": [
            {"label": "Landing Page", "to": "/"},
            {"label": "Fare Calculator", "to": "/fare-calculator"},
        ],
    },
    "voice_help": {
        "topic": "voice_help",
        "title": "How to Speak & Use Turbo Voice",
        "summary": "Turbo supports hands-free write-and-speak interaction right inside your browser (no external API keys needed):",
        "points": [
            "Click Turbo's Microphone (Speak) button beside the input box and speak in Indian English (en-IN).",
            "Your live transcript appears while speaking, and Turbo automatically runs your task as soon as you finish your phrase.",
            "Toggle the Speaker icon in Turbo's header to enable/disable spoken voice replies (browser SpeechSynthesis).",
            "Try saying: 'Book from City Bus Stand to JNNCE College', 'Show current fare chart', or 'Verify NMA-DRV-4821-ACT'.",
        ],
        "links": [
            {"label": "Book Prepaid Auto", "to": "/book"},
            {"label": "Verify Driver QR", "to": "/verify"},
        ],
    },
    "distance_limit": {
        "topic": "distance_limit",
        "title": "10 km Maximum Auto-Rickshaw Distance Limit & ₹500 Fine",
        "summary": (
            "Under Shivamogga Traffic Police permit compliance rules, authorized auto-rickshaws have a "
            "maximum single-trip distance limit of 10 km."
        ),
        "points": [
            "Trips ≤ 10 km (e.g., City Bus Stand → Railway Station or JNNCE College) are fully permitted with zero penalty.",
            "Trips > 10 km (e.g., City Bus Stand → Kuvempu University, ~29.6 km) trigger a prominent over-distance warning during fare calculation and booking.",
            "If an over-limit trip is completed, a Traffic Police violation ('Over-Distance Operation (>10 km)') AND a pending_officer_review e-Challan (₹500) are recorded for officer review.",
            "Admins can configure max_auto_distance_km and over_distance_fine_amount anytime under System Settings (/admin).",
        ],
        "links": [
            {"label": "Fare Calculator", "to": "/fare-calculator"},
            {"label": "Prepaid Booking", "to": "/book"},
            {"label": "e-Challan Review", "to": "/police/challans"},
        ],
    },
    "challan_law": {
        "topic": "challan_law",
        "title": "e-Challan Legal Framework (MV Act 1988 • CMVR 167 • BSA 2023)",
        "summary": (
            "Electronic enforcement is valid only when backed by statutory authority, calibrated devices, "
            "preserved evidence integrity, human officer verification, and citizen dispute rights."
        ),
        "points": [
            "MV Act 1988 Section 136A & CMVR Rule 167 (G.S.R. 575(E), 11 Aug 2021): Governs electronic monitoring devices, signage, calibration, capture, and notice service.",
            "Bharatiya Sakshya Adhiniyam, 2023 — Section 63: Admissibility of electronic records supported by SHA-256 integrity hash, device ID, custodian, and timestamp metadata.",
            "MV Act Section 133 & Human Review: Registered owner ≠ driver automatically; AI/cameras NEVER auto-issue statutory fines — an authorised officer verifies every detection before notice issuance.",
            "Right to Contest & Non-Compoundable Offences: Citizens have 30 days to dispute online (/challans). Sec. 184/185 cannot be compounded directly online and are referred to court. Official sources: indiacode.nic.in, morth.nic.in, echallan.parivahan.gov.in, karnatakajudiciary.kar.nic.in (no court orders fabricated).",
        ],
        "links": [
            {"label": "Open e-Challan Portal", "to": "/challans"},
            {"label": "Legal & Compliance Audit", "to": "/police/challan-compliance"},
        ],
    },
}

# Known navigable pages with role permissions
NAV_PAGES: list[dict[str, Any]] = [
    {"aliases": ["fare calculator", "calculator", "fare estimator"], "path": "/fare-calculator", "label": "Fare Calculator", "roles": None},
    {"aliases": ["stands map", "auto stands", "stand locator", "stands page", "stands"], "path": "/stands", "label": "Auto Stands Map", "roles": None},
    {"aliases": ["booking page", "book page", "booking", "book auto"], "path": "/book", "label": "Prepaid Auto Booking", "roles": None},
    {"aliases": ["my trips", "trips page", "trip history"], "path": "/trips", "label": "My Trips & Receipts", "roles": ["passenger", "police", "admin"]},
    {"aliases": ["grievance portal", "grievances", "complaints page", "complaint portal"], "path": "/grievances", "label": "Grievance Portal", "roles": None},
    {"aliases": ["verify qr", "qr verify", "verify page", "scanner", "qr scanner"], "path": "/verify", "label": "QR Verification", "roles": None},
    {"aliases": ["driver dashboard", "driver home", "driver portal"], "path": "/driver", "label": "Driver Dashboard", "roles": ["driver"]},
    {"aliases": ["driver trips"], "path": "/driver/trips", "label": "Driver Trips", "roles": ["driver"]},
    {"aliases": ["my qr page", "driver qr", "qr card", "qr sticker", "my qr"], "path": "/driver/qr", "label": "Driver QR ID & Sticker", "roles": ["driver"]},
    {"aliases": ["police dashboard", "police command center", "police portal", "command center"], "path": "/police", "label": "Traffic Police Command Center", "roles": ["police", "admin"]},
    {"aliases": ["registrations", "driver approvals", "driver registry"], "path": "/police/registrations", "label": "Driver Registrations", "roles": ["police", "admin"]},
    {"aliases": ["permits page", "permits registry", "permits"], "path": "/police/permits", "label": "Permits Registry", "roles": ["police", "admin"]},
    {"aliases": ["fare management", "manage fares", "police fares"], "path": "/police/fares", "label": "Fare Management", "roles": ["police", "admin"]},
    {"aliases": ["inspections page", "inspections"], "path": "/police/inspections", "label": "Vehicle Inspections", "roles": ["police", "admin"]},
    {"aliases": ["violations page", "violations", "challans"], "path": "/police/violations", "label": "Violations & Enforcement", "roles": ["police", "admin"]},
    {"aliases": ["police grievances", "grievance queue"], "path": "/police/grievances", "label": "Police Grievance Queue", "roles": ["police", "admin"]},
    {"aliases": ["reports page", "analytics", "reports"], "path": "/police/reports", "label": "Reports & Analytics", "roles": ["police", "admin"]},
    {"aliases": ["admin panel", "admin page", "system settings", "admin"], "path": "/admin", "label": "System Administration", "roles": ["admin"]},
    {"aliases": ["passenger dashboard", "passenger home"], "path": "/passenger", "label": "Passenger Dashboard", "roles": ["passenger"]},
    {"aliases": ["login page", "sign in", "login"], "path": "/login", "label": "Sign In / Demo Accounts", "roles": None},
    {"aliases": ["register page", "sign up"], "path": "/register", "label": "Passenger Registration", "roles": None},
    {"aliases": ["driver register", "driver registration"], "path": "/driver-register", "label": "Driver Registration", "roles": None},
    {"aliases": ["challans portal", "e challan portal", "echallan", "e challan", "challans"], "path": "/challans", "label": "Citizen e-Challan Portal", "roles": None},
    {"aliases": ["police challans", "challan review"], "path": "/police/challans", "label": "e-Challan Review Queue", "roles": ["police", "admin"]},
    {"aliases": ["challan compliance", "legal audit"], "path": "/police/challan-compliance", "label": "Legal & Compliance Audit", "roles": ["police", "admin"]},
    {"aliases": ["home page", "landing page"], "path": "/", "label": "Home", "roles": None},
]

ROUTE_SPLIT_RE = re.compile(
    r"(?:\bfrom\b\s+)?(?P<pickup>[a-z0-9\s\.\-\(\)]+?)\s+(?:\bto\b|->|→|\btill\b)\s+(?P<drop>[a-z0-9\s\.\-\(\)]+?)(?:\s+(?:now|please|pls|today|night|at\s+night|with|for|right\s+now)\b.*)?$",
    re.IGNORECASE,
)
CHALLAN_REF_RE = re.compile(r"\b(SMG-CHL-[A-Z0-9-]+)\b", re.IGNORECASE)
TRIP_REF_RE = re.compile(r"\b(SMG-TRIP-[A-Z0-9-]+|TKT-SMG-[A-Z0-9-]+)\b", re.IGNORECASE)
GRIEVANCE_REF_RE = re.compile(r"\b(SMG-CMP-[A-Z0-9-]+)\b", re.IGNORECASE)
QR_TOKEN_RE = re.compile(r"\b(NMA-[A-Z0-9-]+)\b", re.IGNORECASE)
DRIVER_CODE_RE = re.compile(r"\b(SMG-DR-\d+)\b", re.IGNORECASE)
VEHICLE_REG_RE = re.compile(r"\b(KA[\s\-]?\d{2}[\s\-]?[A-Z]{1,2}[\s\-]?\d{4})\b", re.IGNORECASE)
EMAIL_RE = re.compile(r"\b([A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,})\b")
AMOUNT_RE = re.compile(
    r"(?:₹|rs\.?|inr|charged|paid|demanded|asked\s+for|took)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d{1,2})?)",
    re.IGNORECASE,
)
RATING_RE = re.compile(r"\b([1-5])\s*(?:stars?|/\s*5|out\s+of\s+5)\b|\brate\s+([1-5])\b|\brating\s*:?\s*([1-5])\b", re.IGNORECASE)
NAV_VERB_RE = re.compile(r"^\s*(?:please\s+)?(?:open|go\s+to|navigate\s+to|take\s+me\s+to|switch\s+to|show\s+page)\s+(.+)$", re.IGNORECASE)


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", (text or "").lower())).strip()


def _quick_actions_for_role(role: str) -> list[dict[str, str]]:
    if role == "driver":
        return [
            {"label": "Go Online / Offline", "message": "Go online"},
            {"label": "Incoming Ride Requests", "message": "Show incoming ride requests"},
            {"label": "My Earnings & Permit", "message": "Show my earnings and permit"},
            {"label": "My QR Code", "message": "Show my QR code"},
            {"label": "Renew Permit", "message": "Renew permit"},
            {"label": "Website Guide", "message": "Website guide"},
        ]
    if role == "admin":
        return [
            {"label": "Police Live Stats", "message": "Police live stats"},
            {"label": "Manage Users", "message": "Manage users"},
            {"label": "System Settings", "message": "System settings"},
            {"label": "Pending Approvals", "message": "Show pending drivers"},
            {"label": "Export PDF / CSV", "message": "Export PDF and CSV reports"},
            {"label": "Website Guide", "message": "Website guide"},
        ]
    if role == "police":
        return [
            {"label": "Police Live Stats", "message": "Police live stats"},
            {"label": "Pending Approvals", "message": "Show pending drivers"},
            {"label": "Open Grievances", "message": "Show open grievances"},
            {"label": "Expiring & Repeat Alerts", "message": "Show expiring permits and repeat offenders"},
            {"label": "Export PDF / CSV", "message": "Export PDF and CSV reports"},
            {"label": "Website Guide", "message": "Website guide"},
        ]
    return [
        {"label": "Book Bus Stand → JNNCE (5.2 km)", "message": "Book an auto from City Bus Stand to JNNCE College"},
        {"label": "Fare Chart", "message": "Show current fare chart"},
        {"label": "Cancel Active Trip", "message": "Cancel my trip"},
        {"label": "File Complaint", "message": "Driver overcharged me ₹250 without meter"},
        {"label": "Verify Auto QR", "message": "Verify NMA-DRV-4821-ACT"},
        {"label": "Website Guide", "message": "Website guide"},
    ]


def _role_links(role: str) -> list[dict[str, str]]:
    mapping = {
        "passenger": [
            {"label": "Book Prepaid Auto", "to": "/book"},
            {"label": "My Trips & Receipts", "to": "/trips"},
            {"label": "File / Track Grievance", "to": "/grievances"},
        ],
        "driver": [
            {"label": "Driver Dashboard", "to": "/driver"},
            {"label": "Trip Management", "to": "/driver/trips"},
            {"label": "Printable QR ID & Sticker", "to": "/driver/qr"},
        ],
        "police": [
            {"label": "Traffic Police Command Center", "to": "/police"},
            {"label": "Approve Driver Registrations", "to": "/police/registrations"},
            {"label": "Grievance Queue", "to": "/police/grievances"},
        ],
        "admin": [
            {"label": "Police Command Center", "to": "/police"},
            {"label": "Admin, Users & Audit Logs", "to": "/admin"},
            {"label": "Fare Configuration", "to": "/police/fares"},
        ],
        "guest": [
            {"label": "Book Prepaid Auto", "to": "/book"},
            {"label": "Verify Driver QR", "to": "/verify"},
            {"label": "Sign In / Demo Accounts", "to": "/login"},
        ],
    }
    return mapping.get(role, mapping["guest"])


def _match_site_knowledge(raw: str, low: str) -> Optional[dict[str, Any]]:
    """Matches visitor questions about how the website works without colliding with action commands."""
    # Direct voice/speak help
    if any(k in low for k in ("how do i speak", "how to speak", "use voice", "voice command", "voice input", "voice mode", "mic button", "microphone")):
        return SITE_KNOWLEDGE["voice_help"]

    # 10 km max distance limit & ₹500 fine rule
    if any(k in low for k in ("maximum distance", "max distance", "max km", "10km", "10 km", "distance limit", "over distance fine", "over distance", "fine beyond 10", "limit fine", "beyond 10")):
        return SITE_KNOWLEDGE["distance_limit"]

    # e-Challan legal framework (MV Act 1988, Sec 136A, CMVR Rule 167, BSA Sec 63)
    if any(k in low for k in ("section 136a", "sec 136a", "136a", "rule 167", "bsa section 63", "bsa 63", "sec 63", "are online challans legal", "challan legal", "court order challan", "contest challan", "mv act", "gsr 575", "compounding")):
        return SITE_KNOWLEDGE["challan_law"]

    # Explicit guide/overview/modules
    if any(k in low for k in ("website guide", "site guide", "about nammaauto", "what is nammaauto", "what is ps 6", "what is ps6", "8 modules", "core modules", "about portal", "about this website")):
        return SITE_KNOWLEDGE["overview"]

    # All screens list
    if any(k in low for k in ("all screens", "list screens", "how many screens", "all pages", "site map", "sitemap", "portal pages", "21 screens")):
        return SITE_KNOWLEDGE["screens"]

    # Demo accounts
    if any(k in low for k in ("demo account", "demo login", "demo credential", "demo password", "test account", "sample account", "login password")):
        return SITE_KNOWLEDGE["demo_accounts"]

    # Honest disclosures: real vs simulated
    if any(k in low for k in ("real vs simulated", "what is simulated", "what is real", "honest disclosure", "disclosure", "vahan", "sarathi", "simulated payment", "live gps", "open source")):
        return SITE_KNOWLEDGE["disclosures"]

    # Question patterns ("how does...", "why...", "explain...", "tell me about...")
    is_question = any(
        p in low for p in ("how does", "how is", "how do ", "how can ", "why is", "why no", "explain ", "tell me about", "what is ")
    )
    if is_question:
        if any(k in low for k in ("qr", "pii", "privacy", "anti fraud", "antifraud", "barcode", "sticker")):
            return SITE_KNOWLEDGE["qr_privacy"]
        if any(k in low for k in ("fare", "price", "tariff", "haversine", "tortuosity", "1 28", "night surcharge", "calculate")):
            return SITE_KNOWLEDGE["fare_engine"]
        if any(k in low for k in ("match", "assign", "smart driver", "ranking", "algorithm", "driver selection")):
            return SITE_KNOWLEDGE["matching"]
        if any(k in low for k in ("register", "registration", "onboard", "approval", "upload document", "document upload", "driver signup")):
            return SITE_KNOWLEDGE["driver_onboarding"]
        if any(k in low for k in ("grievance", "complaint", "triage", "nlp", "ai categor", "repeat offender")):
            return SITE_KNOWLEDGE["grievances_ai"]
        if any(k in low for k in ("voice", "speak", "mic")):
            return SITE_KNOWLEDGE["voice_help"]
        if any(k in low for k in ("website", "portal", "app", "nammaauto", "turbo", "work")):
            return SITE_KNOWLEDGE["overview"]

    # Specific topic phrases even without "how does"
    if any(k in low for k in ("zero pii", "pii in qr", "no pii")):
        return SITE_KNOWLEDGE["qr_privacy"]
    if any(k in low for k in ("smart matching", "driver matching formula")):
        return SITE_KNOWLEDGE["matching"]

    return None


def _load_places(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    places: list[dict[str, Any]] = []
    stands = conn.execute(
        "SELECT id, code, name, area, lat, lng, is_prepaid FROM auto_stands ORDER BY is_prepaid DESC, id ASC"
    ).fetchall()
    for s in stands:
        places.append({
            "id": s["id"],
            "stand_id": s["id"],
            "name": s["name"],
            "area": s["area"],
            "lat": float(s["lat"]),
            "lng": float(s["lng"]),
            "type": "stand",
            "is_prepaid": bool(s["is_prepaid"]),
            "norm": _norm(f"{s['name']} {s['area']}"),
        })
    landmarks = conn.execute("SELECT id, name, area, lat, lng FROM landmarks ORDER BY id ASC").fetchall()
    for lm in landmarks:
        norm_name = _norm(f"{lm['name']} {lm['area']}")
        if any(p["norm"] == norm_name for p in places):
            continue
        places.append({
            "id": lm["id"],
            "stand_id": None,
            "name": lm["name"],
            "area": lm["area"],
            "lat": float(lm["lat"]),
            "lng": float(lm["lng"]),
            "type": "landmark",
            "is_prepaid": False,
            "norm": norm_name,
        })
    return places


def _find_place(fragment: str, places: list[dict[str, Any]]) -> Optional[dict[str, Any]]:
    q = _norm(fragment)
    if not q or len(q) < 2:
        return None
    q = re.sub(
        r"\b(book|an|auto|rickshaw|cab|ride|trip|ticket|fare|price|cost|from|to|me|please|pls|go|travel|take|i|want|need|the|a|at|near|check|calculate|show|estimate)\b",
        " ",
        q,
    )
    q = re.sub(r"\s+", " ", q).strip()
    if not q:
        return None

    for aliases, canonical in PLACE_ALIASES:
        for alias in sorted(aliases, key=len, reverse=True):
            if alias in q or q == alias:
                for p in places:
                    if canonical in p["norm"]:
                        return p

    for p in places:
        if q in p["norm"] or p["norm"].startswith(q):
            return p

    q_tokens = {tok for tok in q.split() if len(tok) >= 3}
    if not q_tokens:
        return None
    best: Optional[tuple[float, dict[str, Any]]] = None
    for p in places:
        p_tokens = set(p["norm"].split())
        overlap = len(q_tokens & p_tokens)
        if overlap == 0:
            overlap = sum(
                1 for qt in q_tokens if any(pt.startswith(qt) or qt.startswith(pt) for pt in p_tokens if len(pt) >= 4)
            )
        if overlap > 0:
            score = overlap / max(len(q_tokens), 1)
            if p["type"] == "stand":
                score += 0.05
            if not best or score > best[0]:
                best = (score, p)
    return best[1] if best and best[0] >= 0.45 else None


def _extract_places_in_order(text: str, places: list[dict[str, Any]]) -> tuple[Optional[dict[str, Any]], Optional[dict[str, Any]]]:
    cleaned = text.strip()
    m = ROUTE_SPLIT_RE.search(cleaned)
    if m:
        p1 = _find_place(m.group("pickup"), places)
        p2 = _find_place(m.group("drop"), places)
        if p1 and p2 and p1["name"] != p2["name"]:
            return p1, p2
        if p2 and not p1:
            return None, p2
        if p1 and not p2:
            return p1, None

    low = _norm(cleaned)
    hits: list[tuple[int, dict[str, Any]]] = []
    seen_names: set[str] = set()
    for aliases, canonical in PLACE_ALIASES:
        for alias in sorted(aliases, key=len, reverse=True):
            idx = low.find(alias)
            if idx != -1:
                match = next((p for p in places if canonical in p["norm"]), None)
                if match and match["name"] not in seen_names:
                    hits.append((idx, match))
                    seen_names.add(match["name"])
                    break
    hits.sort(key=lambda x: x[0])
    if len(hits) >= 2:
        return hits[0][1], hits[1][1]
    if len(hits) == 1:
        if any(w in low for w in (" to ", "towards", "reach", "drop")):
            return None, hits[0][1]
        return hits[0][1], None
    return None, None


def _extract_optional_trip_params(text: str) -> tuple[Optional[bool], int, float]:
    low = text.lower()
    is_night: Optional[bool] = None
    if any(k in low for k in ("night", "midnight", "late night", "10pm", "11pm", "12am", "1am", "2am", "3am", "4am")):
        is_night = True
    elif any(k in low for k in ("day", "morning", "afternoon", "daytime")):
        is_night = False

    luggage = 0
    lm = re.search(r"(\d+)\s*(?:bag|bags|luggage|suitcase|suitcases)", low)
    if lm:
        luggage = max(0, min(10, int(lm.group(1))))

    wait_mins = 0.0
    wm = re.search(r"(\d+)\s*(?:min|mins|minute|minutes)\s*(?:wait|waiting)?", low)
    if wm and "wait" in low:
        wait_mins = max(0.0, min(120.0, float(wm.group(1))))

    return is_night, luggage, wait_mins


def _extract_amount(text: str) -> Optional[float]:
    m = AMOUNT_RE.search(text or "")
    if not m:
        return None
    try:
        val = float(m.group(1))
        return round(val, 2) if 0 < val < 100000 else None
    except ValueError:
        return None


def _extract_rating_and_comment(text: str) -> tuple[int, str]:
    m = RATING_RE.search(text or "")
    rating = 5
    comment = (text or "").strip()
    if m:
        num = next((g for g in m.groups() if g), None)
        if num:
            rating = max(1, min(5, int(num)))
        cleaned = re.sub(
            r"^\s*(?:please\s+)?(?:rate(?:\s+my\s+trip|\s+trip)?|give\s+feedback|feedback)\s*(?:[1-5]\s*(?:stars?|/\s*5|out\s+of\s+5)?)?\s*[:\-,.]?\s*",
            "",
            comment,
            flags=re.IGNORECASE,
        ).strip()
        comment = cleaned
    else:
        comment = re.sub(
            r"^\s*(?:please\s+)?(?:rate(?:\s+my\s+trip|\s+trip)?|give\s+feedback|feedback|review\s+my\s+trip)\s*[:\-,.]?\s*",
            "",
            comment,
            flags=re.IGNORECASE,
        ).strip()
    return rating, comment


def _build_payer_info(user: Optional[dict[str, Any]]) -> dict[str, Any]:
    if not user:
        return {
            "authenticated": False,
            "role": "guest",
            "name": None,
            "email": None,
            "can_pay": False,
            "note": "Sign in as a passenger account (or use Demo Passenger) to pay and issue your prepaid ticket.",
        }
    role = user["role"]
    if role == "passenger":
        return {
            "authenticated": True,
            "role": role,
            "name": user["full_name"],
            "email": user["email"],
            "can_pay": True,
            "note": f"Payment will be recorded under passenger {user['full_name']} ({user['email']}).",
        }
    if role in ("police", "admin"):
        return {
            "authenticated": True,
            "role": role,
            "name": user["full_name"],
            "email": user["email"],
            "can_pay": True,
            "note": f"Signed in as {role.upper()} ({user['email']}). For citizen rides, switch to the respective passenger account.",
        }
    return {
        "authenticated": True,
        "role": role,
        "name": user["full_name"],
        "email": user["email"],
        "can_pay": False,
        "note": "Driver accounts cannot pay for passenger bookings. Please switch to a passenger account.",
    }


def _build_booking_draft(
    conn: sqlite3.Connection,
    pickup: dict[str, Any],
    drop: dict[str, Any],
    *,
    user: Optional[dict[str, Any]] = None,
    is_night: Optional[bool] = None,
    luggage_count: int = 0,
    wait_minutes: float = 0.0,
) -> dict[str, Any]:
    calc = calculate_fare(
        conn,
        pickup_lat=pickup["lat"],
        pickup_lng=pickup["lng"],
        drop_lat=drop["lat"],
        drop_lng=drop["lng"],
        wait_minutes=wait_minutes,
        luggage_count=luggage_count,
        is_night=is_night,
    )
    candidates = smart_match_drivers(
        conn,
        pickup["lat"],
        pickup["lng"],
        require_online=True,
    )
    preview_driver = None
    if candidates:
        c = candidates[0]
        extra = conn.execute(
            """
            SELECT d.qr_token, v.vehicle_type
            FROM drivers d
            LEFT JOIN vehicles v ON v.id = ?
            WHERE d.id = ?
            """,
            (c["vehicle_id"], c["driver_id"]),
        ).fetchone()
        preview_driver = {
            "driver_id": c["driver_id"],
            "driver_code": c["driver_code"],
            "name": c["driver_name"],
            "vehicle_reg_number": c["vehicle_reg_number"],
            "vehicle_type": extra["vehicle_type"] if extra else "Auto Rickshaw",
            "stand_name": c.get("stand_name"),
            "rating_avg": c["rating_avg"],
            "distance_to_pickup_km": c["distance_to_pickup_km"],
            "qr_token": extra["qr_token"] if extra else None,
            "score": c["score"],
        }
    return {
        "pickup_name": pickup["name"],
        "pickup_area": pickup.get("area"),
        "pickup_lat": pickup["lat"],
        "pickup_lng": pickup["lng"],
        "stand_id": pickup.get("stand_id"),
        "drop_name": drop["name"],
        "drop_area": drop.get("area"),
        "drop_lat": drop["lat"],
        "drop_lng": drop["lng"],
        "is_night": bool(calc["is_night"]),
        "luggage_count": luggage_count,
        "wait_minutes": wait_minutes,
        "fare": calc,
        "online_drivers_count": len(candidates),
        "matched_driver_preview": preview_driver,
        "payer_info": _build_payer_info(user),
    }


def _require_role_card(required_label: str, role: str, quick_actions: list[dict[str, str]]) -> dict[str, Any]:
    return {
        "intent": "access_denied",
        "requires_auth": role == "guest",
        "reply": (
            f"This action is restricted to **{required_label}** accounts. "
            "Please sign in with an authorized account to continue."
        ),
        "links": [{"label": "Sign In / Switch Role", "to": "/login"}],
        "quick_actions": quick_actions,
    }


def _open_grievances_card_data(conn: sqlite3.Connection, limit: int = 6) -> list[dict[str, Any]]:
    rows = conn.execute(
        """
        SELECT g.id, g.complaint_ref, g.category, g.severity, g.status, g.description,
               g.driver_code_ref, g.vehicle_reg_ref, g.charged_amount, g.expected_amount,
               g.repeat_alert_flag, g.incident_location, g.created_at
        FROM grievances g
        WHERE g.status IN ('submitted','acknowledged','under_investigation')
        ORDER BY g.repeat_alert_flag DESC, g.id DESC
        LIMIT ?
        """,
        (limit,),
    ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        item = dict(r)
        item["repeat_alert_flag"] = bool(item["repeat_alert_flag"])
        actions = []
        if item["status"] == "submitted":
            actions.append("acknowledge")
        actions.append("resolve")
        item["actions"] = actions
        out.append(item)
    return out


def _handle_bot_message_inner(
    conn: sqlite3.Connection,
    message: str,
    user: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    raw = (message or "").strip()
    low = _norm(raw)
    role = user["role"] if user else "guest"
    quick_actions = _quick_actions_for_role(role)
    places = _load_places(conn)

    if not raw:
        return {
            "intent": "greeting",
            "reply": (
                "Namaskara! I'm **Turbo**, your animated auto-rickshaw AI copilot for **NammaAuto Shivamogga**. "
                "Write or tap the mic to speak — I know the entire portal, book & pay prepaid rides, "
                "verify QR codes, check fares, file/track grievances, and run role-authorized Driver, Traffic Police & Admin actions."
            ),
            "quick_actions": quick_actions,
            "engine_note": "Turbo uses deterministic logic backed by real Shivamogga Traffic Police APIs & fare engine.",
        }

    # 1. Track a specific grievance reference SMG-CMP-...
    gm = GRIEVANCE_REF_RE.search(raw)
    if gm:
        ref = gm.group(1).upper()
        row = conn.execute(
            """
            SELECT g.*, d.driver_code, v.vehicle_reg_number
            FROM grievances g
            LEFT JOIN drivers d ON d.id = g.driver_id
            LEFT JOIN vehicles v ON v.id = g.vehicle_id
            WHERE UPPER(g.complaint_ref) = ?
            """,
            (ref,),
        ).fetchone()
        if not row:
            return {
                "intent": "grievance_track",
                "reply": f"I couldn't find complaint reference **{ref}**. Double-check the reference number or visit the Grievance Portal.",
                "links": [{"label": "Open Grievance Portal", "to": "/grievances"}],
                "quick_actions": quick_actions,
            }
        return {
            "intent": "grievance_track",
            "reply": (
                f"Here is the live status for complaint **{row['complaint_ref']}**: "
                f"**{str(row['status']).replace('_', ' ').title()}** ({str(row['category']).replace('_', ' ').title()})."
            ),
            "grievance_card": {
                "complaint_ref": row["complaint_ref"],
                "category": row["category"],
                "severity": row["severity"],
                "status": row["status"],
                "description": row["description"],
                "driver_code": row["driver_code"],
                "vehicle_reg_number": row["vehicle_reg_number"],
                "resolution_summary": row["resolution_summary"],
                "created_at": row["created_at"],
            },
            "links": [{"label": "Track in Grievance Portal", "to": "/grievances"}],
            "quick_actions": quick_actions,
        }

    # 1b. e-Challan lookup & pending challan reviews
    cm = CHALLAN_REF_RE.search(raw)
    if any(k in low for k in ("pending challan", "challan review", "challan queue")):
        if role not in ("police", "admin"):
            return _require_role_card("Shivamogga Traffic Police / Admin", role, quick_actions)
        rows = conn.execute(
            "SELECT id, challan_number, status, vehicle_reg_number, mv_section, offence_title, statutory_fine_amount, ai_confidence, location FROM challans WHERE status = 'pending_officer_review' ORDER BY id DESC LIMIT 6"
        ).fetchall()
        items = [dict(r) for r in rows]
        return {
            "intent": "challan_lookup",
            "reply": f"There are **{len(items)}** suspected detection(s) awaiting **human officer review** (never auto-issued):",
            "challans_list": items,
            "links": [{"label": "Open e-Challan Review Queue", "to": "/police/challans"}],
            "quick_actions": quick_actions,
        }

    vm_chl = VEHICLE_REG_RE.search(raw)
    if cm or ("challan" in low and (vm_chl or any(k in low for k in ("check ", "find ", "lookup ", "search ", "status ", "my ")))):
        if cm:
            q_val = cm.group(1).upper()
            norm_q = q_val
        elif vm_chl:
            q_val = vm_chl.group(1).upper()
            norm_q = re.sub(r"[^A-Z0-9]", "", q_val)
        else:
            q_val = ""
            norm_q = ""

        if norm_q:
            is_off = role in ("police", "admin")
            status_clause = "" if is_off else "AND status IN ('issued','contested','under_hearing','referred_to_court','paid_compounded','cancelled_after_hearing')"
            rows = conn.execute(
                f"""
                SELECT id, challan_number, status, vehicle_reg_number, mv_section, offence_title,
                       statutory_fine_amount, notice_proof_ref, location, incident_at
                FROM challans
                WHERE (UPPER(challan_number) = UPPER(?) OR REPLACE(REPLACE(UPPER(vehicle_reg_number),'-',''),' ','') = ?)
                {status_clause}
                ORDER BY id DESC LIMIT 6
                """,
                (q_val, norm_q),
            ).fetchall()
            items = [dict(r) for r in rows]
            return {
                "intent": "challan_lookup",
                "reply": (
                    f"Found **{len(items)}** e-Challan record(s) for **`{q_val}`**:"
                    if items
                    else f"No publicly issued e-Challan found for **`{q_val}`**. (Pending detections remain private to Traffic Police review.)"
                ),
                "challans_list": items,
                "links": [{"label": "Open e-Challan Portal", "to": "/challans"}],
                "quick_actions": quick_actions,
            }

    # 2. Admin-Only Operations (strictly role == "admin")
    # 2a. Manage / list / activate / deactivate users
    if any(k in low for k in ("manage user", "list user", "show user", "show account", "deactivate user", "activate user", "user account", "users list")) or low in ("users", "accounts"):
        if role != "admin":
            return _require_role_card("System Admin", role, quick_actions)
        em = EMAIL_RE.search(raw)
        if em:
            rows = conn.execute(
                "SELECT id, full_name, email, phone, role, badge_number, is_active FROM users WHERE LOWER(email) = LOWER(?)",
                (em.group(1),),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, full_name, email, phone, role, badge_number, is_active FROM users ORDER BY id ASC LIMIT 20"
            ).fetchall()
        users_out = [
            {
                "id": r["id"],
                "full_name": r["full_name"],
                "email": r["email"],
                "masked_phone": mask_phone(r["phone"]),
                "role": r["role"],
                "badge_number": r["badge_number"],
                "is_active": bool(r["is_active"]),
            }
            for r in rows
        ]
        hint_active: Optional[bool] = None
        if "deactivate" in low:
            hint_active = False
        elif "activate" in low:
            hint_active = True
        return {
            "intent": "admin_users",
            "reply": (
                f"Showing **{len(users_out)}** user account(s). Toggle Activate/Deactivate directly below:"
                if users_out
                else "No matching user account found."
            ),
            "admin_users_card": {"users": users_out, "suggested_active": hint_active},
            "links": [{"label": "Open Admin Panel", "to": "/admin"}],
            "quick_actions": quick_actions,
        }

    # 2b. System settings (admin only)
    if any(k in low for k in ("system setting", "show setting", "update setting", "road factor", "repeat threshold", "warning days", "portal setting")) or low in ("settings",):
        if role != "admin":
            return _require_role_card("System Admin", role, quick_actions)
        rows = conn.execute("SELECT key, value, description, updated_at FROM settings ORDER BY key ASC").fetchall()
        settings_list = [dict(r) for r in rows]
        return {
            "intent": "admin_settings",
            "reply": f"Here are the **{len(settings_list)}** live system configuration setting(s). Edit and click **Save** to update immediately:",
            "admin_settings_card": {"settings": settings_list},
            "links": [{"label": "Open Admin Settings", "to": "/admin"}],
            "quick_actions": quick_actions,
        }

    # 3. Police / Admin Operations
    if any(k in low for k in ("expiring permit", "repeat offender", "expiring alert", "repeat complaint alert", "compliance alert", "expiring repeat")):
        if role not in ("police", "admin"):
            return _require_role_card("Shivamogga Traffic Police / Admin", role, quick_actions)
        alerts = get_system_alerts(conn)
        return {
            "intent": "police_alerts",
            "reply": (
                f"Found **{len(alerts['expiring_permits'])}** expiring/expired document alert(s) "
                f"(within {alerts['warning_days']} days) and **{len(alerts['repeat_offenders'])}** repeat-offender alert(s) "
                f"(≥{alerts['repeat_threshold']} complaints)."
            ),
            "police_alerts_card": alerts,
            "links": [
                {"label": "Open Permits Registry", "to": "/police/permits"},
                {"label": "Open Grievance Queue", "to": "/police/grievances"},
            ],
            "quick_actions": quick_actions,
        }

    dm_code = DRIVER_CODE_RE.search(raw)
    is_police_drv_cmd = any(
        k in low for k in (
            "pending driver", "pending approval", "approve driver", "suspend driver",
            "reject driver", "reactivate driver", "driver approval", "awaiting approval",
        )
    ) or (dm_code and any(k in low for k in ("approve", "suspend", "reject", "activate", "driver")))
    if is_police_drv_cmd:
        if role not in ("police", "admin"):
            return _require_role_card("Shivamogga Traffic Police / Admin", role, quick_actions)
        if dm_code:
            code = dm_code.group(1).upper()
            rows = conn.execute(
                """
                SELECT d.id, d.driver_code, u.full_name, d.registration_status,
                       v.vehicle_reg_number, v.permit_expiry, hs.name AS home_stand_name,
                       (SELECT COUNT(*) FROM grievances g WHERE g.driver_id = d.id AND g.status != 'dismissed') AS complaint_count
                FROM drivers d
                JOIN users u ON u.id = d.user_id
                LEFT JOIN vehicles v ON v.driver_id = d.id
                LEFT JOIN auto_stands hs ON hs.id = d.home_stand_id
                WHERE UPPER(d.driver_code) = ?
                """,
                (code,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT d.id, d.driver_code, u.full_name, d.registration_status,
                       v.vehicle_reg_number, v.permit_expiry, hs.name AS home_stand_name,
                       (SELECT COUNT(*) FROM grievances g WHERE g.driver_id = d.id AND g.status != 'dismissed') AS complaint_count
                FROM drivers d
                JOIN users u ON u.id = d.user_id
                LEFT JOIN vehicles v ON v.driver_id = d.id
                LEFT JOIN auto_stands hs ON hs.id = d.home_stand_id
                WHERE d.registration_status = 'pending'
                ORDER BY d.id ASC
                LIMIT 8
                """
            ).fetchall()
        drivers_out = []
        for r in rows:
            st = r["registration_status"]
            actions = ["approve", "reject"] if st == "pending" else (["suspend"] if st == "active" else ["approve"])
            drivers_out.append({**dict(r), "actions": actions})
        msg = (
            f"Here are **{len(drivers_out)}** driver record(s) ready for Traffic Police action:"
            if drivers_out
            else "No pending driver registrations found right now."
        )
        return {
            "intent": "police_pending_drivers",
            "reply": msg,
            "police_drivers_card": {"drivers": drivers_out},
            "links": [{"label": "Open Registrations", "to": "/police/registrations"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("download pdf", "export csv", "export pdf", "download report", "generate report", "police report", "csv report", "pdf report")) or low in ("report", "reports", "export"):
        if role not in ("police", "admin"):
            return _require_role_card("Shivamogga Traffic Police / Admin", role, quick_actions)
        return {
            "intent": "police_exports",
            "reply": "Here are your instant **Traffic Police compliance & operations exports** (PDF + 5 CSV datasets):",
            "exports_card": {
                "items": [
                    {"label": "PDF Operations Report", "format": "PDF", "path": "/api/police/reports/export.pdf", "filename": "nammaauto_shivamogga_report.pdf"},
                    {"label": "Trips CSV", "format": "CSV", "path": "/api/police/reports/export.csv?type=trips", "filename": "nammaauto_trips.csv"},
                    {"label": "Drivers CSV", "format": "CSV", "path": "/api/police/reports/export.csv?type=drivers", "filename": "nammaauto_drivers.csv"},
                    {"label": "Complaints CSV", "format": "CSV", "path": "/api/police/reports/export.csv?type=complaints", "filename": "nammaauto_complaints.csv"},
                    {"label": "Violations CSV", "format": "CSV", "path": "/api/police/reports/export.csv?type=violations", "filename": "nammaauto_violations.csv"},
                    {"label": "Fares CSV", "format": "CSV", "path": "/api/police/reports/export.csv?type=fares", "filename": "nammaauto_fares.csv"},
                ]
            },
            "links": [{"label": "Open Reports & Analytics", "to": "/police/reports"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("audit log", "audit trail", "recent activity", "system log")):
        if role not in ("police", "admin"):
            return _require_role_card("Shivamogga Traffic Police / Admin", role, quick_actions)
        rows = conn.execute(
            "SELECT id, actor_name, actor_role, action, entity_type, entity_id, details_json, created_at FROM audit_logs ORDER BY id DESC LIMIT 6"
        ).fetchall()
        logs = [
            {
                "id": r["id"],
                "actor_name": r["actor_name"],
                "actor_role": r["actor_role"],
                "action": r["action"],
                "entity_type": r["entity_type"],
                "entity_id": r["entity_id"],
                "details": json.loads(r["details_json"] or "{}"),
                "created_at": r["created_at"],
            }
            for r in rows
        ]
        return {
            "intent": "admin_audit",
            "reply": f"Showing the latest **{len(logs)}** immutable audit trail entries:",
            "audit_logs_card": {"items": logs},
            "links": [{"label": "Open Full Audit Trail", "to": "/admin"}] if role == "admin" else [{"label": "Open Police Dashboard", "to": "/police"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("police summary", "police live stat", "dashboard stat", "live stat", "command center stat", "police dashboard stat", "kpi")) or low in ("stats", "summary", "police stats"):
        if role not in ("police", "admin"):
            return _require_role_card("Shivamogga Traffic Police / Admin", role, quick_actions)
        total_drivers = conn.execute("SELECT COUNT(*) FROM drivers").fetchone()[0]
        active_drivers = conn.execute("SELECT COUNT(*) FROM drivers WHERE registration_status = 'active'").fetchone()[0]
        online_drivers = conn.execute("SELECT COUNT(*) FROM drivers WHERE registration_status = 'active' AND is_online = 1").fetchone()[0]
        pending_drivers = conn.execute("SELECT COUNT(*) FROM drivers WHERE registration_status = 'pending'").fetchone()[0]
        suspended_drivers = conn.execute("SELECT COUNT(*) FROM drivers WHERE registration_status = 'suspended'").fetchone()[0]
        total_vehicles = conn.execute("SELECT COUNT(*) FROM vehicles").fetchone()[0]
        total_trips = conn.execute("SELECT COUNT(*) FROM trips").fetchone()[0]
        completed_trips = conn.execute("SELECT COUNT(*) FROM trips WHERE status = 'completed'").fetchone()[0]
        rev_row = conn.execute(
            "SELECT COALESCE(SUM(final_fare), 0) AS rev, COALESCE(AVG(final_fare), 0) AS avg_f FROM trips WHERE status = 'completed'"
        ).fetchone()
        pending_complaints = conn.execute(
            "SELECT COUNT(*) FROM grievances WHERE status IN ('submitted','acknowledged','under_investigation')"
        ).fetchone()[0]
        resolved_complaints = conn.execute(
            "SELECT COUNT(*) FROM grievances WHERE status = 'resolved'"
        ).fetchone()[0]
        alerts = get_system_alerts(conn)
        kpi = {
            "total_drivers": int(total_drivers),
            "active_drivers": int(active_drivers),
            "online_drivers": int(online_drivers),
            "pending_drivers": int(pending_drivers),
            "suspended_drivers": int(suspended_drivers),
            "total_vehicles": int(total_vehicles),
            "total_trips": int(total_trips),
            "completed_trips": int(completed_trips),
            "total_revenue": round(float(rev_row["rev"] or 0), 2),
            "avg_fare": round(float(rev_row["avg_f"] or 0), 2),
            "pending_complaints": int(pending_complaints),
            "resolved_complaints": int(resolved_complaints),
            "expiring_alerts_count": len(alerts["expiring_permits"]),
            "repeat_offenders_count": len(alerts["repeat_offenders"]),
        }
        return {
            "intent": "police_summary",
            "reply": (
                f"Live **NammaAuto Shivamogga** snapshot: **{online_drivers}/{active_drivers}** active drivers online, "
                f"**{pending_drivers}** pending approval, **{completed_trips}/{total_trips}** trips completed "
                f"(₹{kpi['total_revenue']:.0f} revenue), **{pending_complaints}** open complaints."
            ),
            "police_kpi_card": kpi,
            "links": [{"label": "Open Police Command Center", "to": "/police"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("open complaint", "pending grievance", "open grievance", "police grievance", "pending complaint")):
        if role not in ("police", "admin"):
            return _require_role_card("Shivamogga Traffic Police / Admin", role, quick_actions)
        items = _open_grievances_card_data(conn)
        return {
            "intent": "police_grievances",
            "reply": f"There are **{len(items)}** open grievance(s) shown below — acknowledge or resolve directly:",
            "police_grievances_card": {"items": items},
            "links": [{"label": "Open Full Grievance Queue", "to": "/police/grievances"}],
            "quick_actions": quick_actions,
        }

    # 4. Driver Operations
    if any(k in low for k in ("go online", "go offline", "set available", "set unavailable", "toggle online", "offline mode", "online mode", "online offline")):
        if role != "driver":
            return {
                "intent": "driver_status",
                "requires_auth": role == "guest",
                "reply": "Online/Offline availability toggling is for **Driver** accounts. Sign in as a demo driver (e.g., `driver1@shivamogga.demo`) to toggle availability.",
                "links": [{"label": "Sign In as Driver", "to": "/login"}],
                "quick_actions": quick_actions,
            }
        drow = conn.execute(
            """
            SELECT d.id, d.driver_code, d.is_online, d.registration_status, v.vehicle_reg_number
            FROM drivers d
            LEFT JOIN vehicles v ON v.driver_id = d.id
            WHERE d.user_id = ?
            LIMIT 1
            """,
            (user["id"],),
        ).fetchone()
        if not drow:
            return {"intent": "driver_status", "reply": "No driver profile is linked to this account.", "quick_actions": quick_actions}
        desired = False if ("offline" in low or "unavailable" in low) else True
        if "online offline" in low or "toggle" in low:
            desired = not bool(drow["is_online"])
        return {
            "intent": "driver_status",
            "reply": (
                f"Ready to switch **{drow['driver_code']}** (`{drow['vehicle_reg_number'] or '-'}`) "
                f"to **{'ONLINE' if desired else 'OFFLINE'}**?"
            ),
            "driver_toggle_card": {
                "desired_online": desired,
                "current_online": bool(drow["is_online"]),
                "driver_code": drow["driver_code"],
                "registration_status": drow["registration_status"],
                "vehicle_reg_number": drow["vehicle_reg_number"],
            },
            "links": [{"label": "Open Driver Dashboard", "to": "/driver"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("report issue", "operational issue", "stand issue")):
        if role != "driver":
            return {
                "intent": "driver_issue",
                "requires_auth": role == "guest",
                "reply": "Operational stand/meter issue reporting is for **Driver** accounts. Citizens can file safety/fare complaints in the Grievance Portal.",
                "links": [{"label": "Open Grievance Portal", "to": "/grievances"}],
                "quick_actions": quick_actions,
            }
        desc = re.sub(r"^\s*(?:please\s+)?(?:report\s+issue|operational\s+issue|stand\s+issue)\s*[:\-]?\s*", "", raw, flags=re.IGNORECASE).strip()
        if not desc:
            desc = "Operational issue reported via Turbo."
        issue_type = "meter" if "meter" in low else ("stand" if "stand" in low else ("vehicle" if "vehicle" in low else "other"))
        return {
            "intent": "driver_issue",
            "reply": "Review and click **Submit Issue** below to alert Shivamogga Traffic Police:",
            "driver_issue_draft": {"issue_type": issue_type, "description": desc},
            "links": [{"label": "Open Driver Dashboard", "to": "/driver"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("renew permit", "request renewal", "permit renewal", "renew licence", "renew license")):
        if role != "driver":
            return {
                "intent": "driver_renew",
                "requires_auth": role == "guest",
                "reply": "Permit/licence renewal requests are for **Driver** accounts. Traffic Police can manage permits in the Permits Registry.",
                "links": [{"label": "Open Permits Registry", "to": "/police/permits"}] if role in ("police", "admin") else [{"label": "Sign In as Driver", "to": "/login"}],
                "quick_actions": quick_actions,
            }
        notes = re.sub(r"^\s*(?:please\s+)?(?:renew\s+permit|request\s+renewal|permit\s+renewal|renew\s+licen[cs]e)\s*[:\-]?\s*", "", raw, flags=re.IGNORECASE).strip()
        return {
            "intent": "driver_renew",
            "reply": "Click **Submit Renewal Request** below to notify Traffic Police for your permit/document renewal:",
            "driver_renew_draft": {"notes": notes or "Requesting permit/document renewal via Turbo."},
            "links": [{"label": "Open Driver Dashboard", "to": "/driver"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("ride request", "incoming booking", "incoming ride", "accept trip", "start trip", "complete trip", "active request", "pending ride")):
        if role != "driver":
            return {
                "intent": "driver_requests",
                "requires_auth": role == "guest",
                "reply": "Incoming ride controls are for **Driver** accounts. Sign in as a driver to accept, start, or complete trips.",
                "links": [{"label": "Sign In as Driver", "to": "/login"}],
                "quick_actions": quick_actions,
            }
        drv = conn.execute("SELECT id, driver_code FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
        if not drv:
            return {"intent": "driver_requests", "reply": "No driver profile linked to this account.", "quick_actions": quick_actions}
        rows = conn.execute(
            """
            SELECT t.id, t.trip_ref, t.pickup_name, t.drop_name, t.status,
                   t.estimated_fare, t.final_fare, t.distance_km, pu.full_name AS passenger_name
            FROM trips t
            JOIN users pu ON pu.id = t.passenger_id
            WHERE t.driver_id = ? AND t.status IN ('requested','accepted','arrived','in_progress')
            ORDER BY t.id DESC LIMIT 5
            """,
            (drv["id"],),
        ).fetchall()
        trips_out = []
        for r in rows:
            st = r["status"]
            actions = ["accept", "reject"] if st == "requested" else (["start"] if st in ("accepted", "arrived") else ["complete"])
            trips_out.append({**dict(r), "actions": actions})
        return {
            "intent": "driver_requests",
            "reply": (
                f"You have **{len(trips_out)}** active/incoming trip(s) — use the inline buttons below:"
                if trips_out
                else "No incoming or active ride requests right now. Make sure you are **Online** to receive bookings."
            ),
            "driver_trips_card": {"driver_code": drv["driver_code"], "trips": trips_out},
            "links": [{"label": "Open Driver Trips", "to": "/driver/trips"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("my earning", "driver stat", "driver summary", "my permit", "my qr")) or (role == "driver" and low in ("earnings", "permit", "qr")):
        if role != "driver":
            return {
                "intent": "driver_summary",
                "requires_auth": role == "guest",
                "reply": "Driver earnings, permit countdown, and personal QR card are available after signing in as a **Driver**.",
                "links": [{"label": "Sign In as Driver", "to": "/login"}],
                "quick_actions": quick_actions,
            }
        drow = conn.execute(
            """
            SELECT d.*, u.full_name, v.vehicle_reg_number, v.permit_number, v.permit_expiry
            FROM drivers d
            JOIN users u ON u.id = d.user_id
            LEFT JOIN vehicles v ON v.driver_id = d.id
            WHERE d.user_id = ?
            LIMIT 1
            """,
            (user["id"],),
        ).fetchone()
        if not drow:
            return {"intent": "driver_summary", "reply": "No driver profile found for your account.", "quick_actions": quick_actions}
        completed = conn.execute("SELECT COUNT(*) FROM trips WHERE driver_id = ? AND status = 'completed'", (drow["id"],)).fetchone()[0]
        earnings = conn.execute("SELECT COALESCE(SUM(final_fare), 0) FROM trips WHERE driver_id = ? AND status = 'completed'", (drow["id"],)).fetchone()[0]
        p_status, p_days = compute_permit_status(
            drow["permit_expiry"],
            "suspended" if drow["registration_status"] == "suspended" else "active",
        )
        alerts = get_driver_alerts(conn, drow["id"])
        return {
            "intent": "driver_summary",
            "reply": (
                f"**{drow['full_name']}** (`{drow['driver_code']}`): **{completed}** completed trips, "
                f"**₹{float(earnings or 0):.0f}** total earnings, rating **{float(drow['rating_avg'] or 0):.1f}/5**, "
                f"permit **{p_status.replace('_', ' ').upper()}**."
            ),
            "driver_summary_card": {
                "driver_code": drow["driver_code"],
                "driver_name": drow["full_name"],
                "vehicle_reg_number": drow["vehicle_reg_number"],
                "registration_status": drow["registration_status"],
                "is_online": bool(drow["is_online"]),
                "completed_trips": int(completed),
                "total_earnings": round(float(earnings or 0), 2),
                "rating_avg": round(float(drow["rating_avg"] or 4.5), 2),
                "permit_number": drow["permit_number"],
                "permit_expiry": drow["permit_expiry"],
                "permit_status": p_status,
                "permit_days_left": p_days,
                "qr_token": drow["qr_token"],
                "qr_image_url": f"/api/qr/{drow['qr_token']}.png",
                "verify_path": f"/verify/{drow['qr_token']}",
                "alerts": alerts,
            },
            "links": [{"label": "Open Printable QR Card", "to": "/driver/qr"}],
            "quick_actions": quick_actions,
        }

    # 5. Website Knowledge Base (checked BEFORE booking/fare/verify so "how does fare work" hits site_guide!)
    knowledge = _match_site_knowledge(raw, low)
    if knowledge is not None:
        return {
            "intent": "site_guide",
            "reply": f"**{knowledge['title']}**\n{knowledge['summary']}",
            "knowledge_card": knowledge,
            "links": knowledge.get("links", _role_links(role)),
            "quick_actions": quick_actions,
            "engine_note": "Turbo's built-in knowledge base reflects the live NammaAuto Shivamogga architecture.",
        }

    # 6. Passenger / Shared Action Intents
    if any(k in low for k in ("cancel my trip", "cancel trip", "cancel active trip", "cancel booking", "cancel ride", "cancel auto")):
        if not user:
            return {
                "intent": "trip_cancel",
                "requires_auth": True,
                "reply": "Please **sign in** so I can locate your unstarted trip and cancel it safely.",
                "links": [{"label": "Sign In", "to": "/login"}],
                "quick_actions": quick_actions,
            }
        tm_c = TRIP_REF_RE.search(raw)
        if tm_c:
            ref = tm_c.group(1).upper()
            row = conn.execute(
                """
                SELECT t.*, du.full_name AS driver_name, v.vehicle_reg_number
                FROM trips t
                LEFT JOIN drivers d ON d.id = t.driver_id
                LEFT JOIN users du ON du.id = d.user_id
                LEFT JOIN vehicles v ON v.id = t.vehicle_id
                WHERE UPPER(t.trip_ref) = ? AND (t.passenger_id = ? OR ? IN ('police','admin'))
                LIMIT 1
                """,
                (ref, user["id"], role),
            ).fetchone()
        else:
            clause = "t.status IN ('requested','accepted','arrived')" if role in ("police", "admin") else "t.passenger_id = ? AND t.status IN ('requested','accepted','arrived')"
            params: tuple[Any, ...] = () if role in ("police", "admin") else (user["id"],)
            row = conn.execute(
                f"""
                SELECT t.*, du.full_name AS driver_name, v.vehicle_reg_number
                FROM trips t
                LEFT JOIN drivers d ON d.id = t.driver_id
                LEFT JOIN users du ON du.id = d.user_id
                LEFT JOIN vehicles v ON v.id = t.vehicle_id
                WHERE {clause}
                ORDER BY t.id DESC LIMIT 1
                """,
                params,
            ).fetchone()
        if not row:
            return {
                "intent": "trip_cancel",
                "reply": "You don't have any unstarted trip (`requested`/`accepted`/`arrived`) that can be cancelled right now.",
                "links": [{"label": "View My Trips", "to": "/trips"}],
                "quick_actions": quick_actions,
            }
        if row["status"] not in ("requested", "accepted", "arrived"):
            return {
                "intent": "trip_cancel",
                "reply": f"Trip **{row['trip_ref']}** is currently **{row['status']}** and cannot be cancelled.",
                "links": [{"label": "View My Trips", "to": "/trips"}],
                "quick_actions": quick_actions,
            }
        return {
            "intent": "trip_cancel",
            "reply": f"Confirm cancellation for trip **{row['trip_ref']}** ({row['pickup_name']} → {row['drop_name']}):",
            "trip_action_card": {
                "action": "cancel",
                "trip_id": row["id"],
                "trip_ref": row["trip_ref"],
                "pickup_name": row["pickup_name"],
                "drop_name": row["drop_name"],
                "status": row["status"],
                "estimated_fare": row["estimated_fare"],
                "final_fare": row["final_fare"],
                "driver_name": row["driver_name"],
                "vehicle_reg_number": row["vehicle_reg_number"],
            },
            "links": [{"label": "View My Trips", "to": "/trips"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("rate my trip", "rate trip", "give feedback", "review my trip", "review my ride", "leave feedback")) or bool(RATING_RE.search(raw)):
        if not user:
            return {
                "intent": "trip_feedback",
                "requires_auth": True,
                "reply": "Please **sign in** so I can link your rating and feedback to your completed trip.",
                "links": [{"label": "Sign In", "to": "/login"}],
                "quick_actions": quick_actions,
            }
        rating, comment = _extract_rating_and_comment(raw)
        row = conn.execute(
            """
            SELECT t.*, du.full_name AS driver_name, v.vehicle_reg_number
            FROM trips t
            LEFT JOIN drivers d ON d.id = t.driver_id
            LEFT JOIN users du ON du.id = d.user_id
            LEFT JOIN vehicles v ON v.id = t.vehicle_id
            LEFT JOIN feedback f ON f.trip_id = t.id
            WHERE t.passenger_id = ? AND t.status = 'completed' AND f.id IS NULL
            ORDER BY t.id DESC LIMIT 1
            """,
            (user["id"],),
        ).fetchone()
        if not row:
            row = conn.execute(
                """
                SELECT t.*, du.full_name AS driver_name, v.vehicle_reg_number
                FROM trips t
                LEFT JOIN drivers d ON d.id = t.driver_id
                LEFT JOIN users du ON du.id = d.user_id
                LEFT JOIN vehicles v ON v.id = t.vehicle_id
                WHERE t.passenger_id = ? AND t.status = 'completed'
                ORDER BY t.id DESC LIMIT 1
                """,
                (user["id"],),
            ).fetchone()
        if not row:
            return {
                "intent": "trip_feedback",
                "reply": "You don't have any completed trips available to rate yet.",
                "links": [{"label": "View My Trips", "to": "/trips"}],
                "quick_actions": quick_actions,
            }
        return {
            "intent": "trip_feedback",
            "reply": f"Submit your rating & feedback for **{row['trip_ref']}** ({row['driver_name'] or 'Driver'} • `{row['vehicle_reg_number'] or '-'}`):",
            "feedback_draft": {
                "trip_id": row["id"],
                "trip_ref": row["trip_ref"],
                "pickup_name": row["pickup_name"],
                "drop_name": row["drop_name"],
                "driver_name": row["driver_name"],
                "vehicle_reg_number": row["vehicle_reg_number"],
                "final_fare": row["final_fare"],
                "rating": rating,
                "comment": comment,
            },
            "links": [{"label": "View My Trips", "to": "/trips"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("mark all read", "mark notifications read", "notification", "my alert", "unread alert")) or low in ("alerts",):
        if not user:
            return {
                "intent": "notifications",
                "requires_auth": True,
                "reply": "Please **sign in** to view your notifications and alerts.",
                "links": [{"label": "Sign In", "to": "/login"}],
                "quick_actions": quick_actions,
            }
        if role == "admin":
            rows = conn.execute(
                "SELECT * FROM notifications WHERE user_id = ? OR target_role IN ('admin','police') ORDER BY id DESC LIMIT 5",
                (user["id"],),
            ).fetchall()
            unread = conn.execute(
                "SELECT COUNT(*) FROM notifications WHERE (user_id = ? OR target_role IN ('admin','police')) AND is_read = 0",
                (user["id"],),
            ).fetchone()[0]
        else:
            rows = conn.execute(
                "SELECT * FROM notifications WHERE user_id = ? OR target_role = ? ORDER BY id DESC LIMIT 5",
                (user["id"], role),
            ).fetchall()
            unread = conn.execute(
                "SELECT COUNT(*) FROM notifications WHERE (user_id = ? OR target_role = ?) AND is_read = 0",
                (user["id"], role),
            ).fetchone()[0]
        mark_all = "mark" in low and "read" in low
        items = [{**dict(r), "is_read": bool(r["is_read"])} for r in rows]
        return {
            "intent": "notifications",
            "reply": (
                "Click **Mark All Read** below to clear your unread notifications:"
                if mark_all
                else f"You have **{int(unread)}** unread notification(s). Showing latest {len(items)}:"
            ),
            "notifications_card": {
                "unread_count": int(unread),
                "items": items,
                "mark_all_read": mark_all,
            },
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("my complaint", "my grievance", "list complaint", "list grievance", "show complaint", "show grievance")):
        if not user:
            return {
                "intent": "my_grievances",
                "requires_auth": True,
                "reply": "Please **sign in** to view your submitted complaints, or enter a `SMG-CMP-...` reference number to track anonymously.",
                "links": [{"label": "Open Grievance Portal", "to": "/grievances"}],
                "quick_actions": quick_actions,
            }
        if role in ("police", "admin"):
            items = _open_grievances_card_data(conn)
            return {
                "intent": "my_grievances",
                "reply": f"Showing **{len(items)}** open complaint(s) from the Traffic Police queue:",
                "police_grievances_card": {"items": items},
                "links": [{"label": "Open Full Grievance Queue", "to": "/police/grievances"}],
                "quick_actions": quick_actions,
            }
        rows = conn.execute(
            "SELECT id, complaint_ref, category, severity, status, description, resolution_summary, created_at FROM grievances WHERE reporter_user_id = ? ORDER BY id DESC LIMIT 5",
            (user["id"],),
        ).fetchall()
        glist = [dict(r) for r in rows]
        if not glist:
            return {
                "intent": "my_grievances",
                "reply": "You haven't submitted any grievances yet.",
                "links": [{"label": "Open Grievance Portal", "to": "/grievances"}],
                "quick_actions": quick_actions,
            }
        return {
            "intent": "my_grievances",
            "reply": f"Here are your **{len(glist)}** most recent complaint(s):",
            "grievances_list": glist,
            "links": [{"label": "Open Grievance Portal", "to": "/grievances"}],
            "quick_actions": quick_actions,
        }

    if any(k in low for k in ("fare chart", "current fare", "minimum fare", "night charge", "night surcharge", "per km rate", "tariff", "rate card", "fare rule", "standard fare")):
        rule = get_active_fare_rule(conn)
        return {
            "intent": "fare_chart",
            "reply": (
                f"Official **Shivamogga Traffic Police Standardized Fare Chart** (Rule **v{rule['version']} — {rule['label']}**): "
                f"Minimum **₹{rule['minimum_fare']:.0f}** for first **{rule['base_distance_km']} km**, "
                f"then **₹{rule['per_km_rate']:.2f}/km**, night surcharge **{rule['night_surcharge_pct']:.0f}%** "
                f"({rule['night_start_hour']:02d}:00–{rule['night_end_hour']:02d}:00)."
            ),
            "fare_rule_card": {
                "version": rule["version"],
                "label": rule["label"],
                "minimum_fare": rule["minimum_fare"],
                "base_distance_km": rule["base_distance_km"],
                "per_km_rate": rule["per_km_rate"],
                "night_surcharge_pct": rule["night_surcharge_pct"],
                "night_start_hour": rule["night_start_hour"],
                "night_end_hour": rule["night_end_hour"],
                "waiting_per_min": rule["waiting_per_min"],
                "luggage_fee": rule["luggage_fee"],
                "prepaid_fee": rule["prepaid_fee"],
                "max_distance_km": rule["max_distance_km"],
                "over_distance_fine_amount": rule["over_distance_fine_amount"],
                "effective_from": rule["effective_from"],
                "notes": rule.get("notes", ""),
            },
            "links": [
                {"label": "Open Fare Calculator", "to": "/fare-calculator"},
                {"label": "Book Prepaid Auto", "to": "/book"},
            ],
            "quick_actions": quick_actions,
        }

    # 7. Quick Navigate intent
    nm = NAV_VERB_RE.match(raw)
    if nm:
        target_frag = _norm(nm.group(1))
        if not any(kw in target_frag for kw in ("kuvempu", "university", "bus stand", "railway", "mcgann", "airport", "bhadravathi", "sahyadri", "jnnce", "gopi", "durgigudi")):
            matched_page = None
            for pg in NAV_PAGES:
                if any(alias in target_frag or target_frag == alias for alias in sorted(pg["aliases"], key=len, reverse=True)):
                    matched_page = pg
                    break
            if matched_page:
                allowed = matched_page["roles"]
                if allowed and role not in allowed:
                    return {
                        "intent": "access_denied",
                        "requires_auth": role == "guest",
                        "reply": (
                            f"**{matched_page['label']}** requires role: **{', '.join(allowed)}**. "
                            f"Please sign in with an authorized account to open it."
                        ),
                        "links": [{"label": "Sign In / Switch Role", "to": "/login"}],
                        "quick_actions": quick_actions,
                    }
                return {
                    "intent": "navigate",
                    "reply": f"Opening **{matched_page['label']}** (`{matched_page['path']}`).",
                    "navigate_to": matched_page["path"],
                    "navigate_label": matched_page["label"],
                    "links": [{"label": f"Open {matched_page['label']}", "to": matched_page["path"]}],
                    "quick_actions": quick_actions,
                }

    # 8. Verify driver/vehicle by QR token or KA-14 registration number
    qm = QR_TOKEN_RE.search(raw)
    vm = VEHICLE_REG_RE.search(raw)
    if qm or (vm and not any(k in low for k in ("complain", "overcharg", "refus", "rude", "unsafe", "harass", "cheat", "report", "scam"))) or any(k in low for k in ("verify ", "check qr", "scan qr", "check auto", "check driver")):
        token_or_reg = None
        if qm:
            token_or_reg = qm.group(1).upper()
        elif vm:
            token_or_reg = re.sub(r"[\s\-]", "", vm.group(1).upper())

        if token_or_reg:
            row = conn.execute(
                """
                SELECT d.*, u.full_name, u.phone, v.vehicle_reg_number, v.vehicle_type,
                       v.fuel_type, v.permit_expiry, v.qr_token AS vehicle_qr_token,
                       s.name AS home_stand_name
                FROM drivers d
                JOIN users u ON u.id = d.user_id
                LEFT JOIN vehicles v ON v.driver_id = d.id
                LEFT JOIN auto_stands s ON s.id = d.home_stand_id
                WHERE UPPER(d.qr_token) = ?
                   OR UPPER(v.qr_token) = ?
                   OR UPPER(REPLACE(REPLACE(v.vehicle_reg_number, '-', ''), ' ', '')) = ?
                LIMIT 1
                """,
                (token_or_reg, token_or_reg, token_or_reg),
            ).fetchone()
            if not row:
                return {
                    "intent": "verify_qr",
                    "reply": f"**Warning — Unauthorised / Unknown QR or Auto (`{token_or_reg}`):** No matching record exists in Shivamogga Traffic Police registry.",
                    "verification_card": {
                        "verified": False,
                        "qr_token": token_or_reg,
                        "verification_badge": "UNAUTHORISED",
                        "message": "Not found in authorized registry. Do not board without verification.",
                    },
                    "links": [{"label": "Open QR Verify & Report Mismatch", "to": "/verify"}],
                    "quick_actions": quick_actions,
                }
            p_status, days_left = compute_permit_status(row["permit_expiry"]) if row["permit_expiry"] else ("expired", -1)
            reg_status = row["registration_status"]
            badge = "ACTIVE" if reg_status == "active" and p_status in ("active", "expiring_soon") else (
                "SUSPENDED" if reg_status == "suspended" else ("EXPIRED" if p_status == "expired" or reg_status == "expired" else reg_status.upper())
            )
            return {
                "intent": "verify_qr",
                "reply": f"Verification result for **{row['full_name']}** (`{row['vehicle_reg_number'] or 'N/A'}`): **{badge}**.",
                "verification_card": {
                    "verified": badge == "ACTIVE",
                    "qr_token": row["qr_token"],
                    "driver_code": row["driver_code"],
                    "full_name": row["full_name"],
                    "photo_url": f"/api/public/driver-photo/{row['driver_code']}",
                    "masked_phone": mask_phone(row["phone"]),
                    "masked_license": mask_license(row["license_number"]),
                    "vehicle_reg_number": row["vehicle_reg_number"],
                    "vehicle_type": row["vehicle_type"],
                    "home_stand_name": row["home_stand_name"],
                    "registration_status": reg_status,
                    "permit_status": p_status,
                    "permit_expiry": row["permit_expiry"],
                    "permit_days_left": days_left,
                    "verification_badge": badge,
                    "rating_avg": row["rating_avg"],
                },
                "links": [{"label": "Open Full Verification Page", "to": f"/verify/{row['qr_token']}"}],
                "quick_actions": quick_actions,
            }

    # 9. Specific trip / ticket lookup
    tm = TRIP_REF_RE.search(raw)
    if tm or any(k in low for k in ("my trip", "my ticket", "last ticket", "latest ticket", "last trip", "booking status", "trip history")):
        if not user:
            return {
                "intent": "my_trips",
                "reply": "Please **sign in** (or click Demo Passenger login) so I can safely fetch your personal trips and prepaid tickets.",
                "requires_auth": True,
                "links": [{"label": "Sign In / Demo Login", "to": "/login"}],
                "quick_actions": quick_actions,
            }
        ref = tm.group(1).upper() if tm else None
        if ref:
            rows = conn.execute(
                """
                SELECT t.*, d.driver_code, d.qr_token AS driver_qr_token,
                       du.full_name AS driver_name, v.vehicle_reg_number
                FROM trips t
                LEFT JOIN drivers d ON d.id = t.driver_id
                LEFT JOIN users du ON du.id = d.user_id
                LEFT JOIN vehicles v ON v.id = t.vehicle_id
                WHERE (UPPER(t.trip_ref) = ? OR UPPER(t.ticket_code) = ?)
                  AND (t.passenger_id = ? OR ? IN ('police','admin'))
                ORDER BY t.id DESC LIMIT 3
                """,
                (ref, ref, user["id"], role),
            ).fetchall()
        elif role in ("police", "admin"):
            rows = conn.execute(
                """
                SELECT t.*, d.driver_code, d.qr_token AS driver_qr_token,
                       du.full_name AS driver_name, v.vehicle_reg_number
                FROM trips t
                LEFT JOIN drivers d ON d.id = t.driver_id
                LEFT JOIN users du ON du.id = d.user_id
                LEFT JOIN vehicles v ON v.id = t.vehicle_id
                ORDER BY t.id DESC LIMIT 4
                """
            ).fetchall()
        elif role == "driver":
            rows = conn.execute(
                """
                SELECT t.*, d.driver_code, d.qr_token AS driver_qr_token,
                       du.full_name AS driver_name, v.vehicle_reg_number
                FROM trips t
                JOIN drivers d ON d.id = t.driver_id
                LEFT JOIN users du ON du.id = d.user_id
                LEFT JOIN vehicles v ON v.id = t.vehicle_id
                WHERE d.user_id = ?
                ORDER BY t.id DESC LIMIT 4
                """,
                (user["id"],),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT t.*, d.driver_code, d.qr_token AS driver_qr_token,
                       du.full_name AS driver_name, v.vehicle_reg_number
                FROM trips t
                LEFT JOIN drivers d ON d.id = t.driver_id
                LEFT JOIN users du ON du.id = d.user_id
                LEFT JOIN vehicles v ON v.id = t.vehicle_id
                WHERE t.passenger_id = ?
                ORDER BY t.id DESC LIMIT 4
                """,
                (user["id"],),
            ).fetchall()

        trips_out = [
            {
                "id": r["id"],
                "trip_ref": r["trip_ref"],
                "ticket_code": r["ticket_code"],
                "pickup_name": r["pickup_name"],
                "drop_name": r["drop_name"],
                "final_fare": r["final_fare"],
                "status": r["status"],
                "payment_status": r["payment_status"],
                "driver_name": r["driver_name"],
                "vehicle_reg_number": r["vehicle_reg_number"],
                "driver_qr_token": r["driver_qr_token"],
                "requested_at": r["requested_at"],
            }
            for r in rows
        ]
        if not trips_out:
            return {
                "intent": "my_trips",
                "reply": "You don't have any matching trips yet. Tell me a starting place and destination and I'll book one for you!",
                "quick_actions": quick_actions,
            }
        return {
            "intent": "my_trips",
            "reply": f"Here are your **{len(trips_out)}** most recent trip(s) and ticket downloads:",
            "trips_list": trips_out,
            "links": [{"label": "View All Trips & Receipts", "to": "/trips" if role == "passenger" else "/driver/trips"}],
            "quick_actions": quick_actions,
        }

    # 10. Grievance / Complaint reporting intent
    if any(k in low for k in ("complain", "complaint", "grievance", "overcharg", "refus", "rude", "unsafe", "harass", "cheat", "report driver", "scam", "extra money", "file complaint")):
        analysis = classify_complaint(raw)
        charged = _extract_amount(raw)
        tm_ref = TRIP_REF_RE.search(raw)
        vm_ref = VEHICLE_REG_RE.search(raw)
        dm_ref = DRIVER_CODE_RE.search(raw)
        vreg_clean = re.sub(r"\s+", "-", vm_ref.group(1).upper()) if vm_ref else None
        draft = {
            "description": raw,
            "category": analysis["category"],
            "severity": analysis["severity"],
            "confidence": analysis["confidence"],
            "matched_keywords": analysis["matched_keywords"],
            "note": analysis["note"],
            "charged_amount": charged,
            "trip_ref": tm_ref.group(1).upper() if tm_ref else None,
            "vehicle_reg_number": vreg_clean,
            "driver_code": dm_ref.group(1).upper() if dm_ref else None,
        }
        return {
            "intent": "grievance_report",
            "reply": (
                f"I'm sorry you experienced that. Turbo's AI-assisted triage classified this as "
                f"**{analysis['category'].replace('_', ' ').title()}** (severity: **{analysis['severity'].upper()}**, "
                f"confidence: **{int(analysis['confidence'] * 100)}%**)"
                + (f" — detected charged amount **₹{charged:.0f}**." if charged else ".")
                + "\nReview and click **Submit Complaint Now** below, or attach evidence photos in the Grievance Portal."
            ),
            "ai_triage": analysis,
            "grievance_draft": draft,
            "links": [{"label": "File Grievance with Evidence", "to": "/grievances"}],
            "quick_actions": quick_actions,
            "engine_note": analysis["note"],
        }

    # 11. Booking or Fare Calculation intent
    has_booking_words = any(
        w in low for w in ("book", "ride", "auto", "trip", "take me", "go from", "travel", "drop me", "pickup", "ticket", "pay")
    )
    has_fare_words = any(w in low for w in ("fare", "price", "cost", "charge", "rate", "how much", "estimate", "calculate"))
    has_route_sep = bool(re.search(r"\bto\b|->|→", raw, re.IGNORECASE))

    if has_booking_words or has_fare_words or has_route_sep:
        pickup, drop = _extract_places_in_order(raw, places)
        if pickup and drop:
            is_night, luggage, wait_mins = _extract_optional_trip_params(raw)
            draft = _build_booking_draft(
                conn,
                pickup,
                drop,
                user=user,
                is_night=is_night,
                luggage_count=luggage,
                wait_minutes=wait_mins,
            )
            intent = "fare_check" if (has_fare_words and not has_booking_words) else "booking"
            fare_total = draft["fare"]["total_fare"]
            dist_km = draft["fare"]["distance_km"]
            drv_text = (
                f"Nearest online verified auto: **{draft['matched_driver_preview']['name']}** (`{draft['matched_driver_preview']['vehicle_reg_number']}`)"
                if draft["matched_driver_preview"]
                else "No drivers are currently online right now — booking will queue for the next available verified auto."
            )
            payer_line = (
                f"Paying as: **{draft['payer_info']['name']}** (`{draft['payer_info']['email']}`)"
                if draft["payer_info"]["authenticated"] and draft["payer_info"]["can_pay"]
                else draft["payer_info"]["note"]
            )
            limit_line = (
                f"\n\n⚠️ **Over-Distance Warning:** This route is **{dist_km:.2f} km**, exceeding the "
                f"**{draft['fare']['max_distance_km']:.0f} km** auto-rickshaw limit by "
                f"**{draft['fare']['excess_distance_km']:.2f} km**. A **₹{draft['fare']['over_distance_fine']:.0f} "
                f"Traffic Police fine** applies automatically upon trip completion."
                if draft["fare"].get("exceeds_max_distance")
                else ""
            )
            reply = (
                f"Turbo prepared your prepaid trip from **{pickup['name']}** to **{drop['name']}**!\n"
                f"Estimated road distance: **{dist_km:.2f} km** • Official standardized fare: **₹{fare_total:.2f}** (Rule v{draft['fare']['fare_rule_version']}).\n"
                f"{drv_text}\n{payer_line}{limit_line}\n\n"
                f"Click **Pay ₹{fare_total:.0f} Online** below to complete simulated demo payment and instantly generate your prepaid ticket & QR pass."
            )
            q_actions = [
                {"label": "Change to Night Fare", "message": f"Book from {pickup['name']} to {drop['name']} at night"},
                {"label": "Add 2 Bags", "message": f"Book from {pickup['name']} to {drop['name']} with 2 bags"},
            ]
            if draft["fare"].get("exceeds_max_distance"):
                q_actions.insert(0, {"label": "Legal ≤10 km: Bus Stand → Railway", "message": "Book from City Bus Stand to Railway Station"})
            else:
                q_actions.append({"label": "Prepaid Auto Stands", "message": "Show authorized auto stands"})
            return {
                "intent": intent,
                "reply": reply,
                "booking_draft": draft,
                "links": [{"label": "Open Full Booking Screen", "to": "/book"}],
                "quick_actions": q_actions,
                "engine_note": "Fare calculated via real Shivamogga standardized rule (Haversine × road tortuosity factor). Payment step is simulated for hackathon demo.",
            }
        if any(w in low for w in ("book", "ride", "take me", "travel", "fare", "cost", "price", "ticket")):
            if pickup and not drop:
                return {
                    "intent": "booking_clarify",
                    "reply": f"Got pickup at **{pickup['name']}**! Where would you like to go? For example: *\"from {pickup['name']} to JNNCE College\"*.",
                    "quick_actions": [
                        {"label": f"{pickup['name']} → JNNCE College", "message": f"Book from {pickup['name']} to JNNCE College"},
                        {"label": f"{pickup['name']} → Railway Station", "message": f"Book from {pickup['name']} to Railway Station"},
                        {"label": f"{pickup['name']} → McGann Hospital", "message": f"Book from {pickup['name']} to McGann Hospital"},
                    ],
                }
            if drop and not pickup:
                return {
                    "intent": "booking_clarify",
                    "reply": f"Got destination **{drop['name']}**! Which starting point or auto stand should I pick you up from?",
                    "quick_actions": [
                        {"label": f"City Bus Stand → {drop['name']}", "message": f"Book from City Bus Stand to {drop['name']}"},
                        {"label": f"Railway Station → {drop['name']}", "message": f"Book from Railway Station to {drop['name']}"},
                        {"label": f"Gopi Circle → {drop['name']}", "message": f"Book from Gopi Circle to {drop['name']}"},
                    ],
                }
            return {
                "intent": "booking_clarify",
                "reply": (
                    "Sure! Just tell **Turbo** your starting place and destination in Shivamogga — for example:\n"
                    "• *\"Book from City Bus Stand to JNNCE College\"*\n"
                    "• *\"From Railway Station to McGann Hospital\"*\n"
                    "• *\"Fare from Gopi Circle to Airport\"*"
                ),
                "quick_actions": quick_actions,
            }

    # 12. Auto stands / nearby prepaid stands
    if any(k in low for k in ("stand", "stands", "booth", "nearest", "location", "map", "where")):
        stand_rows = conn.execute(
            """
            SELECT s.id, s.code, s.name, s.area, s.is_prepaid, s.operating_hours, s.capacity,
                   COUNT(CASE WHEN d.is_online = 1 AND d.registration_status = 'active' THEN 1 END) AS available_autos
            FROM auto_stands s
            LEFT JOIN drivers d ON d.current_stand_id = s.id
            GROUP BY s.id
            ORDER BY s.is_prepaid DESC, available_autos DESC, s.id ASC
            LIMIT 6
            """
        ).fetchall()
        stands_list = [dict(r) for r in stand_rows]
        return {
            "intent": "stands",
            "reply": "Here are the top authorized prepaid auto stands in Shivamogga with live online auto counts:",
            "stands_list": stands_list,
            "links": [{"label": "Open Interactive Stands Map", "to": "/stands"}],
            "quick_actions": quick_actions,
        }

    # 13. Greeting / Help / Role-guided assistant
    if any(k in low for k in ("hi", "hello", "hey", "namaskara", "help", "guide", "what can you do", "menu")):
        return {
            "intent": "help",
            "reply": (
                "Namaskara! I'm **Turbo**, your auto-rickshaw write-and-speak AI copilot for **NammaAuto Shivamogga**. I know the whole website and execute tasks across every role:\n"
                "• **Book, Pay & Ticket:** *\"Book from City Bus Stand to JNNCE College\"*\n"
                "• **Fare Chart & Website Guide:** *\"Show current fare chart\"*, *\"Website guide\"*, *\"How does QR privacy work?\"*\n"
                "• **Trips & Safety:** *\"Cancel my trip\"*, *\"Rate 5 stars great driver\"*, *\"Driver overcharged me ₹250\"*, *\"Verify NMA-DRV-4821-ACT\"*\n"
                "• **Driver, Police & Admin:** *\"Go online\"*, *\"Police live stats\"*, *\"Pending drivers\"*, *\"Manage users\"*, *\"System settings\"*"
            ),
            "links": _role_links(role),
            "quick_actions": quick_actions,
            "engine_note": "Deterministic assistant backed by live database services. Simulated payment gateway for demo.",
        }

    # Default helpful fallback
    return {
        "intent": "fallback",
        "reply": (
            "**Turbo** can book prepaid autos, explain any feature of NammaAuto Shivamogga, check the fare chart, "
            "cancel/rate trips, verify any driver/auto (`KA-14-...`), file/track grievances, and run role-authorized Driver, Police or Admin actions.\n"
            "Try a quick chip below, tap the mic to speak, or ask: **\"Website guide\"** or **\"Book from City Bus Stand to JNNCE College\"**."
        ),
        "links": _role_links(role),
        "quick_actions": quick_actions,
    }


def handle_bot_message(
    conn: sqlite3.Connection,
    message: str,
    user: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    res = _handle_bot_message_inner(conn, message, user)
    res["bot_name"] = BOT_NAME
    return res
