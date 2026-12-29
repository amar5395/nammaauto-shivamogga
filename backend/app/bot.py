"""
NammaBot — Deterministic Intent, Slot-Extraction & Action Assistant for NammaAuto Shivamogga.

Honestly documented: Uses rule-based intent scoring + alias-aware fuzzy place matching over
Shivamogga's real SQLite stands/landmarks database, then invokes the real fare engine,
smart driver matcher, QR verifier, NLP grievance categorizer, and trip/ticket services.
No external opaque LLM calls or hallucinated data.
"""
from __future__ import annotations

import re
import sqlite3
from typing import Any, Optional

from .security import mask_license, mask_phone
from .services import (
    calculate_fare,
    classify_complaint,
    compute_permit_status,
    smart_match_drivers,
)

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

# Tokens we check for route separators like "from X to Y"
ROUTE_SPLIT_RE = re.compile(
    r"(?:\bfrom\b\s+)?(?P<pickup>[a-z0-9\s\.\-\(\)]+?)\s+(?:\bto\b|->|→|\btill\b)\s+(?P<drop>[a-z0-9\s\.\-\(\)]+?)(?:\s+(?:now|please|pls|today|night|at\s+night|with|for|right\s+now)\b.*)?$",
    re.IGNORECASE,
)
TRIP_REF_RE = re.compile(r"\b(SMG-TRIP-[A-Z0-9-]+|TKT-SMG-[A-Z0-9-]+)\b", re.IGNORECASE)
GRIEVANCE_REF_RE = re.compile(r"\b(SMG-CMP-[A-Z0-9-]+)\b", re.IGNORECASE)
QR_TOKEN_RE = re.compile(r"\b(NMA-[A-Z0-9-]+)\b", re.IGNORECASE)
VEHICLE_REG_RE = re.compile(r"\b(KA[\s\-]?\d{2}[\s\-]?[A-Z]{1,2}[\s\-]?\d{4})\b", re.IGNORECASE)


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", (text or "").lower())).strip()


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
    # Remove common filler words
    q = re.sub(r"\b(book|an|auto|rickshaw|cab|ride|trip|ticket|fare|price|cost|from|to|me|please|pls|go|travel|take|i|want|need|the|a|at|near|check|calculate|show|estimate)\b", " ", q)
    q = re.sub(r"\s+", " ", q).strip()
    if not q:
        return None

    # 1. Exact/substring alias match
    for aliases, canonical in PLACE_ALIASES:
        for alias in sorted(aliases, key=len, reverse=True):
            if alias in q or q == alias:
                for p in places:
                    if canonical in p["norm"]:
                        return p

    # 2. Direct substring match on stand/landmark name
    for p in places:
        if q in p["norm"] or p["norm"].startswith(q):
            return p

    # 3. Token overlap scoring (handles typos/partial names like "gopi circle" or "bus stand")
    q_tokens = {tok for tok in q.split() if len(tok) >= 3}
    if not q_tokens:
        return None
    best: Optional[tuple[float, dict[str, Any]]] = None
    for p in places:
        p_tokens = set(p["norm"].split())
        overlap = len(q_tokens & p_tokens)
        if overlap == 0:
            # Check prefix match for words like "kuvem" -> "kuvempu"
            overlap = sum(1 for qt in q_tokens if any(pt.startswith(qt) or qt.startswith(pt) for pt in p_tokens if len(pt) >= 4))
        if overlap > 0:
            score = overlap / max(len(q_tokens), 1)
            if p["type"] == "stand":
                score += 0.05
            if not best or score > best[0]:
                best = (score, p)
    return best[1] if best and best[0] >= 0.45 else None


def _extract_places_in_order(text: str, places: list[dict[str, Any]]) -> tuple[Optional[dict[str, Any]], Optional[dict[str, Any]]]:
    cleaned = text.strip()
    # Try explicit "from X to Y" or "X to Y" pattern first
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

    # Fallback: scan aliases in order of appearance inside the full message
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


def _build_booking_draft(
    conn: sqlite3.Connection,
    pickup: dict[str, Any],
    drop: dict[str, Any],
    *,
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
    }


def handle_bot_message(
    conn: sqlite3.Connection,
    message: str,
    user: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    raw = (message or "").strip()
    low = _norm(raw)
    role = user["role"] if user else "guest"
    places = _load_places(conn)

    default_quick = [
        {"label": "Book Bus Stand → Kuvempu Univ.", "message": "Book an auto from City Bus Stand to Kuvempu University"},
        {"label": "Fare: Railway → McGann", "message": "What is the fare from Railway Station to McGann Hospital?"},
        {"label": "Verify KA-14-A-4821", "message": "Verify NMA-DRV-4821-ACT"},
        {"label": "Prepaid Auto Stands", "message": "Show authorized auto stands"},
    ]

    if not raw:
        return {
            "intent": "greeting",
            "reply": (
                "Namaskara! I'm **NammaBot**, your Shivamogga Prepaid Auto assistant. "
                "Tell me your starting point and destination (for example, *\"Book from City Bus Stand to Kuvempu University\"*) "
                "and I'll calculate the official fare, match an authorized auto, collect simulated online payment, and generate your prepaid ticket!"
            ),
            "quick_actions": default_quick,
            "engine_note": "Deterministic NammaBot assistant backed by real Shivamogga Traffic Police APIs & fare engine.",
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
                "quick_actions": default_quick,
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
            "quick_actions": default_quick,
        }

    # 2. Verify driver/vehicle by QR token or KA-14 registration number
    qm = QR_TOKEN_RE.search(raw)
    vm = VEHICLE_REG_RE.search(raw)
    if qm or vm or any(k in low for k in ("verify ", "check qr", "scan qr", "check auto", "check driver")):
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
                    "quick_actions": default_quick,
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
                "quick_actions": default_quick,
            }

    # 3. Specific trip / ticket lookup
    tm = TRIP_REF_RE.search(raw)
    if tm or any(k in low for k in ("my trip", "my ticket", "last ticket", "latest ticket", "last trip", "booking status", "trip history")):
        if not user:
            return {
                "intent": "my_trips",
                "reply": "Please **sign in** (or click Demo Passenger login) so I can safely fetch your personal trips and prepaid tickets.",
                "requires_auth": True,
                "links": [{"label": "Sign In / Demo Login", "to": "/login"}],
                "quick_actions": default_quick,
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
        else:
            if role in ("police", "admin"):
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
                "quick_actions": default_quick,
            }
        return {
            "intent": "my_trips",
            "reply": f"Here are your **{len(trips_out)}** most recent trip(s) and ticket downloads:",
            "trips_list": trips_out,
            "links": [{"label": "View All Trips & Receipts", "to": "/trips" if role == "passenger" else "/driver/trips"}],
            "quick_actions": default_quick,
        }

    # 4. Booking or Fare Calculation intent (also catches direct "City Bus Stand to Kuvempu University")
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
            reply = (
                f"I've prepared your prepaid trip from **{pickup['name']}** to **{drop['name']}**!\n"
                f"Estimated road distance: **{dist_km:.2f} km** • Official standardized fare: **₹{fare_total:.2f}** (Rule v{draft['fare']['fare_rule_version']}).\n"
                f"{drv_text}\n\n"
                f"Click **Pay ₹{fare_total:.0f} Online** below to complete simulated demo payment and instantly generate your prepaid ticket & QR pass."
            )
            return {
                "intent": intent,
                "reply": reply,
                "booking_draft": draft,
                "links": [{"label": "Open Full Booking Screen", "to": "/book"}],
                "quick_actions": [
                    {"label": "Change to Night Fare", "message": f"Book from {pickup['name']} to {drop['name']} at night"},
                    {"label": "Add 2 Bags", "message": f"Book from {pickup['name']} to {drop['name']} with 2 bags"},
                    {"label": "Prepaid Auto Stands", "message": "Show authorized auto stands"},
                ],
                "engine_note": "Fare calculated via real Shivamogga standardized rule (Haversine × road tortuosity factor). Payment step is simulated for hackathon demo.",
            }
        # If user wanted to book/fare but missed one or both locations, guide them clearly!
        if any(w in low for w in ("book", "ride", "take me", "travel", "fare", "cost", "price", "ticket")):
            if pickup and not drop:
                return {
                    "intent": "booking_clarify",
                    "reply": f"Got pickup at **{pickup['name']}**! Where would you like to go? For example: *\"from {pickup['name']} to Kuvempu University\"*.",
                    "quick_actions": [
                        {"label": f"{pickup['name']} → Kuvempu Univ.", "message": f"Book from {pickup['name']} to Kuvempu University"},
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
                    "Sure! Just tell me your **starting place and destination** in Shivamogga — for example:\n"
                    "• *\"Book from City Bus Stand to Kuvempu University\"*\n"
                    "• *\"From Railway Station to McGann Hospital\"*\n"
                    "• *\"Fare from Gopi Circle to Airport\"*"
                ),
                "quick_actions": default_quick,
            }

    # 5. Grievance / Complaint reporting intent (runs real NLP categorizer)
    if any(k in low for k in ("complain", "complaint", "grievance", "overcharg", "refus", "rude", "unsafe", "harass", "cheat", "report driver", "scam", "extra money")):
        analysis = classify_complaint(raw)
        return {
            "intent": "grievance_report",
            "reply": (
                f"I'm sorry you experienced that. Our AI-assisted triage classified this as "
                f"**{analysis['category'].replace('_', ' ').title()}** (severity: **{analysis['severity'].upper()}**, "
                f"confidence: **{int(analysis['confidence'] * 100)}%**).\n"
                f"Open the Grievance Portal to attach evidence photo/trip details and get a tracking ID (`SMG-CMP-...`)."
            ),
            "ai_triage": analysis,
            "links": [{"label": "File Grievance with Evidence", "to": "/grievances"}],
            "quick_actions": default_quick,
            "engine_note": analysis["note"],
        }

    # 6. Auto stands / nearby prepaid stands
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
            "quick_actions": default_quick,
        }

    # 7. Greeting / Help / Role-guided assistant
    role_tips = {
        "passenger": [
            {"label": "Book Prepaid Auto", "to": "/book"},
            {"label": "My Trips & Receipts", "to": "/trips"},
            {"label": "File / Track Grievance", "to": "/grievances"},
        ],
        "driver": [
            {"label": "Driver Dashboard (Online/Requests)", "to": "/driver"},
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
    if any(k in low for k in ("hi", "hello", "hey", "namaskara", "help", "guide", "what can you do", "menu")):
        return {
            "intent": "help",
            "reply": (
                "Namaskara! I'm **NammaBot**, your guided assistant for **NammaAuto Shivamogga**. I can actually complete tasks for you right inside chat:\n"
                "• **Book & Pay + Generate Ticket:** *\"Book from City Bus Stand to Kuvempu University\"*\n"
                "• **Standardized Fare Check:** *\"Fare from Railway Station to McGann Hospital\"*\n"
                "• **QR / Auto Verification:** *\"Verify NMA-DRV-4821-ACT\"* or *\"Verify KA-14-A-4821\"*\n"
                "• **Stands, Trips & Grievances:** *\"Show auto stands\"*, *\"My tickets\"*, or *\"Driver overcharged me\"*"
            ),
            "links": role_tips.get(role, role_tips["guest"]),
            "quick_actions": default_quick,
            "engine_note": "Deterministic assistant backed by live database services. Simulated payment gateway for demo.",
        }

    # Default helpful fallback
    return {
        "intent": "fallback",
        "reply": (
            "I can help you book a prepaid auto, pay online (simulated demo), generate your ticket & QR pass, "
            "verify any driver/auto (`KA-14-...`), find stands, check fares, or report a grievance.\n"
            "Try clicking a quick action below or typing something like: **\"Book from City Bus Stand to Kuvempu University\"**."
        ),
        "links": role_tips.get(role, role_tips["guest"]),
        "quick_actions": default_quick,
    }
