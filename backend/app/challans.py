"""
Legally Defensible, Human-Supervised e-Challan System — NammaAuto Shivamogga.

Key design principles:
1. AI/cameras/sensors NEVER auto-issue statutory challans — every detection enters `pending_officer_review`.
2. Issuing requires explicit officer confirmation (`legal_authority_confirmed=True`), valid MV Act section,
   verified evidence file, and logs officer name + badge + notice proof ref + 30-day dispute deadline.
3. Every evidence file & dispute attachment is stored under `backend/uploads/challans/` with a real SHA-256 digest
   and append-only `challan_evidence_logs` chain-of-custody entries (BSA 2023 Section 63 record metadata).
4. Strictly honest: NO fabricated court orders; prototype notices are clearly watermarked as simulated.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import mimetypes
import re
import secrets
import sqlite3
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    Request,
)
from fastapi.responses import FileResponse, Response as RawResponse
from PIL import Image, ImageDraw, ImageFont
from pydantic import BaseModel, Field
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    HRFlowable,
    Image as RLImage,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from app import config
from app.db import (
    create_notification,
    db_session,
    get_setting_float,
    log_audit,
    utc_now_iso,
)
from app.security import (
    get_current_user,
    mask_phone,
    optional_user,
    require_roles,
)
from app.ws import ws_manager

router = APIRouter()

# ---------------------------------------------------------------------------
# Statutory Reference Data (MV Act 1988 — 15 Sections + Local SMG-10KM Rule)
# ---------------------------------------------------------------------------

MV_ACT_SECTIONS: list[tuple[str, str, str, float, int, str]] = [
    ("112", "Limits of speed", "Duty not to drive a motor vehicle at a speed exceeding maximum speed notified for the road or vehicle class.", 1000.0, 1, "MV Act 1988 Sec. 112 (read with Sec. 183)"),
    ("119", "Duty to obey traffic signs", "Every driver must conform to mandatory traffic signs, signals, and markings placed on the road.", 500.0, 1, "MV Act 1988 Sec. 119 (read with Sec. 177)"),
    ("122", "Leaving vehicle in dangerous position", "Prohibits leaving/parking a vehicle in a position likely to cause danger, obstruction, or undue inconvenience.", 500.0, 1, "MV Act 1988 Sec. 122 (read with Sec. 177)"),
    ("129", "Wearing of protective headgear", "Two-wheeler riders and pillion passengers must wear BIS-standard protective headgear (subject to statutory exemptions).", 1000.0, 1, "MV Act 1988 Sec. 129 (read with Sec. 194D)"),
    ("130", "Duty to produce licence & RC", "Duty of driver/owner to produce driving licence, certificate of registration, insurance & permit on authorised demand (incl. DigiLocker/mParivahan).", 500.0, 1, "MV Act 1988 Sec. 130 (read with Sec. 177)"),
    ("133", "Duty of owner to give driver info", "Registered owner must disclose name, address, and licence details of the person actually driving at the time of alleged offence.", 500.0, 1, "MV Act 1988 Sec. 133 — prevents blind owner=driver presumption"),
    ("136A", "Electronic monitoring & enforcement", "Authorises electronic monitoring and enforcement devices (ANPR, speed/red-light cameras) for road safety subject to prescribed central rules.", 0.0, 1, "MV Act 1988 Sec. 136A & CMVR Rule 167 (G.S.R. 575(E), 11 Aug 2021)"),
    ("177", "General provision for punishment", "General penalty for contravention of MV Act/Rules provisions where no specific punishment is elsewhere provided.", 500.0, 1, "MV Act 1988 Sec. 177 (amended 2019: ₹500 first offence)"),
    ("179", "Disobedience of lawful directions", "Penalty for disobedience of lawful orders/directions of traffic authority, obstruction, or refusal to give required information.", 2000.0, 1, "MV Act 1988 Sec. 179 (amended 2019)"),
    ("183", "Driving at excessive speed", "Penalty for driving in contravention of speed limits referred to in Section 112 (LMV / three-wheeler / medium class).", 1000.0, 1, "MV Act 1988 Sec. 183 (amended 2019)"),
    ("184", "Driving dangerously", "Driving recklessly or dangerously including jumping red light, wrong-side driving, or handheld phone use where dangerous. Non-compoundable in severe/repeat cases — court referral supported.", 5000.0, 0, "MV Act 1988 Sec. 184 — non-compoundable (court referral)"),
    ("185", "Driving by drunken person", "Driving under the influence of alcohol/drugs beyond statutory limit (30 mg/100 ml blood). Strictly NON-COMPOUNDABLE; requires court adjudication.", 10000.0, 0, "MV Act 1988 Sec. 185 — strictly non-compoundable (court only)"),
    ("194", "Driving vehicle exceeding permissible weight/load", "Carrying passengers/goods beyond permitted seating or weight capacity.", 2000.0, 1, "MV Act 1988 Sec. 194 / 194A"),
    ("196", "Driving uninsured vehicle", "Driving or allowing driving of a motor vehicle without valid third-party insurance policy.", 2000.0, 1, "MV Act 1988 Sec. 196 (amended 2019)"),
    ("200", "Compounding of certain offences", "Allows authorised officers/notifications to compound specified MV Act offences before or after institution of prosecution.", 0.0, 1, "MV Act 1988 Sec. 200 — statutory compounding authority"),
    ("SMG-10KM", "Over-Distance Operation (>10 km permit rule)", "Local Shivamogga demo permit compliance condition: auto-rickshaw single-trip limit of 10 km with ₹500 fine pending officer review.", 500.0, 1, "Local Shivamogga Hackathon Demo Rule (configurable in /admin)"),
]

LEGAL_CLEARANCE_SEED: list[tuple[str, str, str, str, str]] = [
    ("gazette_auth", "Formal Karnataka Govt. / Police Authorisation Notification", "Statutory Authority", "pending_legal_approval", "Confirm official delegation under MV Act Sec. 136A & Sec. 200 before live statutory issuance."),
    ("cmvr_167_specs", "CMVR Rule 167 Device Calibration & Signage Compliance", "Electronic Enforcement", "pending_legal_approval", "Verify all cameras/speed radars have valid calibration certificates and visible warning signs."),
    ("bsa_sec63_cert", "BSA 2023 Section 63 Electronic Evidence Certificate Template", "Evidence Law", "pending_legal_approval", "Obtain District Prosecution review of automated SHA-256 certificate wording."),
    ("notice_channels", "Approved Notice Delivery (SMS / Postal / Email Proof)", "Due Process", "pending_legal_approval", "Replace simulated notice proof ref with telecom DLT-approved gateway & postal tracking."),
    ("sec133_driver_notice", "Owner vs Actual Driver Inquiry Workflow (Sec. 133)", "Due Process", "pending_legal_approval", "Validate standard 7-day owner reply form when owner disputes being the driver."),
    ("compounding_rates", "State-Notified Compounding Fine Schedule Verification", "Penalties", "pending_legal_approval", "Cross-check Karnataka Transport Dept. latest notification for exact compounding slabs."),
    ("dpdp_privacy", "DPDP Act 2023 Data Minimisation & Retention Policy", "Privacy", "pending_legal_approval", "Approve retention period for rejected detections, blurred faces, and masked citizen lookups."),
    ("court_vc_api", "Virtual Traffic Court / e-Courts Integration", "Adjudication", "pending_legal_approval", "Integrate live court referral dossier handoff for contested and non-compoundable offences."),
    ("payment_treasury", "State Treasury / Parivahan Payment Gateway Reconciliation", "Payments", "pending_legal_approval", "Replace simulated payment confirmation with RBI/treasury-reconciled settlement webhook."),
    ("local_10km_rule", "Ratification of Local 10 km Auto-Distance Rule (SMG-10KM)", "Local Policy", "pending_legal_approval", "Confirm Regional Transport Authority permit condition before enforcing demo >10 km rule."),
]

TEN_STAGE_WORKFLOW: list[dict[str, str]] = [
    {"stage": "1", "title": "Detection & Capture", "detail": "ANPR/CCTV/radar/auto-monitor/field officer captures suspected event + frame + device metadata."},
    {"stage": "2", "title": "Evidence Preservation", "detail": "Original file stored immutably outside public dirs with real SHA-256 cryptographic digest."},
    {"stage": "3", "title": "AI Advisory Triage", "detail": "Flags plate OCR uncertainty, helmet/signal cues, and confidence — NEVER auto-issues a fine."},
    {"stage": "4", "title": "Human Officer Review", "detail": "Authorised officer inspects evidence, verifies plate/section/liability, confirms jurisdiction."},
    {"stage": "5", "title": "Decision Gate", "detail": "Officer either rejects with mandatory reason or signs off to issue formal e-Challan notice."},
    {"stage": "6", "title": "Notice Service", "detail": "Notice served with timestamp, channel, delivery proof ref, and 30-day objection deadline."},
    {"stage": "7", "title": "Citizen Lookup & Rights", "detail": "Masked public lookup shows evidence, SHA-256 verifier, PDF notice, and dispute rights."},
    {"stage": "8", "title": "Dispute / Sec. 133 Inquiry", "detail": "Citizen contests (wrong plate, different driver, etc.) with optional hashed proof attachment."},
    {"stage": "9", "title": "Hearing or Court Referral", "detail": "Authority schedules hearing, cancels if upheld, or refers non-compoundable offences to court."},
    {"stage": "10", "title": "Compounding & Audit", "detail": "Permitted offences compounded with receipt; append-only chain-of-custody preserved."},
]

TEN_SAFEGUARDS: list[dict[str, str]] = [
    {"title": "Mandatory Human-in-the-Loop", "detail": "Software strictly blocks automatic penalty issuance from cameras or sensors."},
    {"title": "Real SHA-256 Evidence Hashing", "detail": "Recomputable digest detects even a 1-bit tamper on stored evidence bytes."},
    {"title": "BSA 2023 Sec. 63 Metadata", "detail": "Records device ID, capture method, custodian, timestamp, and file digest."},
    {"title": "Owner ≠ Driver Safeguard", "detail": "Surfaces MV Act Sec. 133 liability notice instead of blindly blaming owner."},
    {"title": "Officer Badge Attribution", "detail": "Every issued notice permanently records verifying officer name, badge & timestamp."},
    {"title": "Non-Compoundable Block", "detail": "Blocks direct online compounding for Sec. 184/185; directs to judicial adjudication."},
    {"title": "Append-Only Custody Log", "detail": "Logs every capture, view, hash check, review, notice, dispute, and payment."},
    {"title": "Masked Public Privacy", "detail": "Public lookup masks owner phone/details and hides unreviewed pending detections."},
    {"title": "Simulated Watermark Honesty", "detail": "Demo notices & evidence are explicitly stamped SIMULATED / PROTOTYPE."},
    {"title": "30-Day Dispute Guarantee", "detail": "Every issued notice records a clear statutory objection window and upload path."},
]

OFFICIAL_SOURCES: list[dict[str, str]] = [
    {"label": "India Code — Motor Vehicles Act, 1988", "url": "https://www.indiacode.nic.in/handle/123456789/1798", "note": "Authoritative statutory text (Sections 112–200, incl. 136A)"},
    {"label": "MoRTH Notification — G.S.R. 575(E) (11 Aug 2021)", "url": "https://morth.nic.in/", "note": "Central Motor Vehicles (Eleventh Amendment) Rules — CMVR Rule 167"},
    {"label": "India Code — Bharatiya Sakshya Adhiniyam, 2023", "url": "https://www.indiacode.nic.in/", "note": "Section 63 — admissibility of electronic records"},
    {"label": "Parivahan e-Challan Portal (MoRTH)", "url": "https://echallan.parivahan.gov.in/", "note": "Official Government of India digital challan portal"},
    {"label": "Supreme Court of India", "url": "https://www.sci.gov.in/", "note": "Official judgments & orders (never fabricated here)"},
    {"label": "High Court of Karnataka", "url": "https://karnatakajudiciary.kar.nic.in/", "note": "Official Karnataka judicial portal & orders"},
]


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------

def _gen_challan_ref(prefix: str) -> str:
    stamp = datetime.now(timezone.utc).strftime("%y%m%d")
    return f"{prefix}-{stamp}-{secrets.token_hex(2).upper()}"


def _norm_reg(val: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (val or "").upper())


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _load_pil_font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    candidates = (
        [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                pass
    return ImageFont.load_default()


def _generate_evidence_png(
    filename: str,
    *,
    challan_no: str,
    source_label: str,
    plate: str,
    location: str,
    captured_at: str,
    device_id: str,
    highlight_note: str,
    accent_hex: str = "#f59e0b",
) -> Path:
    """Creates a realistic watermarked CCTV/ANPR/Sensor sample evidence PNG."""
    config.ensure_directories()
    out_path = config.CHALLANS_UPLOAD_DIR / filename
    w, h = 760, 440
    img = Image.new("RGB", (w, h), "#0f172a")
    draw = ImageDraw.Draw(img)

    # Simulated road / intersection camera backdrop
    draw.rectangle((0, 0, w, 150), fill="#1e293b")
    draw.rectangle((0, 150, w, h), fill="#334155")
    # Road lane dashes
    for x in range(20, w, 90):
        draw.rectangle((x, 285, x + 52, 294), fill="#cbd5e1")
    # Zebra crossing hint
    for x in range(40, 260, 38):
        draw.rectangle((x, 165, x + 20, 225), fill="#94a3b8")

    # Stylized auto-rickshaw silhouette box
    vx1, vy1, vx2, vy2 = 270, 155, 530, 330
    draw.rounded_rectangle((vx1 + 26, vy1 + 20, vx2 - 26, vy2 - 38), radius=24, fill="#0f2942", outline=accent_hex, width=4)
    draw.rectangle((vx1 + 48, vy1 + 38, vx2 - 48, vy1 + 102), fill="#bae6fd")
    draw.ellipse((vx1 + 48, vy2 - 58, vx1 + 98, vy2 - 12), fill="#020617", outline="#64748b", width=3)
    draw.ellipse((vx2 - 98, vy2 - 58, vx2 - 48, vy2 - 12), fill="#020617", outline="#64748b", width=3)

    # License plate zoomed crop box inside frame
    px1, py1, px2, py2 = 326, 240, 474, 274
    draw.rounded_rectangle((px1, py1, px2, py2), radius=4, fill="#fef08a", outline="#0f172a", width=2)
    f_plate = _load_pil_font(17, bold=True)
    pb = draw.textbbox((0, 0), plate, font=f_plate)
    draw.text((px1 + (px2 - px1 - (pb[2] - pb[0])) / 2, py1 + 7), plate, fill="#0f172a", font=f_plate)

    # Detection bounding box & label
    draw.rectangle((vx1, vy1, vx2, vy2), outline="#ef4444", width=3)
    draw.rectangle((vx1, vy1 - 26, vx1 + 275, vy1), fill="#dc2626")
    f_sm_b = _load_pil_font(13, bold=True)
    draw.text((vx1 + 8, vy1 - 20), f"DETECTION • {source_label}", fill="#ffffff", font=f_sm_b)

    # Top CCTV HUD bar
    draw.rectangle((0, 0, w, 40), fill="#020617")
    f_hud = _load_pil_font(14, bold=True)
    f_hud_r = _load_pil_font(12, bold=False)
    draw.text((14, 11), f"CAM: {device_id}   |   {location}", fill="#f8fafc", font=f_hud)
    draw.text((w - 220, 12), captured_at[:19].replace("T", " "), fill="#fbbf24", font=f_hud_r)

    # Highlight annotation pill
    draw.rounded_rectangle((20, 56, w - 20, 92), radius=8, fill="#1e293b", outline=accent_hex, width=2)
    draw.text((34, 65), f"{challan_no}: {highlight_note}", fill="#fef3c7", font=f_sm_b)

    # Bottom honest watermark bar
    draw.rectangle((0, h - 52, w, h), fill="#7f1d1d")
    draw.rectangle((0, h - 55, w, h - 52), fill="#f59e0b")
    f_wm = _load_pil_font(15, bold=True)
    wm_text = "SIMULATED DEMO EVIDENCE — SHIVAMOGGA PS 6 (NOT A REAL CHALLAN)"
    wb = draw.textbbox((0, 0), wm_text, font=f_wm)
    draw.text(((w - (wb[2] - wb[0])) / 2, h - 35), wm_text, fill="#ffffff", font=f_wm)

    img.save(out_path, format="PNG")
    return out_path


def _log_evidence_event(
    conn: sqlite3.Connection,
    *,
    challan_id: int,
    action: str,
    actor: Optional[dict[str, Any]] = None,
    sha256_checked: Optional[str] = None,
    integrity_ok: Optional[bool] = None,
    details: Optional[dict[str, Any]] = None,
) -> None:
    conn.execute(
        """
        INSERT INTO challan_evidence_logs
            (challan_id, action, actor_id, actor_name, actor_role, sha256_checked, integrity_ok, details_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            challan_id,
            action,
            actor["id"] if actor else None,
            actor["full_name"] if actor else "System",
            actor["role"] if actor else "system",
            sha256_checked,
            (1 if integrity_ok else 0) if integrity_ok is not None else None,
            json.dumps(details or {}, default=str),
            utc_now_iso(),
        ),
    )


def _enrich_challan(conn: sqlite3.Connection, row: sqlite3.Row, *, public_mask: bool = False) -> dict[str, Any]:
    item = dict(row)
    try:
        item["ai_flags"] = json.loads(item.get("ai_flags_json") or "[]")
    except Exception:
        item["ai_flags"] = []
    try:
        item["bsa_sec63_metadata"] = json.loads(item.get("bsa_sec63_metadata_json") or "{}")
    except Exception:
        item["bsa_sec63_metadata"] = {}

    sec = conn.execute("SELECT title, default_fine, is_compoundable, source_note FROM mv_act_sections WHERE code = ?", (item["mv_section"],)).fetchone()
    if sec:
        item["mv_section_title"] = sec["title"]
        item["is_compoundable"] = bool(sec["is_compoundable"])
        item["mv_source_note"] = sec["source_note"]
    else:
        item["mv_section_title"] = item["offence_title"]
        item["is_compoundable"] = True
        item["mv_source_note"] = ""

    item["evidence_url"] = f"/api/challans/{item['id']}/evidence" if item.get("evidence_filename") else None
    item["notice_pdf_url"] = f"/api/challans/{item['id']}/notice.pdf"

    disputes = conn.execute(
        "SELECT * FROM challan_disputes WHERE challan_id = ? ORDER BY id DESC",
        (item["id"],),
    ).fetchall()
    d_list = []
    for d in disputes:
        dd = dict(d)
        if public_mask:
            dd["reporter_phone"] = mask_phone(dd.get("reporter_phone"))
        dd["supporting_url"] = (
            f"/api/challans/{item['id']}/disputes/{dd['id']}/evidence"
            if dd.get("supporting_filename")
            else None
        )
        d_list.append(dd)
    item["disputes"] = d_list

    if public_mask:
        owner = str(item.get("owner_name") or "Registered Owner")
        parts = owner.split()
        masked_owner = " ".join(p[0] + "*" * max(2, len(p) - 1) if len(p) > 1 else p for p in parts)
        item["owner_name_masked"] = masked_owner
        item["owner_name"] = masked_owner

    return item


# ---------------------------------------------------------------------------
# Seeding & Trip Auto-Flag Hook
# ---------------------------------------------------------------------------

def seed_challan_system() -> None:
    """Idempotent seed for MV Act 1988 sections, legal clearances, 6 evidence PNGs & 6 challans."""
    config.ensure_directories()
    with db_session() as conn:
        now = utc_now_iso()
        # 1. Seed all 16 MV Act / local reference sections
        for code, title, summary, fine, comp, src in MV_ACT_SECTIONS:
            conn.execute(
                """
                INSERT OR IGNORE INTO mv_act_sections (code, title, summary, default_fine, is_compoundable, source_note)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (code, title, summary, fine, comp, src),
            )

        # 2. Seed 10 pre-launch legal clearance items
        for key, title, cat, st, notes in LEGAL_CLEARANCE_SEED:
            conn.execute(
                """
                INSERT OR IGNORE INTO legal_clearance_items (key, title, category, status, notes, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (key, title, cat, st, notes, now),
            )

        existing = conn.execute("SELECT COUNT(*) FROM challans").fetchone()[0]
        if existing > 0:
            return

        police = conn.execute("SELECT id, full_name, badge_number FROM users WHERE role='police' ORDER BY id LIMIT 1").fetchone()
        p_id = police["id"] if police else None
        p_name = police["full_name"] if police else "PSI Raghavendra M"
        p_badge = police["badge_number"] if police else "SMG-TP-104"

        def _veh_info(reg: str) -> tuple[Optional[int], Optional[int], str]:
            row = conn.execute(
                """
                SELECT v.id AS vid, d.id AS did, u.full_name AS owner
                FROM vehicles v
                LEFT JOIN drivers d ON d.id = v.driver_id
                LEFT JOIN users u ON u.id = d.user_id
                WHERE v.vehicle_reg_number = ?
                """,
                (reg,),
            ).fetchone()
            return (row["vid"], row["did"], row["owner"]) if row else (None, None, "Registered Owner (Sample)")

        def _ts_ago(hours: float) -> str:
            return (datetime.now(timezone.utc) - timedelta(hours=hours)).replace(microsecond=0).isoformat()

        samples = [
            {
                "num": "SMG-CHL-2601",
                "status": "pending_officer_review",
                "source": "red_light_cam",
                "device": "SMG-RLC-04",
                "loc": "Gopi Circle Signal, B.H. Road",
                "hours_ago": 3.0,
                "reg": "KA-14-A-4821",
                "mv": "119",
                "offence": "Red-light crossing / ANPR low-confidence check",
                "fine": 500.0,
                "conf": 0.61,
                "flags": ["LOW_CONFIDENCE_ANPR", "PLATE_AMBIGUITY_4821_VS_4881", "MANUAL_CHECK_REQUIRED"],
                "file": "demo_chl_2601_anpr.png",
                "note": "AI uncertainty: plate digits 4821 vs 4881 — mandatory officer check",
                "accent": "#f59e0b",
                "reviewed": False,
            },
            {
                "num": "SMG-CHL-2602",
                "status": "pending_officer_review",
                "source": "helmet_ai",
                "device": "SMG-HLM-09",
                "loc": "Sagar Road Junction, McGann Hospital",
                "hours_ago": 6.5,
                "reg": "KA-14-C-7732",
                "mv": "129",
                "offence": "Protective headgear advisory check (demo Helmet AI)",
                "fine": 1000.0,
                "conf": 0.78,
                "flags": ["HELMET_AI_DETECTION", "CHECK_EXEMPTIONS_BEFORE_ISSUE"],
                "file": "demo_chl_2602_helmet.png",
                "note": "Helmet AI flagged — verify vehicle class & statutory exemptions",
                "accent": "#f59e0b",
                "reviewed": False,
            },
            {
                "num": "SMG-CHL-2603",
                "status": "pending_officer_review",
                "source": "auto_distance_monitor",
                "device": "NMA-TRIP-MON-01",
                "loc": "City Bus Stand → Kuvempu University (29.59 km)",
                "hours_ago": 10.0,
                "reg": "KA-14-D-9045",
                "mv": "SMG-10KM",
                "offence": "Over-Distance Operation (>10 km permit condition)",
                "fine": 500.0,
                "conf": 0.99,
                "flags": ["EXCEEDED_10KM_LIMIT", "LOCAL_PERMIT_DEMO_RULE"],
                "file": "demo_chl_2603_dist.png",
                "note": "Estimated 29.59 km (+19.59 km over 10 km limit) — review before notice",
                "accent": "#dc2626",
                "reviewed": False,
            },
            {
                "num": "SMG-CHL-2604",
                "status": "issued",
                "source": "speed_cam",
                "device": "SMG-SPD-02",
                "loc": "Kuvempu Airport Approach Road, Sogane",
                "hours_ago": 26.0,
                "reg": "KA-14-D-9045",
                "mv": "183",
                "offence": "Overspeeding beyond notified 40 km/h urban zone",
                "fine": 1000.0,
                "conf": 0.94,
                "flags": ["RADAR_CALIBRATION_VALID", "SPEED_58_IN_40_ZONE"],
                "file": "demo_chl_2604_speed.png",
                "note": "Radar 58 km/h in 40 km/h zone — calibrated device SMG-SPD-02",
                "accent": "#dc2626",
                "reviewed": True,
                "reason": "Evidence frame, plate KA-14-D-9045, and radar calibration certificate verified.",
                "notice_channel": "sms_and_portal_simulated",
                "notice_proof": "NTC-SMG-2604-SIM",
            },
            {
                "num": "SMG-CHL-2605",
                "status": "contested",
                "source": "anpr_cctv",
                "device": "SMG-ANPR-07",
                "loc": "Railway Station Main Entrance",
                "hours_ago": 48.0,
                "reg": "KA-14-B-2190",
                "mv": "179",
                "offence": "Disobedience of lawful bay/traffic direction",
                "fine": 2000.0,
                "conf": 0.87,
                "flags": ["BAY_DIRECTION_VIOLATION", "DISPUTE_FILED_SEC_133"],
                "file": "demo_chl_2605_contested.png",
                "note": "Owner submitted Sec. 133 objection stating different driver was operating",
                "accent": "#f59e0b",
                "reviewed": True,
                "reason": "Issued after reviewing station CCTV frame.",
                "notice_channel": "sms_and_portal_simulated",
                "notice_proof": "NTC-SMG-2605-SIM",
            },
            {
                "num": "SMG-CHL-2606",
                "status": "paid_compounded",
                "source": "field_officer",
                "device": "SMG-HANDHELD-12",
                "loc": "Sahyadri College Gate, B.H. Road",
                "hours_ago": 96.0,
                "reg": "KA-14-C-7732",
                "mv": "130",
                "offence": "Non-production of updated permit copy during check",
                "fine": 500.0,
                "conf": 1.0,
                "flags": ["FIELD_CHECK_VERIFIED", "COMPOUNDED_SEC_200"],
                "file": "demo_chl_2606_paid.png",
                "note": "Officer check completed; compounded under MV Act Sec. 200 (simulated)",
                "accent": "#059669",
                "reviewed": True,
                "reason": "Verified during routine bay inspection; compounded on citizen consent.",
                "notice_channel": "handheld_print_simulated",
                "notice_proof": "NTC-SMG-2606-SIM",
                "paid": True,
            },
        ]

        for s in samples:
            inc_ts = _ts_ago(s["hours_ago"])
            vid, did, owner = _veh_info(s["reg"])
            png_path = _generate_evidence_png(
                s["file"],
                challan_no=s["num"],
                source_label=s["source"].upper(),
                plate=s["reg"],
                location=s["loc"],
                captured_at=inc_ts,
                device_id=s["device"],
                highlight_note=s["note"],
                accent_hex=s["accent"],
            )
            digest = _sha256_file(png_path)
            size_b = png_path.stat().st_size
            bsa_meta = {
                "bsa_section": "Bharatiya Sakshya Adhiniyam, 2023 — Section 63",
                "device_id": s["device"],
                "capture_method": s["source"],
                "custodian": "NammaAuto Shivamogga Evidence Vault (Simulated)",
                "captured_at": inc_ts,
                "sha256_digest": digest,
                "certificate_status": "prototype_metadata_only",
            }
            deadline = (date.today() + timedelta(days=30)).isoformat() if s["reviewed"] else None
            cur = conn.execute(
                """
                INSERT INTO challans (
                    challan_number, status, source_type, device_id, location, incident_at,
                    vehicle_reg_number, driver_id, vehicle_id, owner_name,
                    mv_section, offence_title, statutory_fine_amount, ai_confidence,
                    ai_flags_json, evidence_filename, evidence_sha256, evidence_mime,
                    evidence_size_bytes, evidence_uploaded_at, bsa_sec63_metadata_json,
                    reviewed_by_officer_id, reviewed_by_name, reviewed_by_badge, reviewed_at,
                    officer_decision_reason, notice_served_at, notice_channel, notice_proof_ref,
                    dispute_deadline, payment_status, payment_method, payment_ref, paid_at,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'image/png', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    s["num"], s["status"], s["source"], s["device"], s["loc"], inc_ts,
                    s["reg"], did, vid, owner,
                    s["mv"], s["offence"], s["fine"], s["conf"],
                    json.dumps(s["flags"]), s["file"], digest, size_b, inc_ts, json.dumps(bsa_meta),
                    p_id if s["reviewed"] else None,
                    p_name if s["reviewed"] else None,
                    p_badge if s["reviewed"] else None,
                    _ts_ago(s["hours_ago"] - 0.5) if s["reviewed"] else None,
                    s.get("reason", ""),
                    _ts_ago(s["hours_ago"] - 0.4) if s["reviewed"] else None,
                    s.get("notice_channel"),
                    s.get("notice_proof"),
                    deadline,
                    "paid" if s.get("paid") else "unpaid",
                    "upi" if s.get("paid") else None,
                    "CMP-SMG-2606-SIM" if s.get("paid") else None,
                    _ts_ago(24.0) if s.get("paid") else None,
                    inc_ts, now,
                ),
            )
            cid = int(cur.lastrowid)
            _log_evidence_event(
                conn,
                challan_id=cid,
                action="evidence_captured",
                actor=None,
                sha256_checked=digest,
                integrity_ok=True,
                details={"device_id": s["device"], "source": s["source"]},
            )
            if s["reviewed"]:
                _log_evidence_event(
                    conn,
                    challan_id=cid,
                    action="officer_verified_issued",
                    actor={"id": p_id, "full_name": p_name, "role": "police"},
                    sha256_checked=digest,
                    integrity_ok=True,
                    details={"badge": p_badge, "notice_proof_ref": s.get("notice_proof")},
                )
            if s["num"] == "SMG-CHL-2605":
                conn.execute(
                    """
                    INSERT INTO challan_disputes (
                        dispute_ref, challan_id, reason_type, statement,
                        reporter_name, reporter_phone, status, created_at, updated_at
                    ) VALUES ('SMG-DSP-2605-01', ?, 'different_driver', ?, 'Suresh Naik (Demo Owner)', '9845022202', 'under_review', ?, ?)
                    """,
                    (
                        cid,
                        "Under MV Act Section 133, I submit that another relief driver was operating KA-14-B-2190 during the cited time window. Requesting full CCTV clip review.",
                        _ts_ago(30.0),
                        now,
                    ),
                )
                _log_evidence_event(
                    conn,
                    challan_id=cid,
                    action="dispute_submitted",
                    actor={"id": None, "full_name": "Suresh Naik (Demo Owner)", "role": "citizen"},
                    details={"dispute_ref": "SMG-DSP-2605-01", "reason_type": "different_driver"},
                )
            if s.get("paid"):
                _log_evidence_event(
                    conn,
                    challan_id=cid,
                    action="compounded_paid_simulated",
                    actor=None,
                    details={"payment_ref": "CMP-SMG-2606-SIM", "amount": s["fine"], "simulated": True},
                )


def create_over_distance_challan(
    conn: sqlite3.Connection,
    *,
    trip: dict[str, Any],
    dist_km: float,
    max_km: float,
    excess_km: float,
    fine_amt: float,
) -> dict[str, Any]:
    """Creates a human-supervised pending_officer_review challan when a >10 km trip completes."""
    now = utc_now_iso()
    chl_num = _gen_challan_ref("SMG-CHL")
    veh = conn.execute("SELECT vehicle_reg_number FROM vehicles WHERE id = ?", (trip.get("vehicle_id"),)).fetchone()
    reg = veh["vehicle_reg_number"] if veh else "UNKNOWN"
    owner_row = conn.execute(
        "SELECT u.full_name FROM drivers d JOIN users u ON u.id = d.user_id WHERE d.id = ?",
        (trip.get("driver_id"),),
    ).fetchone()
    owner_name = owner_row["full_name"] if owner_row else "Registered Owner (Unverified)"
    loc = f"{trip.get('pickup_name', '')} → {trip.get('drop_name', '')}"
    fname = f"auto_dist_{secrets.token_hex(6)}.png"
    png_path = _generate_evidence_png(
        fname,
        challan_no=chl_num,
        source_label="AUTO_DISTANCE_MONITOR",
        plate=reg,
        location=loc[:48],
        captured_at=now,
        device_id="NMA-TRIP-MON-01",
        highlight_note=f"{dist_km:.2f} km (+{excess_km:.2f} km over {max_km:.0f} km limit) — pending officer review",
        accent_hex="#dc2626",
    )
    digest = _sha256_file(png_path)
    bsa_meta = {
        "bsa_section": "Bharatiya Sakshya Adhiniyam, 2023 — Section 63",
        "device_id": "NMA-TRIP-MON-01",
        "capture_method": "auto_distance_monitor",
        "custodian": "NammaAuto Shivamogga Evidence Vault (Simulated)",
        "captured_at": now,
        "trip_ref": trip.get("trip_ref"),
        "sha256_digest": digest,
        "certificate_status": "prototype_metadata_only",
    }
    cur = conn.execute(
        """
        INSERT INTO challans (
            challan_number, status, source_type, device_id, location, incident_at,
            vehicle_reg_number, driver_id, vehicle_id, trip_id, owner_name,
            mv_section, offence_title, statutory_fine_amount, ai_confidence,
            ai_flags_json, evidence_filename, evidence_sha256, evidence_mime,
            evidence_size_bytes, evidence_uploaded_at, bsa_sec63_metadata_json,
            created_at, updated_at
        ) VALUES (?, 'pending_officer_review', 'auto_distance_monitor', 'NMA-TRIP-MON-01', ?, ?, ?, ?, ?, ?, ?, 'SMG-10KM', ?, ?, 0.99, ?, ?, ?, 'image/png', ?, ?, ?, ?, ?)
        """,
        (
            chl_num, loc, now, reg, trip.get("driver_id"), trip.get("vehicle_id"), trip.get("id"), owner_name,
            f"Over-Distance Operation (>{max_km:.0f} km permit condition)",
            fine_amt,
            json.dumps(["EXCEEDED_10KM_LIMIT", "HUMAN_REVIEW_REQUIRED"]),
            fname, digest, png_path.stat().st_size, now, json.dumps(bsa_meta),
            now, now,
        ),
    )
    cid = int(cur.lastrowid)
    _log_evidence_event(
        conn,
        challan_id=cid,
        action="evidence_captured",
        actor=None,
        sha256_checked=digest,
        integrity_ok=True,
        details={"trip_ref": trip.get("trip_ref"), "distance_km": dist_km, "excess_km": excess_km},
    )
    return {
        "id": cid,
        "challan_number": chl_num,
        "status": "pending_officer_review",
        "mv_section": "SMG-10KM",
        "statutory_fine_amount": fine_amt,
        "evidence_sha256": digest,
    }


# ---------------------------------------------------------------------------
# PDF Notice Generator
# ---------------------------------------------------------------------------

def generate_challan_notice_pdf(challan: dict[str, Any], evidence_path: Optional[Path]) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"e-Challan Notice {challan['challan_number']}",
    )
    styles = getSampleStyleSheet()
    navy = colors.HexColor("#0f2942")
    crimson = colors.HexColor("#991b1b")
    amber = colors.HexColor("#f59e0b")
    light_bg = colors.HexColor("#f8fafc")

    sec_style = ParagraphStyle("Sec", parent=styles["Heading3"], fontSize=10.5, textColor=navy, spaceBefore=8, spaceAfter=4)
    small = ParagraphStyle("Small", parent=styles["Normal"], fontSize=7.8, textColor=colors.HexColor("#475569"), leading=10.5)

    story: list[Any] = []

    # Prominent Prototype Watermark Banner
    wm = Table(
        [[Paragraph("<b>PROTOTYPE / SIMULATED NOTICE — NOT A STATUTORY PENALTY</b><br/><font size='7.5'>Demonstration document generated for Shivamogga PS 6 Hackathon. Real statutory enforcement requires formal Karnataka Police / Transport Authority authorisation.</font>", ParagraphStyle("WM", textColor=crimson, fontSize=9.2, alignment=1, leading=11.5))]],
        colWidths=[178 * mm],
    )
    wm.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#fef2f2")),
        ("BOX", (0, 0), (-1, -1), 1.2, colors.HexColor("#dc2626")),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(wm)
    story.append(Spacer(1, 7))

    hdr = Table(
        [[
            Paragraph("<b>NammaAuto Shivamogga — Digital e-Challan Notice</b><br/><font size='8.5' color='#e2e8f0'>Officer-Supervised Electronic Enforcement Prototype (MV Act Sec. 136A)</font>", ParagraphStyle("H", textColor=colors.white, fontSize=13, leading=16)),
            Paragraph(f"<b>{challan['challan_number']}</b><br/><font size='8' color='#fbbf24'>{str(challan['status']).replace('_', ' ').upper()}</font>", ParagraphStyle("HR", textColor=colors.white, fontSize=10, alignment=2, leading=13)),
        ]],
        colWidths=[128 * mm, 50 * mm],
    )
    hdr.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), navy),
        ("LINEBELOW", (0, 0), (-1, -1), 3, amber),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
    ]))
    story.append(hdr)
    story.append(Spacer(1, 8))

    story.append(Paragraph("Offence & Notice Record", sec_style))
    meta = [
        ["Vehicle Reg. No.", challan["vehicle_reg_number"], "MV Act Section", f"Sec. {challan['mv_section']}"],
        ["Offence", challan["offence_title"], "Statutory Fine (₹)", f"₹ {float(challan['statutory_fine_amount']):.2f}"],
        ["Location", challan["location"], "Incident Time", str(challan["incident_at"])[:19].replace("T", " ")],
        ["Capture Source", str(challan["source_type"]).upper(), "Device ID", challan["device_id"]],
        ["Owner (Masked)", challan.get("owner_name_masked") or challan.get("owner_name", "-"), "Compoundable", "Yes (Sec. 200)" if challan.get("is_compoundable") else "No — Court Only"],
        ["Verifying Officer", f"{challan.get('reviewed_by_name') or 'Pending Review'} ({challan.get('reviewed_by_badge') or '-'})", "Notice Proof Ref", challan.get("notice_proof_ref") or "Not yet served"],
        ["Notice Channel", challan.get("notice_channel") or "-", "Dispute Deadline", challan.get("dispute_deadline") or "30 days from service"],
    ]
    mt = Table(meta, colWidths=[34 * mm, 63 * mm, 33 * mm, 48 * mm])
    mt.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), light_bg),
        ("BACKGROUND", (2, 0), (2, -1), light_bg),
        ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
        ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(mt)

    if evidence_path and evidence_path.exists() and str(challan.get("evidence_mime") or "").startswith("image/"):
        story.append(Paragraph("Preserved Evidence Thumbnail", sec_style))
        try:
            story.append(RLImage(str(evidence_path), width=118 * mm, height=68 * mm))
        except Exception:
            pass

    story.append(Paragraph("Electronic Record Integrity (BSA 2023 Section 63 Metadata)", sec_style))
    digest = challan.get("evidence_sha256") or "N/A"
    story.append(
        Paragraph(
            f"<b>SHA-256 Digest:</b> <font name='Courier' size='7.3'>{digest}</font><br/>"
            f"<b>Driver Liability Note (MV Act Sec. 133):</b> {challan.get('driver_liability_note', '')}<br/>"
            f"<b>Officer Verification Reason:</b> {challan.get('officer_decision_reason') or 'Awaiting review'}",
            small,
        )
    )
    story.append(Spacer(1, 8))
    story.append(HRFlowable(width="100%", thickness=0.6, color=colors.HexColor("#cbd5e1")))
    story.append(Spacer(1, 4))
    story.append(
        Paragraph(
            "<b>Your Right to Contest:</b> Submit an objection online at <i>/challans</i> (wrong plate, different driver under Sec. 133, "
            "insufficient evidence, no notice, etc.) with optional supporting proof. "
            "<b>Official Sources:</b> India Code (indiacode.nic.in) • MoRTH CMVR Rule 167 (G.S.R. 575(E), 11 Aug 2021) • "
            "Parivahan e-Challan (echallan.parivahan.gov.in) • High Court of Karnataka (karnatakajudiciary.kar.nic.in). "
            "No court orders are fabricated in this prototype.",
            small,
        )
    )
    doc.build(story)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Pydantic Models
# ---------------------------------------------------------------------------

class ChallanReviewRequest(BaseModel):
    decision: str  # "issue" | "reject"
    reason: Optional[str] = ""
    mv_section: Optional[str] = None
    fine_amount: Optional[float] = Field(None, ge=0)
    owner_name: Optional[str] = None
    driver_liability_note: Optional[str] = None
    notice_channel: Optional[str] = "sms_and_portal_simulated"
    legal_authority_confirmed: bool = False


class ChallanPayRequest(BaseModel):
    payment_method: str = "upi"


class ChallanReferCourtRequest(BaseModel):
    court_notes: Optional[str] = "Referred for judicial adjudication."


class DisputeUpdateRequest(BaseModel):
    status: str  # under_review | hearing_scheduled | upheld_cancelled | rejected
    hearing_date: Optional[str] = None
    authority_remarks: Optional[str] = ""


class ClearanceUpdateRequest(BaseModel):
    status: Optional[str] = None
    notes: Optional[str] = None


# ---------------------------------------------------------------------------
# Public Citizen Endpoints (declare static paths BEFORE /{challan_id})
# ---------------------------------------------------------------------------

@router.get("/api/challans/legal-framework")
def get_legal_framework():
    with db_session() as conn:
        sections = [
            {**dict(r), "is_compoundable": bool(r["is_compoundable"])}
            for r in conn.execute("SELECT * FROM mv_act_sections ORDER BY code ASC").fetchall()
        ]
    return {
        "disclaimer": (
            "PROTOTYPE / DEMONSTRATION SYSTEM: Software cannot independently exercise statutory police enforcement powers. "
            "Real e-Challan issuance requires formal Karnataka Police / Transport Authority authorisation, calibrated CMVR Rule 167 devices, "
            "and BSA 2023 Sec. 63 compliance. No court orders are fabricated in this portal."
        ),
        "primary_statutes": [
            {"name": "Motor Vehicles Act, 1988 (incl. Sec. 136A)", "detail": "Electronic monitoring & enforcement authority; Sec. 133 owner disclosure; Sec. 200 compounding."},
            {"name": "CMVR Rule 167 — G.S.R. 575(E) (11 Aug 2021)", "detail": "Prescribes signage, device calibration, high-resolution evidence capture, notice timelines, and data retention."},
            {"name": "Bharatiya Sakshya Adhiniyam, 2023 — Sec. 63", "detail": "Governs admissibility of electronic records with SHA-256 integrity hash, custodian, and capture metadata."},
        ],
        "mv_act_sections": sections,
        "workflow_stages": TEN_STAGE_WORKFLOW,
        "safeguards": TEN_SAFEGUARDS,
        "official_sources": OFFICIAL_SOURCES,
    }


@router.get("/api/challans/lookup")
def lookup_challans_public(q: str = Query(..., min_length=2)):
    term = q.strip()
    norm_q = _norm_reg(term)
    public_statuses = ("issued", "contested", "under_hearing", "referred_to_court", "paid_compounded", "cancelled_after_hearing")
    placeholders = ",".join("?" for _ in public_statuses)
    with db_session() as conn:
        rows = conn.execute(
            f"""
            SELECT * FROM challans
            WHERE status IN ({placeholders})
              AND (
                UPPER(challan_number) = UPPER(?)
                OR UPPER(challan_number) LIKE UPPER(?)
                OR REPLACE(REPLACE(UPPER(vehicle_reg_number), '-', ''), ' ', '') = ?
                OR REPLACE(REPLACE(UPPER(vehicle_reg_number), '-', ''), ' ', '') LIKE ?
              )
            ORDER BY id DESC LIMIT 30
            """,
            [*public_statuses, term, f"%{term}%", norm_q, f"%{norm_q}%"],
        ).fetchall()
        results = [_enrich_challan(conn, r, public_mask=True) for r in rows]
    return {"query": term, "count": len(results), "challans": results}


@router.get("/api/challans/{challan_id}/evidence")
def get_challan_evidence(
    challan_id: int,
    user: Optional[dict[str, Any]] = Depends(optional_user),
):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM challans WHERE id = ?", (challan_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Challan not found.")
        is_officer = bool(user and user["role"] in ("police", "admin"))
        if row["status"] in ("detected", "pending_officer_review", "officer_rejected") and not is_officer:
            raise HTTPException(status_code=403, detail="Pending detections are restricted to Traffic Police review.")
        if not row["evidence_filename"]:
            raise HTTPException(status_code=404, detail="No evidence file attached to this record.")
        path = config.CHALLANS_UPLOAD_DIR / Path(row["evidence_filename"]).name
        if not path.exists():
            raise HTTPException(status_code=404, detail="Evidence file missing on disk.")
        _log_evidence_event(conn, challan_id=challan_id, action="evidence_viewed", actor=user)
        mime = row["evidence_mime"] or mimetypes.guess_type(str(path))[0] or "image/png"
    return FileResponse(str(path), media_type=mime)


@router.get("/api/challans/{challan_id}/disputes/{dispute_id}/evidence")
def get_dispute_evidence(
    challan_id: int,
    dispute_id: int,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    with db_session() as conn:
        row = conn.execute(
            "SELECT supporting_filename FROM challan_disputes WHERE id = ? AND challan_id = ?",
            (dispute_id, challan_id),
        ).fetchone()
        if not row or not row["supporting_filename"]:
            raise HTTPException(status_code=404, detail="Supporting evidence not found.")
        path = config.CHALLANS_UPLOAD_DIR / Path(row["supporting_filename"]).name
        if not path.exists():
            raise HTTPException(status_code=404, detail="Supporting file missing on disk.")
        mime = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
    return FileResponse(str(path), media_type=mime, filename=path.name)


@router.post("/api/challans/{challan_id}/verify-integrity")
def verify_challan_integrity(
    challan_id: int,
    user: Optional[dict[str, Any]] = Depends(optional_user),
):
    now = utc_now_iso()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM challans WHERE id = ?", (challan_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Challan not found.")
        is_officer = bool(user and user["role"] in ("police", "admin"))
        if row["status"] in ("detected", "pending_officer_review", "officer_rejected") and not is_officer:
            raise HTTPException(status_code=403, detail="Pending detections are restricted to Traffic Police.")
        if not row["evidence_filename"]:
            raise HTTPException(status_code=404, detail="No evidence file to verify.")
        path = config.CHALLANS_UPLOAD_DIR / Path(row["evidence_filename"]).name
        if not path.exists():
            _log_evidence_event(conn, challan_id=challan_id, action="integrity_verified", actor=user, integrity_ok=False, details={"error": "file_missing"})
            raise HTTPException(status_code=404, detail="Evidence file missing on disk.")
        computed = _sha256_file(path)
        stored = row["evidence_sha256"] or ""
        ok = bool(stored and computed == stored)
        _log_evidence_event(
            conn,
            challan_id=challan_id,
            action="integrity_verified",
            actor=user,
            sha256_checked=computed,
            integrity_ok=ok,
            details={"match": ok},
        )
        size_bytes = path.stat().st_size
    return {
        "challan_id": challan_id,
        "challan_number": row["challan_number"],
        "integrity_ok": ok,
        "stored_sha256": stored,
        "computed_sha256": computed,
        "verified_at": now,
        "file_size_bytes": size_bytes,
        "bsa_sec63_status": "hash_match_verified" if ok else "TAMPER_ALERT_MISMATCH",
    }


@router.get("/api/challans/{challan_id}/notice.pdf")
def download_challan_notice_pdf(
    challan_id: int,
    user: Optional[dict[str, Any]] = Depends(optional_user),
):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM challans WHERE id = ?", (challan_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Challan not found.")
        is_officer = bool(user and user["role"] in ("police", "admin"))
        if row["status"] in ("detected", "pending_officer_review", "officer_rejected") and not is_officer:
            raise HTTPException(status_code=403, detail="Notice PDF is available after officer verification.")
        enriched = _enrich_challan(conn, row, public_mask=not is_officer)
        ev_path = config.CHALLANS_UPLOAD_DIR / Path(row["evidence_filename"]).name if row["evidence_filename"] else None
    pdf_bytes = generate_challan_notice_pdf(enriched, ev_path)
    return RawResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="notice_{enriched["challan_number"]}.pdf"'},
    )


@router.post("/api/challans/{challan_id}/disputes")
async def submit_challan_dispute(
    challan_id: int,
    request: Request,
    user: Optional[dict[str, Any]] = Depends(optional_user),
):
    ctype = request.headers.get("content-type", "")
    sup_filename: Optional[str] = None
    sup_sha: Optional[str] = None
    if "multipart/form-data" in ctype:
        form = await request.form()
        data = {k: v for k, v in form.items() if not hasattr(v, "filename")}
        up = form.get("file") or form.get("supporting_file")
        if up is not None and hasattr(up, "filename") and getattr(up, "filename", None):
            raw = await up.read()
            if raw:
                if len(raw) > config.MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=400, detail="Supporting file exceeds 5 MB limit.")
                ext = Path(up.filename).suffix.lower()
                if ext not in config.ALLOWED_UPLOAD_EXTENSIONS:
                    raise HTTPException(status_code=400, detail="Unsupported file extension.")
                config.ensure_directories()
                sup_filename = f"dsp_{secrets.token_hex(8)}{ext}"
                (config.CHALLANS_UPLOAD_DIR / sup_filename).write_bytes(raw)
                sup_sha = _sha256_bytes(raw)
    else:
        data = await request.json()

    reason_type = str(data.get("reason_type") or "other").strip().lower()
    valid_reasons = {"wrong_plate", "insufficient_evidence", "different_driver", "no_notice", "incorrect_penalty", "duplicate_error", "other"}
    if reason_type not in valid_reasons:
        raise HTTPException(status_code=400, detail=f"Invalid reason_type. Allowed: {', '.join(sorted(valid_reasons))}.")
    statement = str(data.get("statement") or "").strip()
    if len(statement) < 8:
        raise HTTPException(status_code=400, detail="Please provide an objection statement (at least 8 characters).")

    reporter_name = str(data.get("reporter_name") or (user["full_name"] if user else "Citizen")).strip()
    reporter_phone = str(data.get("reporter_phone") or (user["phone"] if user else "")).strip()
    now = utc_now_iso()
    dref = _gen_challan_ref("SMG-DSP")

    with db_session() as conn:
        chl = conn.execute("SELECT * FROM challans WHERE id = ?", (challan_id,)).fetchone()
        if not chl:
            raise HTTPException(status_code=404, detail="Challan not found.")
        if chl["status"] in ("detected", "pending_officer_review", "officer_rejected"):
            raise HTTPException(status_code=400, detail="Cannot contest a detection before an officer issues a notice.")
        cur = conn.execute(
            """
            INSERT INTO challan_disputes (
                dispute_ref, challan_id, reason_type, statement, supporting_filename, supporting_sha256,
                reporter_name, reporter_phone, submitted_by, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?)
            """,
            (dref, challan_id, reason_type, statement, sup_filename, sup_sha, reporter_name, reporter_phone, user["id"] if user else None, now, now),
        )
        conn.execute("UPDATE challans SET status = 'contested', updated_at = ? WHERE id = ?", (now, challan_id))
        _log_evidence_event(
            conn,
            challan_id=challan_id,
            action="dispute_submitted",
            actor=user or {"id": None, "full_name": reporter_name, "role": "citizen"},
            sha256_checked=sup_sha,
            integrity_ok=True if sup_sha else None,
            details={"dispute_ref": dref, "reason_type": reason_type},
        )
        create_notification(
            conn,
            target_role="police",
            title=f"e-Challan Contested: {chl['challan_number']}",
            message=f"{dref} ({reason_type.replace('_', ' ')}) filed by {reporter_name}.",
            category="alert",
            severity="high",
            link="/police/challans",
        )
        log_audit(conn, actor=user, action="challan_dispute_submitted", entity_type="challan", entity_id=chl["challan_number"], details={"dispute_ref": dref, "reason_type": reason_type})
        out = dict(conn.execute("SELECT * FROM challan_disputes WHERE id = ?", (cur.lastrowid,)).fetchone())

    await ws_manager.broadcast("challan_updated", {"challan_id": challan_id, "challan_number": chl["challan_number"], "status": "contested", "dispute_ref": dref})
    return out


@router.post("/api/challans/{challan_id}/pay")
async def pay_challan_simulated(
    challan_id: int,
    payload: ChallanPayRequest,
    user: Optional[dict[str, Any]] = Depends(optional_user),
):
    now = utc_now_iso()
    method = (payload.payment_method or "upi").strip().lower()
    if method not in {"upi", "card", "netbanking", "wallet"}:
        raise HTTPException(status_code=400, detail="Unsupported payment method.")
    with db_session() as conn:
        chl = conn.execute("SELECT * FROM challans WHERE id = ?", (challan_id,)).fetchone()
        if not chl:
            raise HTTPException(status_code=404, detail="Challan not found.")
        if chl["status"] in ("detected", "pending_officer_review", "officer_rejected", "cancelled_after_hearing"):
            raise HTTPException(status_code=400, detail=f"Challan in status '{chl['status']}' is not payable.")
        if chl["status"] == "paid_compounded":
            raise HTTPException(status_code=409, detail="This challan has already been paid / compounded.")
        sec = conn.execute("SELECT is_compoundable, title FROM mv_act_sections WHERE code = ?", (chl["mv_section"],)).fetchone()
        if sec and not bool(sec["is_compoundable"]):
            raise HTTPException(
                status_code=400,
                detail=f"MV Act Sec. {chl['mv_section']} ({sec['title']}) is NON-COMPOUNDABLE. Direct online compounding is blocked — requires judicial court adjudication.",
            )
        pay_ref = f"CMP-SMG-{secrets.token_hex(4).upper()}"
        conn.execute(
            """
            UPDATE challans
            SET status = 'paid_compounded', payment_status = 'paid', payment_method = ?,
                payment_ref = ?, paid_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (method, pay_ref, now, now, challan_id),
        )
        _log_evidence_event(
            conn,
            challan_id=challan_id,
            action="compounded_paid_simulated",
            actor=user,
            details={"payment_ref": pay_ref, "method": method, "amount": chl["statutory_fine_amount"], "simulated": True},
        )
        log_audit(conn, actor=user, action="challan_compounded_paid", entity_type="challan", entity_id=chl["challan_number"], details={"payment_ref": pay_ref, "amount": chl["statutory_fine_amount"], "simulated": True})
        updated = _enrich_challan(conn, conn.execute("SELECT * FROM challans WHERE id = ?", (challan_id,)).fetchone(), public_mask=True)

    await ws_manager.broadcast("challan_updated", {"challan_id": challan_id, "challan_number": updated["challan_number"], "status": "paid_compounded"})
    return {
        "challan": updated,
        "payment_ref": pay_ref,
        "simulated_notice": "Simulated compounding payment for hackathon demo — no real money charged.",
    }


# ---------------------------------------------------------------------------
# Traffic Police & Admin Endpoints (static routes BEFORE /{challan_id})
# ---------------------------------------------------------------------------

@router.get("/api/police/challans/compliance")
def get_challan_compliance(user: dict[str, Any] = Depends(require_roles("police", "admin"))):
    with db_session() as conn:
        status_rows = conn.execute("SELECT status, COUNT(*) AS cnt, COALESCE(SUM(statutory_fine_amount), 0) AS amt FROM challans GROUP BY status").fetchall()
        funnel = {r["status"]: {"count": int(r["cnt"]), "amount": round(float(r["amt"] or 0), 2)} for r in status_rows}
        total = conn.execute("SELECT COUNT(*) FROM challans").fetchone()[0]
        paid_total = conn.execute("SELECT COALESCE(SUM(statutory_fine_amount), 0) FROM challans WHERE status = 'paid_compounded'").fetchone()[0]
        officer_rows = conn.execute(
            """
            SELECT reviewed_by_name AS officer_name, reviewed_by_badge AS badge,
                   COUNT(*) AS total_reviewed,
                   SUM(CASE WHEN status = 'officer_rejected' THEN 1 ELSE 0 END) AS rejected,
                   SUM(CASE WHEN status != 'officer_rejected' THEN 1 ELSE 0 END) AS issued
            FROM challans
            WHERE reviewed_by_name IS NOT NULL
            GROUP BY reviewed_by_name, reviewed_by_badge
            ORDER BY total_reviewed DESC
            """
        ).fetchall()
        logs = conn.execute(
            """
            SELECT l.*, c.challan_number
            FROM challan_evidence_logs l
            JOIN challans c ON c.id = l.challan_id
            ORDER BY l.id DESC LIMIT 40
            """
        ).fetchall()
        clearance = [dict(r) for r in conn.execute("SELECT * FROM legal_clearance_items ORDER BY category, key").fetchall()]
        sections = [{**dict(r), "is_compoundable": bool(r["is_compoundable"])} for r in conn.execute("SELECT * FROM mv_act_sections ORDER BY code ASC").fetchall()]
    return {
        "total_challans": int(total),
        "compounded_revenue": round(float(paid_total or 0), 2),
        "funnel": funnel,
        "officer_activity": [dict(r) for r in officer_rows],
        "recent_evidence_logs": [
            {
                **dict(l),
                "integrity_ok": bool(l["integrity_ok"]) if l["integrity_ok"] is not None else None,
                "details": json.loads(l["details_json"] or "{}"),
            }
            for l in logs
        ],
        "legal_clearance_items": clearance,
        "mv_act_sections": sections,
        "workflow_stages": TEN_STAGE_WORKFLOW,
        "safeguards": TEN_SAFEGUARDS,
        "official_sources": OFFICIAL_SOURCES,
    }


@router.get("/api/police/challans/export.csv")
def export_challans_csv(user: dict[str, Any] = Depends(require_roles("police", "admin"))):
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT c.challan_number, c.status, c.source_type, c.device_id, c.location,
                   c.incident_at, c.vehicle_reg_number, c.mv_section, c.offence_title,
                   c.statutory_fine_amount, c.ai_confidence, c.evidence_sha256,
                   c.reviewed_by_name, c.reviewed_by_badge, c.notice_proof_ref,
                   c.payment_status, c.payment_ref, c.court_ref,
                   (SELECT COUNT(*) FROM challan_disputes d WHERE d.challan_id = c.id) AS dispute_count
            FROM challans c ORDER BY c.id DESC
            """
        ).fetchall()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([
        "Challan No", "Status", "Source", "Device ID", "Location", "Incident At",
        "Vehicle Reg", "MV Section", "Offence", "Fine (INR)", "AI Confidence",
        "Evidence SHA-256", "Officer Name", "Officer Badge", "Notice Proof Ref",
        "Payment Status", "Payment Ref", "Court Ref", "Disputes",
    ])
    for r in rows:
        w.writerow(list(r))
    return RawResponse(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="nammaauto_echallans_compliance.csv"'},
    )


@router.get("/api/police/challans")
def police_list_challans(
    status_filter: Optional[str] = Query(None, alias="status"),
    source_type: Optional[str] = None,
    mv_section: Optional[str] = None,
    search: Optional[str] = None,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    clauses: list[str] = []
    params: list[Any] = []
    if status_filter and status_filter != "all":
        clauses.append("status = ?")
        params.append(status_filter)
    if source_type and source_type != "all":
        clauses.append("source_type = ?")
        params.append(source_type)
    if mv_section and mv_section != "all":
        clauses.append("mv_section = ?")
        params.append(mv_section)
    if search:
        like = f"%{search.strip()}%"
        norm = f"%{_norm_reg(search)}%"
        clauses.append("(challan_number LIKE ? OR vehicle_reg_number LIKE ? OR REPLACE(REPLACE(vehicle_reg_number,'-',''),' ','') LIKE ? OR location LIKE ? OR offence_title LIKE ?)")
        params.extend([like, like, norm, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        rows = conn.execute(f"SELECT * FROM challans {where} ORDER BY id DESC LIMIT 200", params).fetchall()
        return [_enrich_challan(conn, r, public_mask=False) for r in rows]


@router.post("/api/police/challans")
async def police_capture_detection(
    request: Request,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    ctype = request.headers.get("content-type", "")
    up_bytes: Optional[bytes] = None
    up_name: Optional[str] = None
    up_mime: str = "image/png"
    if "multipart/form-data" in ctype:
        form = await request.form()
        data = {k: v for k, v in form.items() if not hasattr(v, "filename")}
        up = form.get("file") or form.get("evidence_file")
        if up is not None and hasattr(up, "filename") and getattr(up, "filename", None):
            up_bytes = await up.read()
            up_name = up.filename
            up_mime = up.content_type or mimetypes.guess_type(up_name)[0] or "image/png"
    else:
        data = await request.json()

    reg = str(data.get("vehicle_reg_number") or "").strip().upper()
    if not reg:
        raise HTTPException(status_code=400, detail="vehicle_reg_number is required.")
    mv_code = str(data.get("mv_section") or "177").strip().upper()
    source_type = str(data.get("source_type") or "anpr_cctv").strip().lower()
    valid_sources = {"anpr_cctv", "red_light_cam", "speed_cam", "helmet_ai", "auto_distance_monitor", "field_officer"}
    if source_type not in valid_sources:
        raise HTTPException(status_code=400, detail="Invalid source_type.")

    now = utc_now_iso()
    chl_num = _gen_challan_ref("SMG-CHL")
    device_id = str(data.get("device_id") or "SMG-CAM-FIELD").strip()
    location = str(data.get("location") or "Shivamogga").strip()
    ai_conf = float(data["ai_confidence"]) if str(data.get("ai_confidence") or "").strip() not in ("", "None", "null") else 0.85

    with db_session() as conn:
        sec = conn.execute("SELECT * FROM mv_act_sections WHERE code = ?", (mv_code,)).fetchone()
        if not sec:
            raise HTTPException(status_code=400, detail=f"Unknown MV Act section '{mv_code}'.")
        fine_amt = float(data.get("statutory_fine_amount") or sec["default_fine"])
        offence = str(data.get("offence_title") or sec["title"]).strip()
        config.ensure_directories()

        if up_bytes:
            if len(up_bytes) > config.MAX_UPLOAD_BYTES:
                raise HTTPException(status_code=400, detail="Evidence file exceeds 5 MB limit.")
            ext = Path(up_name or "evidence.png").suffix.lower() or ".png"
            if ext not in config.ALLOWED_UPLOAD_EXTENSIONS:
                raise HTTPException(status_code=400, detail="Unsupported evidence file type.")
            stored_fname = f"chl_{secrets.token_hex(8)}{ext}"
            ev_path = config.CHALLANS_UPLOAD_DIR / stored_fname
            ev_path.write_bytes(up_bytes)
        else:
            stored_fname = f"chl_{secrets.token_hex(8)}.png"
            ev_path = _generate_evidence_png(
                stored_fname,
                challan_no=chl_num,
                source_label=source_type.upper(),
                plate=reg,
                location=location[:46],
                captured_at=now,
                device_id=device_id,
                highlight_note=f"{offence[:56]} — awaiting officer review",
            )
            up_mime = "image/png"

        digest = _sha256_file(ev_path)
        size_b = ev_path.stat().st_size
        vrow = conn.execute("SELECT id, driver_id FROM vehicles WHERE REPLACE(REPLACE(UPPER(vehicle_reg_number),'-',''),' ','') = ?", (_norm_reg(reg),)).fetchone()
        flags = ["HUMAN_REVIEW_REQUIRED"]
        if ai_conf < 0.75:
            flags.append("LOW_CONFIDENCE_ANPR")
        bsa_meta = {
            "bsa_section": "Bharatiya Sakshya Adhiniyam, 2023 — Section 63",
            "device_id": device_id,
            "capture_method": source_type,
            "custodian": "NammaAuto Shivamogga Evidence Vault (Simulated)",
            "captured_at": now,
            "sha256_digest": digest,
            "certificate_status": "prototype_metadata_only",
        }
        cur = conn.execute(
            """
            INSERT INTO challans (
                challan_number, status, source_type, device_id, location, incident_at,
                vehicle_reg_number, driver_id, vehicle_id, owner_name,
                mv_section, offence_title, statutory_fine_amount, ai_confidence,
                ai_flags_json, evidence_filename, evidence_sha256, evidence_mime,
                evidence_size_bytes, evidence_uploaded_at, bsa_sec63_metadata_json,
                created_at, updated_at
            ) VALUES (?, 'pending_officer_review', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                chl_num, source_type, device_id, location, now,
                reg, vrow["driver_id"] if vrow else None, vrow["id"] if vrow else None,
                str(data.get("owner_name") or "Registered Owner (Unverified)").strip(),
                mv_code, offence, fine_amt, ai_conf,
                json.dumps(flags), stored_fname, digest, up_mime, size_b, now, json.dumps(bsa_meta),
                now, now,
            ),
        )
        cid = int(cur.lastrowid)
        _log_evidence_event(conn, challan_id=cid, action="evidence_captured", actor=user, sha256_checked=digest, integrity_ok=True, details={"device_id": device_id, "source": source_type})
        log_audit(conn, actor=user, action="challan_detection_captured", entity_type="challan", entity_id=chl_num, details={"vehicle_reg_number": reg, "mv_section": mv_code, "sha256": digest})
        out = _enrich_challan(conn, conn.execute("SELECT * FROM challans WHERE id = ?", (cid,)).fetchone(), public_mask=False)

    await ws_manager.broadcast("challan_updated", {"challan_id": cid, "challan_number": chl_num, "status": "pending_officer_review"})
    return out


@router.post("/api/police/challans/{challan_id}/review")
async def police_review_challan(
    challan_id: int,
    payload: ChallanReviewRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    decision = payload.decision.strip().lower()
    if decision not in ("issue", "reject"):
        raise HTTPException(status_code=400, detail="decision must be 'issue' or 'reject'.")
    now = utc_now_iso()
    badge = user.get("badge_number") or f"SMG-{user['role'].upper()}-{user['id']}"

    with db_session() as conn:
        chl = conn.execute("SELECT * FROM challans WHERE id = ?", (challan_id,)).fetchone()
        if not chl:
            raise HTTPException(status_code=404, detail="Challan not found.")
        if decision == "issue":
            if not payload.legal_authority_confirmed:
                raise HTTPException(
                    status_code=400,
                    detail="Officer legal authority confirmation checkbox must be ticked before issuing an e-Challan notice.",
                )
            if not chl["evidence_filename"]:
                raise HTTPException(status_code=400, detail="Cannot issue challan without preserved evidence.")
            mv_code = (payload.mv_section or chl["mv_section"]).strip().upper()
            sec = conn.execute("SELECT * FROM mv_act_sections WHERE code = ?", (mv_code,)).fetchone()
            if not sec:
                raise HTTPException(status_code=400, detail=f"Invalid MV Act section '{mv_code}'.")
            fine_amt = payload.fine_amount if payload.fine_amount is not None else float(chl["statutory_fine_amount"] or sec["default_fine"])
            owner_name = payload.owner_name if payload.owner_name is not None else chl["owner_name"]
            liability_note = payload.driver_liability_note if payload.driver_liability_note is not None else chl["driver_liability_note"]
            notice_ref = f"NTC-{chl['challan_number']}-SIM"
            deadline = (date.today() + timedelta(days=30)).isoformat()
            conn.execute(
                """
                UPDATE challans
                SET status = 'issued', mv_section = ?, offence_title = ?, statutory_fine_amount = ?,
                    owner_name = ?, driver_liability_note = ?,
                    reviewed_by_officer_id = ?, reviewed_by_name = ?, reviewed_by_badge = ?,
                    reviewed_at = ?, officer_decision_reason = ?,
                    notice_served_at = ?, notice_channel = ?, notice_proof_ref = ?,
                    dispute_deadline = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    mv_code, sec["title"] if payload.mv_section else chl["offence_title"], fine_amt,
                    owner_name, liability_note,
                    user["id"], user["full_name"], badge, now, payload.reason or "Evidence and section verified by officer.",
                    now, payload.notice_channel or "sms_and_portal_simulated", notice_ref, deadline, now, challan_id,
                ),
            )
            _log_evidence_event(conn, challan_id=challan_id, action="officer_verified_issued", actor=user, sha256_checked=chl["evidence_sha256"], integrity_ok=True, details={"badge": badge, "notice_proof_ref": notice_ref, "mv_section": mv_code})
            log_audit(conn, actor=user, action="challan_issued", entity_type="challan", entity_id=chl["challan_number"], details={"mv_section": mv_code, "fine_amount": fine_amt, "officer_badge": badge})
        else:
            if not (payload.reason or "").strip():
                raise HTTPException(status_code=400, detail="Rejection reason is mandatory when dismissing a detection.")
            conn.execute(
                """
                UPDATE challans
                SET status = 'officer_rejected', reviewed_by_officer_id = ?, reviewed_by_name = ?,
                    reviewed_by_badge = ?, reviewed_at = ?, officer_decision_reason = ?, updated_at = ?
                WHERE id = ?
                """,
                (user["id"], user["full_name"], badge, now, payload.reason.strip(), now, challan_id),
            )
            _log_evidence_event(conn, challan_id=challan_id, action="officer_rejected", actor=user, details={"reason": payload.reason.strip()})
            log_audit(conn, actor=user, action="challan_rejected", entity_type="challan", entity_id=chl["challan_number"], details={"reason": payload.reason.strip()})

        updated = _enrich_challan(conn, conn.execute("SELECT * FROM challans WHERE id = ?", (challan_id,)).fetchone(), public_mask=False)

    await ws_manager.broadcast("challan_updated", {"challan_id": challan_id, "challan_number": updated["challan_number"], "status": updated["status"]})
    return updated


@router.post("/api/police/challans/{challan_id}/refer-court")
async def police_refer_court(
    challan_id: int,
    payload: ChallanReferCourtRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    now = utc_now_iso()
    court_ref = _gen_challan_ref("SMG-CRT")
    with db_session() as conn:
        chl = conn.execute("SELECT * FROM challans WHERE id = ?", (challan_id,)).fetchone()
        if not chl:
            raise HTTPException(status_code=404, detail="Challan not found.")
        conn.execute(
            "UPDATE challans SET status = 'referred_to_court', court_ref = ?, court_notes = ?, updated_at = ? WHERE id = ?",
            (court_ref, payload.court_notes or "", now, challan_id),
        )
        _log_evidence_event(conn, challan_id=challan_id, action="referred_to_court", actor=user, details={"court_ref": court_ref, "notes": payload.court_notes})
        log_audit(conn, actor=user, action="challan_referred_to_court", entity_type="challan", entity_id=chl["challan_number"], details={"court_ref": court_ref})
        updated = _enrich_challan(conn, conn.execute("SELECT * FROM challans WHERE id = ?", (challan_id,)).fetchone(), public_mask=False)
    await ws_manager.broadcast("challan_updated", {"challan_id": challan_id, "challan_number": updated["challan_number"], "status": "referred_to_court"})
    return updated


@router.patch("/api/police/challan-disputes/{dispute_id}")
async def police_update_dispute(
    dispute_id: int,
    payload: DisputeUpdateRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    valid = {"submitted", "under_review", "hearing_scheduled", "upheld_cancelled", "rejected"}
    if payload.status not in valid:
        raise HTTPException(status_code=400, detail=f"Invalid dispute status. Allowed: {', '.join(sorted(valid))}.")
    now = utc_now_iso()
    with db_session() as conn:
        dsp = conn.execute("SELECT * FROM challan_disputes WHERE id = ?", (dispute_id,)).fetchone()
        if not dsp:
            raise HTTPException(status_code=404, detail="Dispute not found.")
        decided = payload.status in ("upheld_cancelled", "rejected")
        conn.execute(
            """
            UPDATE challan_disputes
            SET status = ?, hearing_date = ?, authority_remarks = ?,
                decided_by = ?, decided_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                payload.status,
                payload.hearing_date if payload.hearing_date is not None else dsp["hearing_date"],
                payload.authority_remarks if payload.authority_remarks is not None else dsp["authority_remarks"],
                user["id"] if decided else dsp["decided_by"],
                now if decided else dsp["decided_at"],
                now,
                dispute_id,
            ),
        )
        new_chl_status = None
        if payload.status == "hearing_scheduled":
            new_chl_status = "under_hearing"
        elif payload.status == "upheld_cancelled":
            new_chl_status = "cancelled_after_hearing"
        elif payload.status == "rejected":
            new_chl_status = "issued"
        if new_chl_status:
            conn.execute("UPDATE challans SET status = ?, updated_at = ? WHERE id = ?", (new_chl_status, now, dsp["challan_id"]))
        _log_evidence_event(conn, challan_id=dsp["challan_id"], action=f"dispute_{payload.status}", actor=user, details={"dispute_ref": dsp["dispute_ref"], "hearing_date": payload.hearing_date, "remarks": payload.authority_remarks})
        log_audit(conn, actor=user, action="challan_dispute_updated", entity_type="challan_dispute", entity_id=dsp["dispute_ref"], details={"status": payload.status})
        out = dict(conn.execute("SELECT * FROM challan_disputes WHERE id = ?", (dispute_id,)).fetchone())
    await ws_manager.broadcast("challan_updated", {"challan_id": dsp["challan_id"], "dispute_ref": dsp["dispute_ref"], "status": new_chl_status or payload.status})
    return out


@router.patch("/api/admin/challans/clearance/{key}")
def admin_update_clearance(
    key: str,
    payload: ClearanceUpdateRequest,
    user: dict[str, Any] = Depends(require_roles("admin")),
):
    now = utc_now_iso()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM legal_clearance_items WHERE key = ?", (key,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Clearance checklist item not found.")
        st = payload.status if payload.status is not None else row["status"]
        notes = payload.notes if payload.notes is not None else row["notes"]
        conn.execute("UPDATE legal_clearance_items SET status = ?, notes = ?, updated_at = ? WHERE key = ?", (st, notes, now, key))
        log_audit(conn, actor=user, action="legal_clearance_updated", entity_type="legal_clearance", entity_id=key, details={"status": st, "notes": notes})
        out = dict(conn.execute("SELECT * FROM legal_clearance_items WHERE key = ?", (key,)).fetchone())
    return out
