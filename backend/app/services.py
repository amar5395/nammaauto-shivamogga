from __future__ import annotations

import csv
import io
import json
import math
import re
import sqlite3
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

import qrcode
from PIL import Image, ImageDraw, ImageFont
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
from app.db import get_setting_float, get_setting_int

EARTH_RADIUS_KM = 6371.0


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    rlat1, rlng1, rlat2, rlng2 = map(math.radians, (lat1, lng1, lat2, lng2))
    dlat = rlat2 - rlat1
    dlng = rlng2 - rlng1
    a = (
        math.sin(dlat / 2.0) ** 2
        + math.cos(rlat1) * math.cos(rlat2) * math.sin(dlng / 2.0) ** 2
    )
    c = 2.0 * math.asin(min(1.0, math.sqrt(a)))
    return EARTH_RADIUS_KM * c


def estimate_distance_and_duration(
    pickup_lat: float,
    pickup_lng: float,
    drop_lat: float,
    drop_lng: float,
    *,
    road_factor: float = config.DEFAULT_ROAD_FACTOR,
    avg_speed_kmph: float = config.DEFAULT_AVG_SPEED_KMPH,
) -> dict[str, Any]:
    straight_km = haversine_km(pickup_lat, pickup_lng, drop_lat, drop_lng)
    # If coordinates are identical or nearly identical, enforce minimum display precision
    road_km = straight_km * road_factor
    if straight_km < 0.05:
        road_km = 0.5
    duration_min = max(4, int(round((road_km / max(avg_speed_kmph, 10.0)) * 60.0 + 2.0)))
    return {
        "straight_line_km": round(straight_km, 2),
        "road_factor": round(road_factor, 2),
        "distance_km": round(road_km, 2),
        "est_duration_min": duration_min,
        "estimation_method": f"Haversine × {road_factor:.2f} Shivamogga road tortuosity factor (avg {avg_speed_kmph:.0f} km/h)",
    }


def get_active_fare_rule(conn: sqlite3.Connection) -> dict[str, Any]:
    row = conn.execute(
        "SELECT * FROM fare_rules WHERE is_active = 1 ORDER BY version DESC LIMIT 1"
    ).fetchone()
    if not row:
        row = conn.execute(
            "SELECT * FROM fare_rules ORDER BY version DESC LIMIT 1"
        ).fetchone()
    if not row:
        raise ValueError("No fare rules configured in database.")
    out = dict(row)
    out["max_distance_km"] = get_setting_float(
        conn, "max_auto_distance_km", config.DEFAULT_MAX_AUTO_DISTANCE_KM
    )
    out["over_distance_fine_amount"] = get_setting_float(
        conn, "over_distance_fine_amount", config.DEFAULT_OVER_DISTANCE_FINE_AMOUNT
    )
    out["pickup_free_distance_m"] = get_setting_float(
        conn, "pickup_free_distance_m", config.DEFAULT_PICKUP_FREE_DISTANCE_M
    )
    out["pickup_fee_step_m"] = get_setting_float(
        conn, "pickup_fee_step_m", config.DEFAULT_PICKUP_FEE_STEP_M
    )
    out["pickup_fee_per_step"] = get_setting_float(
        conn, "pickup_fee_per_step", config.DEFAULT_PICKUP_FEE_PER_STEP
    )
    out["pickup_fee_max"] = get_setting_float(
        conn, "pickup_fee_max", config.DEFAULT_PICKUP_FEE_MAX
    )
    return out


def calculate_pickup_convenience_fee(
    conn: sqlite3.Connection,
    pickup_approach_m: float = 0.0,
) -> dict[str, Any]:
    """
    Transparent tiered driver approach / pickup convenience fee.
    Default slab:
      - 0 to <500 m (incl. 250 m) : ₹0 (Free zone)
      - 500 to 749 m              : ₹5
      - 750 to 999 m              : ₹10
      - 1,000 to 1,249 m (1 km)   : ₹15
      - 1,500 m (1.5 km)          : ₹25
      - Every additional 250 m    : +₹5, capped at pickup_fee_max (₹75)
    """
    dist_m = max(0.0, float(pickup_approach_m or 0.0))
    free_m = max(0.0, get_setting_float(conn, "pickup_free_distance_m", config.DEFAULT_PICKUP_FREE_DISTANCE_M))
    step_m = max(50.0, get_setting_float(conn, "pickup_fee_step_m", config.DEFAULT_PICKUP_FEE_STEP_M))
    per_step = max(0.0, get_setting_float(conn, "pickup_fee_per_step", config.DEFAULT_PICKUP_FEE_PER_STEP))
    max_fee = max(per_step, get_setting_float(conn, "pickup_fee_max", config.DEFAULT_PICKUP_FEE_MAX))

    if dist_m < free_m:
        fee = 0.0
        tier = f"Free zone (<{int(free_m)} m)"
    else:
        # First paid slab starts at free_m (e.g. 500 m -> ₹5), then +₹5 per 250 m
        billable_m = max(1.0, dist_m - max(0.0, free_m - step_m))
        steps = max(1, int(math.floor((dist_m - free_m) / step_m)) + 1)
        fee = min(max_fee, round(steps * per_step, 2))
        low = int(free_m + (steps - 1) * step_m)
        high = int(free_m + steps * step_m - 1)
        if fee >= max_fee:
            tier = f"Max capped slab (≥{int(free_m)} m • ₹{fee:.0f} cap)"
        else:
            tier = f"{low}–{high} m slab ({steps} × ₹{per_step:.0f})"

    return {
        "pickup_approach_m": round(dist_m, 0),
        "pickup_free_distance_m": round(free_m, 0),
        "pickup_fee_step_m": round(step_m, 0),
        "pickup_fee_per_step": round(per_step, 2),
        "pickup_fee_max": round(max_fee, 2),
        "pickup_convenience_fee": round(fee, 2),
        "pickup_fee_tier": tier,
    }


def is_night_hour(hour: int, start_hour: int, end_hour: int) -> bool:
    if start_hour > end_hour:
        return hour >= start_hour or hour < end_hour
    return start_hour <= hour < end_hour


def calculate_fare(
    conn: sqlite3.Connection,
    *,
    pickup_lat: float,
    pickup_lng: float,
    drop_lat: float,
    drop_lng: float,
    wait_minutes: float = 0.0,
    luggage_count: int = 0,
    is_night: Optional[bool] = None,
    fare_rule: Optional[dict[str, Any]] = None,
    pickup_approach_m: Optional[float] = None,
    passenger_lat: Optional[float] = None,
    passenger_lng: Optional[float] = None,
) -> dict[str, Any]:
    rule = fare_rule or get_active_fare_rule(conn)
    road_factor = get_setting_float(
        conn, "road_tortuosity_factor", config.DEFAULT_ROAD_FACTOR
    )
    avg_speed = get_setting_float(conn, "avg_speed_kmph", config.DEFAULT_AVG_SPEED_KMPH)

    dist = estimate_distance_and_duration(
        pickup_lat,
        pickup_lng,
        drop_lat,
        drop_lng,
        road_factor=road_factor,
        avg_speed_kmph=avg_speed,
    )
    distance_km = dist["distance_km"]
    base_km = float(rule["base_distance_km"])
    min_fare = float(rule["minimum_fare"])
    per_km = float(rule["per_km_rate"])
    wait_rate = float(rule["waiting_per_min"])
    luggage_rate = float(rule["luggage_fee"])
    prepaid_fee = float(rule["prepaid_fee"])
    night_pct = float(rule["night_surcharge_pct"])

    if is_night is None:
        # IST (UTC+5:30)
        ist_now = datetime.now(timezone(timedelta(hours=5, minutes=30)))
        night_flag = is_night_hour(
            ist_now.hour, int(rule["night_start_hour"]), int(rule["night_end_hour"])
        )
    else:
        night_flag = bool(is_night)

    extra_km = max(0.0, distance_km - base_km)
    distance_charge = round(extra_km * per_km, 2)
    wait_mins = max(0.0, float(wait_minutes or 0.0))
    waiting_charge = round(wait_mins * wait_rate, 2)
    lug_cnt = max(0, int(luggage_count or 0))
    luggage_charge = round(lug_cnt * luggage_rate, 2)

    subtotal_for_night = min_fare + distance_charge + waiting_charge
    night_surcharge = round(subtotal_for_night * (night_pct / 100.0), 2) if night_flag else 0.0

    # Distance-based pickup approach convenience fee (from passenger GPS or explicit meters)
    effective_approach_m = 0.0
    approach_source = "none"
    if pickup_approach_m is not None and float(pickup_approach_m) > 0:
        effective_approach_m = float(pickup_approach_m)
        approach_source = "manual_or_gps"
    elif passenger_lat is not None and passenger_lng is not None:
        raw_m = haversine_km(float(passenger_lat), float(passenger_lng), float(pickup_lat), float(pickup_lng)) * 1000.0
        effective_approach_m = round(raw_m, 0)
        approach_source = "gps"

    approach = calculate_pickup_convenience_fee(conn, effective_approach_m)
    pickup_convenience_fee = approach["pickup_convenience_fee"]

    total_fare = round(
        min_fare
        + distance_charge
        + waiting_charge
        + luggage_charge
        + prepaid_fee
        + night_surcharge
        + pickup_convenience_fee,
        2,
    )

    max_distance_km = get_setting_float(
        conn, "max_auto_distance_km", config.DEFAULT_MAX_AUTO_DISTANCE_KM
    )
    fine_rate = get_setting_float(
        conn, "over_distance_fine_amount", config.DEFAULT_OVER_DISTANCE_FINE_AMOUNT
    )
    exceeds_max_distance = distance_km > max_distance_km
    excess_distance_km = round(max(0.0, distance_km - max_distance_km), 2)
    over_distance_fine = round(fine_rate, 2) if exceeds_max_distance else 0.0
    limit_warning = (
        f"Exceeds maximum authorized auto-rickshaw distance limit of {max_distance_km:.0f} km "
        f"by {excess_distance_km:.2f} km. Traffic Police over-distance fine of ₹{fine_rate:.0f} "
        f"will be automatically recorded upon trip completion."
        if exceeds_max_distance
        else None
    )

    return {
        "distance_km": dist["distance_km"],
        "straight_line_km": dist["straight_line_km"],
        "road_factor": dist["road_factor"],
        "est_duration_min": dist["est_duration_min"],
        "fare_rule_id": rule["id"],
        "fare_rule_version": rule["version"],
        "fare_rule_label": rule["label"],
        "base_fare": round(min_fare, 2),
        "base_distance_km": round(base_km, 2),
        "per_km_rate": round(per_km, 2),
        "extra_distance_km": round(extra_km, 2),
        "distance_charge": distance_charge,
        "wait_minutes": round(wait_mins, 1),
        "waiting_charge": waiting_charge,
        "luggage_count": lug_cnt,
        "luggage_charge": luggage_charge,
        "prepaid_fee": round(prepaid_fee, 2),
        "pickup_approach_m": approach["pickup_approach_m"],
        "pickup_convenience_fee": pickup_convenience_fee,
        "pickup_fee_tier": approach["pickup_fee_tier"],
        "pickup_free_distance_m": approach["pickup_free_distance_m"],
        "pickup_fee_step_m": approach["pickup_fee_step_m"],
        "pickup_fee_per_step": approach["pickup_fee_per_step"],
        "pickup_fee_max": approach["pickup_fee_max"],
        "pickup_approach_source": approach_source,
        "night_surcharge_pct": round(night_pct, 1),
        "night_surcharge": night_surcharge,
        "total_fare": total_fare,
        "is_night": night_flag,
        "estimation_method": dist["estimation_method"],
        "max_distance_km": round(max_distance_km, 2),
        "exceeds_max_distance": exceeds_max_distance,
        "excess_distance_km": excess_distance_km,
        "over_distance_fine": over_distance_fine,
        "limit_warning": limit_warning,
    }


def parse_iso_date(val: Optional[str]) -> Optional[date]:
    if not val:
        return None
    s = str(val).strip()
    if len(s) >= 10:
        try:
            return date.fromisoformat(s[:10])
        except ValueError:
            return None
    return None


def days_until(val: Optional[str]) -> Optional[int]:
    d = parse_iso_date(val)
    if d is None:
        return None
    return (d - date.today()).days


def compute_permit_status(
    valid_until: Optional[str],
    stored_status: str = "active",
    warning_days: int = config.DEFAULT_PERMIT_WARNING_DAYS,
) -> tuple[str, Optional[int]]:
    if stored_status == "suspended":
        return "suspended", days_until(valid_until)
    remaining = days_until(valid_until)
    if remaining is None:
        return stored_status, None
    if remaining < 0:
        return "expired", remaining
    if remaining <= warning_days:
        return "expiring_soon", remaining
    return "active", remaining


def count_driver_complaints(conn: sqlite3.Connection, driver_id: int) -> int:
    row = conn.execute(
        """
        SELECT COUNT(*) AS cnt FROM grievances
        WHERE driver_id = ? AND status != 'dismissed'
        """,
        (driver_id,),
    ).fetchone()
    return int(row["cnt"]) if row else 0


def smart_match_drivers(
    conn: sqlite3.Connection,
    pickup_lat: float,
    pickup_lng: float,
    *,
    exclude_driver_ids: Optional[set[int]] = None,
    preferred_driver_id: Optional[int] = None,
    require_online: bool = True,
) -> list[dict[str, Any]]:
    warning_days = get_setting_int(
        conn, "permit_warning_days", config.DEFAULT_PERMIT_WARNING_DAYS
    )
    excluded = exclude_driver_ids or set()
    query = """
        SELECT
            d.*,
            u.full_name, u.phone, u.email,
            v.id AS vehicle_id, v.vehicle_reg_number, v.vehicle_type, v.fuel_type,
            v.permit_number, v.permit_expiry, v.insurance_expiry, v.fc_expiry, v.status AS vehicle_status,
            v.qr_token AS vehicle_qr_token,
            s.name AS current_stand_name, s.lat AS stand_lat, s.lng AS stand_lng,
            hs.name AS home_stand_name, hs.lat AS home_lat, hs.lng AS home_lng
        FROM drivers d
        JOIN users u ON u.id = d.user_id
        LEFT JOIN vehicles v ON v.driver_id = d.id
        LEFT JOIN auto_stands s ON s.id = d.current_stand_id
        LEFT JOIN auto_stands hs ON hs.id = d.home_stand_id
        WHERE d.registration_status = 'active'
          AND u.is_active = 1
          AND v.id IS NOT NULL
          AND v.status = 'active'
    """
    if require_online:
        query += " AND d.is_online = 1"

    rows = conn.execute(query).fetchall()
    candidates: list[dict[str, Any]] = []

    for row in rows:
        d = dict(row)
        if d["id"] in excluded:
            continue

        # Permit & licence validity check
        permit_status, permit_days = compute_permit_status(
            d.get("permit_expiry"), "active", warning_days
        )
        lic_days = days_until(d.get("license_expiry"))
        if permit_status in ("expired", "suspended") or (lic_days is not None and lic_days < 0):
            continue

        # Determine driver coordinates
        dlat = d.get("current_lat") or d.get("stand_lat") or d.get("home_lat") or 13.9299
        dlng = d.get("current_lng") or d.get("stand_lng") or d.get("home_lng") or 75.5681
        prox_km = haversine_km(pickup_lat, pickup_lng, float(dlat), float(dlng))

        complaint_cnt = count_driver_complaints(conn, d["id"])
        rating = float(d.get("rating_avg") or 4.5)

        # Check active trip load (slight penalty if already on an active trip)
        active_load = conn.execute(
            """
            SELECT COUNT(*) AS cnt FROM trips
            WHERE driver_id = ? AND status IN ('accepted','arrived','in_progress')
            """,
            (d["id"],),
        ).fetchone()["cnt"]

        # Transparent deterministic scoring formula (0–100+ scale)
        proximity_score = max(0.0, 60.0 - prox_km * 3.5)
        rating_bonus = (rating - 3.0) * 6.0
        complaint_penalty = complaint_cnt * 12.0
        active_trip_penalty = active_load * 18.0
        expiring_penalty = 5.0 if permit_status == "expiring_soon" else 0.0
        preferred_bonus = 20.0 if (preferred_driver_id and d["id"] == preferred_driver_id) else 0.0

        score = round(
            proximity_score
            + rating_bonus
            + preferred_bonus
            - complaint_penalty
            - active_trip_penalty
            - expiring_penalty,
            2,
        )

        candidates.append(
            {
                "driver_id": d["id"],
                "vehicle_id": d["vehicle_id"],
                "driver_name": d["full_name"],
                "driver_code": d["driver_code"],
                "vehicle_reg_number": d["vehicle_reg_number"],
                "stand_name": d.get("current_stand_name") or d.get("home_stand_name"),
                "distance_to_pickup_km": round(prox_km, 2),
                "rating_avg": round(rating, 2),
                "complaint_count": complaint_cnt,
                "active_trips": active_load,
                "permit_status": permit_status,
                "permit_days_left": permit_days,
                "score": score,
            }
        )

    candidates.sort(key=lambda c: (-c["score"], c["distance_to_pickup_km"]))
    return candidates


# Deterministic Weighted Keyword NLP Complaint Auto-Categorizer
CATEGORY_RULES: dict[str, dict[str, Any]] = {
    "overcharging": {
        "base_severity": "medium",
        "keywords": {
            "overcharge": 3.0,
            "overcharged": 3.0,
            "extra fare": 3.0,
            "extra money": 2.5,
            "more money": 2.0,
            "double fare": 3.0,
            "high fare": 2.5,
            "meter": 2.0,
            "no meter": 2.5,
            "excess": 2.0,
            "loot": 2.5,
            "too much": 1.8,
            "charged rs": 2.2,
            "charged ₹": 2.2,
            "demanded": 2.0,
            "rate chart": 1.8,
            "night charge": 2.0,
            "fare": 1.2,
        },
    },
    "refusal_of_service": {
        "base_severity": "medium",
        "keywords": {
            "refused": 3.2,
            "refusal": 3.2,
            "denied": 2.5,
            "would not go": 2.8,
            "won't go": 2.8,
            "said no": 2.5,
            "rejected": 2.0,
            "short distance": 2.2,
            "cancelled": 1.8,
            "left me": 2.2,
            "not willing": 2.2,
            "ignored": 1.5,
        },
    },
    "misconduct": {
        "base_severity": "high",
        "keywords": {
            "rude": 3.0,
            "abused": 3.5,
            "abusive": 3.5,
            "shouted": 2.8,
            "yelled": 2.8,
            "harass": 4.0,
            "harassed": 4.0,
            "harassment": 4.0,
            "threat": 4.0,
            "threatened": 4.0,
            "drunk": 4.0,
            "alcohol": 3.5,
            "misbehaved": 3.5,
            "misconduct": 3.5,
            "argument": 2.0,
            "fight": 3.0,
            "scolded": 2.2,
            "bad language": 3.0,
            "inappropriate": 3.0,
        },
    },
    "unsafe_driving": {
        "base_severity": "high",
        "keywords": {
            "rash": 3.5,
            "rash driving": 4.0,
            "reckless": 3.5,
            "speeding": 3.2,
            "overspeed": 3.5,
            "over speed": 3.5,
            "fast": 1.8,
            "accident": 4.0,
            "collision": 4.0,
            "red light": 3.0,
            "signal jump": 3.2,
            "wrong side": 3.5,
            "phone while driving": 3.5,
            "talking on phone": 2.5,
            "unsafe": 3.0,
            "dangerous": 3.2,
            "brake": 1.8,
            "hit": 2.2,
            "overtake": 2.2,
        },
    },
    "permit_mismatch": {
        "base_severity": "high",
        "keywords": {
            "mismatch": 3.5,
            "different driver": 3.5,
            "different photo": 3.5,
            "fake qr": 4.0,
            "fake": 2.8,
            "expired permit": 3.5,
            "no permit": 3.5,
            "suspended": 3.5,
            "wrong number": 2.8,
            "number plate": 3.0,
            "qr code": 2.5,
            "qr": 1.8,
            "unauthorised": 3.5,
            "unauthorized": 3.5,
            "impersonat": 4.0,
            "not registered": 3.2,
            "photo did not match": 3.8,
        },
    },
    "suspicious_activity": {
        "base_severity": "critical",
        "keywords": {
            "suspicious": 3.5,
            "detour": 2.8,
            "wrong route": 2.8,
            "unknown road": 3.2,
            "followed": 3.8,
            "stalking": 4.5,
            "kidnap": 5.0,
            "robbery": 4.5,
            "theft": 4.0,
            "stole": 4.0,
            "stolen": 4.0,
            "snatched": 4.0,
            "unsafe at night": 3.8,
            "emergency": 4.5,
            "locked": 3.2,
            "police help": 3.8,
            "scared": 2.5,
            "isolated": 3.0,
        },
    },
}

SEVERITY_BOOST_KEYWORDS = {
    "critical": ["kidnap", "robbery", "assault", "weapon", "knife", "emergency", "stalking", "hit and run", "blood", "injury"],
    "high": ["drunk", "alcohol", "harass", "threat", "accident", "fake qr", "impersonat", "suspended", "unsafe", "rash", "wrong side"],
}


def classify_complaint(description: str) -> dict[str, Any]:
    text = (description or "").lower().strip()
    if not text:
        return {
            "category": "other",
            "severity": "low",
            "confidence": 0.2,
            "matched_keywords": [],
            "note": "AI-assisted suggestion — officer reviews before enforcement",
        }

    scores: dict[str, float] = {}
    matched_map: dict[str, list[str]] = {}

    for cat, cfg in CATEGORY_RULES.items():
        cat_score = 0.0
        hits: list[str] = []
        for kw, weight in cfg["keywords"].items():
            # Word-boundary check for short tokens
            if len(kw) <= 3:
                found = bool(re.search(rf"\b{re.escape(kw)}\b", text))
            else:
                found = kw in text
            if found:
                cat_score += weight
                hits.append(kw)
        if cat_score > 0:
            scores[cat] = cat_score
            matched_map[cat] = hits

    if not scores:
        return {
            "category": "other",
            "severity": "low",
            "confidence": 0.32,
            "matched_keywords": [],
            "note": "AI-assisted suggestion — officer reviews before enforcement",
        }

    best_cat = max(scores, key=lambda k: scores[k])
    best_score = scores[best_cat]
    total_score = sum(scores.values())
    raw_conf = 0.45 + 0.35 * (best_score / max(total_score, 0.1)) + min(0.18, best_score * 0.03)
    confidence = round(min(0.96, raw_conf), 2)

    severity = CATEGORY_RULES[best_cat]["base_severity"]
    if any(kw in text for kw in SEVERITY_BOOST_KEYWORDS["critical"]):
        severity = "critical"
    elif any(kw in text for kw in SEVERITY_BOOST_KEYWORDS["high"]) and severity in ("low", "medium"):
        severity = "high"

    return {
        "category": best_cat,
        "severity": severity,
        "confidence": confidence,
        "matched_keywords": matched_map[best_cat][:8],
        "scores": {k: round(v, 2) for k, v in sorted(scores.items(), key=lambda x: -x[1])},
        "note": "AI-assisted suggestion — officer reviews before enforcement",
    }


def generate_qr_png_bytes(token: str, base_url: Optional[str] = None) -> bytes:
    """
    Generates a real QR PNG encoding ONLY the opaque public verification URL.
    Zero personal data (phone, licence, address, etc.) is embedded inside the QR payload.
    """
    root = (base_url or config.PUBLIC_BASE_URL).rstrip("/")
    payload_url = f"{root}/verify/{token}"
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_H,
        box_size=10,
        border=3,
    )
    qr.add_data(payload_url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0f2942", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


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


def ensure_sample_driver_avatar(
    filename: str,
    full_name: str,
    driver_code: str,
    bg_hex: str = "#0f2942",
    accent_hex: str = "#f59e0b",
    status_label: str = "DEMO PROFILE",
) -> Path:
    """Creates a clean stylized placeholder avatar PNG clearly marked as sample demo data."""
    config.ensure_directories()
    out_path = config.AVATARS_DIR / filename
    if out_path.exists():
        return out_path

    size = 360
    img = Image.new("RGB", (size, size), bg_hex)
    draw = ImageDraw.Draw(img)

    # Subtle layered geometric backdrop
    draw.ellipse((-40, -60, size + 40, size - 40), fill=bg_hex)
    draw.ellipse((25, 25, size - 25, size - 25), outline=accent_hex, width=6)

    # Stylized shoulders & head silhouette
    draw.ellipse((115, 76, 245, 206), fill="#e2e8f0")
    draw.pieslice((58, 212, 302, 390), start=180, end=360, fill="#cbd5e1")

    # Collar / uniform accent stripe
    draw.polygon([(145, 224), (180, 272), (215, 224)], fill=accent_hex)

    # Initials badge on silhouette chest
    parts = [p for p in full_name.strip().split() if p]
    initials = "".join(p[0].upper() for p in parts[:2]) or "DR"
    f_big = _load_pil_font(52, bold=True)
    bbox = draw.textbbox((0, 0), initials, font=f_big)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text(((size - tw) / 2, 112), initials, fill="#0f2942", font=f_big)

    # Bottom banner clearly stating sample/demo avatar
    draw.rectangle((0, size - 68, size, size), fill="#0b1f33")
    draw.rectangle((0, size - 72, size, size - 68), fill=accent_hex)

    f_code = _load_pil_font(22, bold=True)
    f_sub = _load_pil_font(14, bold=False)
    cb = draw.textbbox((0, 0), driver_code, font=f_code)
    draw.text(((size - (cb[2] - cb[0])) / 2, size - 59), driver_code, fill="#ffffff", font=f_code)
    sb = draw.textbbox((0, 0), f"SAMPLE • {status_label}", font=f_sub)
    draw.text(((size - (sb[2] - sb[0])) / 2, size - 28), f"SAMPLE • {status_label}", fill="#fbbf24", font=f_sub)

    img.save(out_path, format="PNG")
    return out_path


def get_driver_alerts(conn: sqlite3.Connection, driver_id: int) -> list[dict[str, Any]]:
    warning_days = get_setting_int(
        conn, "permit_warning_days", config.DEFAULT_PERMIT_WARNING_DAYS
    )
    threshold = get_setting_int(
        conn, "repeat_complaint_threshold", config.DEFAULT_REPEAT_COMPLAINT_THRESHOLD
    )
    row = conn.execute(
        """
        SELECT d.license_expiry, d.registration_status,
               v.permit_expiry, v.insurance_expiry, v.fc_expiry, v.vehicle_reg_number
        FROM drivers d
        LEFT JOIN vehicles v ON v.driver_id = d.id
        WHERE d.id = ?
        """,
        (driver_id,),
    ).fetchone()
    if not row:
        return []
    alerts: list[dict[str, Any]] = []
    checks = [
        ("Driving Licence", row["license_expiry"]),
        ("Auto Permit", row["permit_expiry"]),
        ("Insurance", row["insurance_expiry"]),
        ("Fitness Certificate (FC)", row["fc_expiry"]),
    ]
    for label, exp in checks:
        rem = days_until(exp)
        if rem is None:
            continue
        if rem < 0:
            alerts.append(
                {
                    "type": "expired",
                    "severity": "critical",
                    "title": f"{label} Expired",
                    "message": f"{label} expired {abs(rem)} day(s) ago ({exp}). Please renew immediately.",
                    "days_left": rem,
                    "expiry_date": exp,
                }
            )
        elif rem <= warning_days:
            alerts.append(
                {
                    "type": "expiring_soon",
                    "severity": "high",
                    "title": f"{label} Expiring Soon",
                    "message": f"{label} expires in {rem} day(s) on {exp}. Submit renewal request.",
                    "days_left": rem,
                    "expiry_date": exp,
                }
            )

    if row["registration_status"] == "suspended":
        alerts.append(
            {
                "type": "suspended",
                "severity": "critical",
                "title": "Registration Suspended",
                "message": "Your driver registration is currently suspended by Traffic Police.",
            }
        )

    c_cnt = count_driver_complaints(conn, driver_id)
    if c_cnt >= threshold:
        alerts.append(
            {
                "type": "repeat_complaints",
                "severity": "high",
                "title": "Repeat Complaint Warning",
                "message": f"{c_cnt} safety/fare complaints recorded on this profile. Subject to officer review.",
            }
        )
    return alerts


def get_system_alerts(conn: sqlite3.Connection) -> dict[str, Any]:
    warning_days = get_setting_int(
        conn, "permit_warning_days", config.DEFAULT_PERMIT_WARNING_DAYS
    )
    threshold = get_setting_int(
        conn, "repeat_complaint_threshold", config.DEFAULT_REPEAT_COMPLAINT_THRESHOLD
    )

    expiring_rows = conn.execute(
        """
        SELECT d.id AS driver_id, d.driver_code, u.full_name AS driver_name,
               d.license_expiry, d.registration_status,
               v.id AS vehicle_id, v.vehicle_reg_number,
               v.permit_number, v.permit_expiry, v.insurance_expiry, v.fc_expiry
        FROM drivers d
        JOIN users u ON u.id = d.user_id
        LEFT JOIN vehicles v ON v.driver_id = d.id
        """
    ).fetchall()

    expiring_permits: list[dict[str, Any]] = []
    for r in expiring_rows:
        checks = [
            ("Permit", r["permit_expiry"]),
            ("Licence", r["license_expiry"]),
            ("Insurance", r["insurance_expiry"]),
            ("FC", r["fc_expiry"]),
        ]
        for doc_label, exp in checks:
            rem = days_until(exp)
            if rem is not None and rem <= warning_days:
                expiring_permits.append(
                    {
                        "driver_id": r["driver_id"],
                        "driver_code": r["driver_code"],
                        "driver_name": r["driver_name"],
                        "vehicle_id": r["vehicle_id"],
                        "vehicle_reg_number": r["vehicle_reg_number"],
                        "document_type": doc_label,
                        "expiry_date": exp,
                        "days_left": rem,
                        "status": "expired" if rem < 0 else "expiring_soon",
                    }
                )
    expiring_permits.sort(key=lambda x: x["days_left"])

    offenders_rows = conn.execute(
        """
        SELECT d.id AS driver_id, d.driver_code, u.full_name AS driver_name,
               d.registration_status, v.vehicle_reg_number,
               COUNT(g.id) AS complaint_count,
               SUM(CASE WHEN g.status IN ('submitted','acknowledged','under_investigation') THEN 1 ELSE 0 END) AS open_complaints,
               MAX(g.created_at) AS latest_complaint_at
        FROM grievances g
        JOIN drivers d ON d.id = g.driver_id
        JOIN users u ON u.id = d.user_id
        LEFT JOIN vehicles v ON v.driver_id = d.id
        WHERE g.status != 'dismissed'
        GROUP BY d.id
        HAVING COUNT(g.id) >= ?
        ORDER BY complaint_count DESC, latest_complaint_at DESC
        """,
        (threshold,),
    ).fetchall()

    repeat_offenders = [dict(r) for r in offenders_rows]
    return {
        "expiring_permits": expiring_permits,
        "repeat_offenders": repeat_offenders,
        "warning_days": warning_days,
        "repeat_threshold": threshold,
    }


def generate_trip_receipt_pdf(receipt: dict[str, Any]) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=f"NammaAuto Receipt {receipt['trip_ref']}",
    )
    styles = getSampleStyleSheet()
    navy = colors.HexColor("#0f2942")
    amber = colors.HexColor("#f59e0b")
    slate = colors.HexColor("#334155")
    light_bg = colors.HexColor("#f8fafc")

    title_style = ParagraphStyle(
        "TitleStyle", parent=styles["Heading1"], fontSize=18, textColor=navy, spaceAfter=2
    )
    sub_style = ParagraphStyle(
        "SubStyle", parent=styles["Normal"], fontSize=9.5, textColor=slate, spaceAfter=8
    )
    sec_style = ParagraphStyle(
        "SecStyle", parent=styles["Heading3"], fontSize=11, textColor=navy, spaceBefore=10, spaceAfter=4
    )
    small_style = ParagraphStyle(
        "SmallStyle", parent=styles["Normal"], fontSize=8.2, textColor=colors.HexColor("#64748b"), leading=11
    )

    story: list[Any] = []

    # Header banner table
    header_data = [
        [
            Paragraph("<b>NammaAuto Shivamogga</b><br/><font size='9' color='#e2e8f0'>Shivamogga Traffic Police • Standardized Prepaid Auto Receipt</font>", ParagraphStyle("H", textColor=colors.white, fontSize=15, leading=18)),
            Paragraph(f"<b>RECEIPT</b><br/><font size='9' color='#fbbf24'>{receipt['trip_ref']}</font>", ParagraphStyle("HR", textColor=colors.white, fontSize=11, alignment=2, leading=14)),
        ]
    ]
    header_tbl = Table(header_data, colWidths=[125 * mm, 49 * mm])
    header_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), navy),
                ("LINEBELOW", (0, 0), (-1, -1), 3, amber),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                ("TOPPADDING", (0, 0), (-1, -1), 10),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
            ]
        )
    )
    story.append(header_tbl)
    story.append(Spacer(1, 10))

    story.append(Paragraph("Trip Summary", sec_style))
    meta_rows = [
        ["Trip Reference", receipt["trip_ref"], "Status", str(receipt["status"]).upper()],
        ["Passenger", receipt.get("passenger_name", "-"), "Fare Rule", f"Version v{receipt['fare_rule_version']}"],
        ["Driver", f"{receipt.get('driver_name') or 'Pending Assignment'} ({receipt.get('driver_code') or '-'})", "Auto Reg. No.", receipt.get("vehicle_reg_number") or "-"],
        ["Pickup", receipt["pickup_name"], "Requested At", str(receipt.get("requested_at", ""))[:19].replace("T", " ")],
        ["Destination", receipt["drop_name"], "Completed At", str(receipt.get("completed_at") or "-")[:19].replace("T", " ")],
        ["Est. Road Distance", f"{receipt['distance_km']:.2f} km (Haversine × {receipt['road_factor']:.2f})", "Est. Duration", f"{receipt['est_duration_min']} min"],
        [
            "Ticket Code",
            receipt.get("ticket_code") or f"TKT-{receipt['trip_ref']}",
            "Payment",
            f"{str(receipt.get('payment_status') or 'pending').upper()} ({str(receipt.get('payment_method') or 'Prepaid').upper()})",
        ],
    ]
    if receipt.get("payment_ref"):
        meta_rows.append(
            [
                "Payment Ref",
                receipt["payment_ref"],
                "Paid At",
                str(receipt.get("paid_at") or "-")[:19].replace("T", " "),
            ]
        )
    meta_tbl = Table(meta_rows, colWidths=[34 * mm, 64 * mm, 30 * mm, 46 * mm])
    meta_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), light_bg),
                ("BACKGROUND", (2, 0), (2, -1), light_bg),
                ("TEXTCOLOR", (0, 0), (0, -1), navy),
                ("TEXTCOLOR", (2, 0), (2, -1), navy),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(meta_tbl)
    story.append(Spacer(1, 10))

    story.append(Paragraph("Standardized Fare Breakdown (INR)", sec_style))
    fare_rows = [
        ["Component", "Basis", "Amount (₹)"],
        ["Minimum Base Fare", "Standard minimum slab", f"{receipt['base_fare']:.2f}"],
        ["Extra Distance Charge", f"{receipt['extra_distance_km']:.2f} km beyond base slab", f"{receipt['distance_charge']:.2f}"],
        ["Waiting Charge", f"{receipt.get('wait_minutes', 0):.1f} min waiting", f"{receipt['waiting_charge']:.2f}"],
        ["Luggage Fee", f"{receipt.get('luggage_count', 0)} piece(s)", f"{receipt['luggage_charge']:.2f}"],
        ["Prepaid Booth Fee", "Fixed booth facilitation fee", f"{receipt['prepaid_fee']:.2f}"],
        ["Pickup Convenience Fee", f"{int(receipt.get('pickup_approach_m', 0))} m driver approach" if float(receipt.get("pickup_convenience_fee", 0) or 0) > 0 else "At pickup (free zone)", f"{float(receipt.get('pickup_convenience_fee', 0) or 0):.2f}"],
        ["Night Surcharge", "Applied" if receipt.get("is_night") else "Not applicable (daytime)", f"{receipt['night_surcharge']:.2f}"],
        ["TOTAL STANDARDIZED FARE", f"Fare Rule v{receipt['fare_rule_version']}", f"₹ {receipt['final_fare']:.2f}"],
    ]
    fare_tbl = Table(fare_rows, colWidths=[68 * mm, 70 * mm, 36 * mm])
    fare_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), navy),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#fef3c7")),
                ("TEXTCOLOR", (0, -1), (-1, -1), navy),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("ALIGN", (2, 0), (2, -1), "RIGHT"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(fare_tbl)
    story.append(Spacer(1, 10))

    if receipt.get("over_limit_flag") or float(receipt.get("excess_distance_km") or 0) > 0:
        max_km = float(receipt.get("max_distance_km") or config.DEFAULT_MAX_AUTO_DISTANCE_KM)
        excess_km = float(receipt.get("excess_distance_km") or max(0.0, float(receipt.get("distance_km") or 0) - max_km))
        fine_amt = float(receipt.get("over_distance_fine") or config.DEFAULT_OVER_DISTANCE_FINE_AMOUNT)
        warn_tbl = Table(
            [
                [
                    Paragraph(
                        f"<b>OVER-DISTANCE PERMIT WARNING:</b> Exceeded {max_km:.0f} km limit by "
                        f"<b>{excess_km:.2f} km</b> — Traffic Police Fine <b>₹{fine_amt:.0f}</b> applicable.",
                        ParagraphStyle("WarnStyle", parent=styles["Normal"], fontSize=8.8, textColor=colors.HexColor("#991b1b"), leading=12),
                    )
                ]
            ],
            colWidths=[174 * mm],
        )
        warn_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#fef2f2")),
                    ("BOX", (0, 0), (-1, -1), 1.0, colors.HexColor("#dc2626")),
                    ("LEFTPADDING", (0, 0), (-1, -1), 10),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                    ("TOPPADDING", (0, 0), (-1, -1), 7),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ]
            )
        )
        story.append(warn_tbl)
        story.append(Spacer(1, 10))

    story.append(Spacer(1, 2))

    # Optional QR verification block for prepaid ticket
    qr_token = receipt.get("driver_qr_token")
    if qr_token:
        try:
            qr_png = generate_qr_png_bytes(qr_token)
            qr_img = RLImage(io.BytesIO(qr_png), width=26 * mm, height=26 * mm)
            qr_box = Table(
                [
                    [
                        qr_img,
                        Paragraph(
                            f"<b>Prepaid Ticket &amp; Vehicle Verification QR</b><br/>"
                            f"<font size='8.5' color='#334155'>Scan inside the auto before boarding to verify driver &amp; permit validity.<br/>"
                            f"QR Token: <b>{qr_token}</b> • Ticket: <b>{receipt.get('ticket_code') or receipt['trip_ref']}</b><br/>"
                            f"Zero personal information is embedded inside this QR code.</font>",
                            ParagraphStyle("QRNote", parent=styles["Normal"], fontSize=9, leading=13, textColor=navy),
                        ),
                    ]
                ],
                colWidths=[32 * mm, 142 * mm],
            )
            qr_box.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, -1), light_bg),
                        ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#cbd5e1")),
                        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                        ("LEFTPADDING", (0, 0), (-1, -1), 8),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                        ("TOPPADDING", (0, 0), (-1, -1), 6),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ]
                )
            )
            story.append(qr_box)
            story.append(Spacer(1, 10))
        except Exception:
            pass

    story.append(HRFlowable(width="100%", thickness=0.75, color=colors.HexColor("#cbd5e1")))
    story.append(Spacer(1, 6))
    story.append(
        Paragraph(
            "<b>Verify Your Auto:</b> Scan the QR sticker displayed inside the vehicle at <i>/verify/{token}</i>. "
            "If overcharged or facing misconduct, file a grievance quoting Trip Reference <b>"
            f"{receipt['trip_ref']}</b>.<br/>"
            "<i>Note: Simulated prepaid payment confirmation. Sample demonstration portal built for Shivamogga Traffic Police Hackathon (PS 6). "
            "Distances use Haversine × configured road tortuosity factor rather than live paid routing APIs.</i>",
            small_style,
        )
    )

    doc.build(story)
    return buf.getvalue()


def generate_police_report_pdf(summary: dict[str, Any]) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=15 * mm,
        rightMargin=15 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title="NammaAuto Shivamogga Police Operations Report",
    )
    styles = getSampleStyleSheet()
    navy = colors.HexColor("#0f2942")
    amber = colors.HexColor("#f59e0b")
    slate = colors.HexColor("#334155")
    light_bg = colors.HexColor("#f8fafc")

    sec_style = ParagraphStyle(
        "Sec", parent=styles["Heading3"], fontSize=11, textColor=navy, spaceBefore=10, spaceAfter=4
    )
    small = ParagraphStyle(
        "Small", parent=styles["Normal"], fontSize=8, textColor=colors.HexColor("#64748b"), leading=10.5
    )

    story: list[Any] = []
    hdr = Table(
        [
            [
                Paragraph("<b>NammaAuto Shivamogga — Operations & Compliance Report</b><br/><font size='8.5' color='#e2e8f0'>Shivamogga Traffic Police • Prepaid Auto & Passenger Safety Portal</font>", ParagraphStyle("PH", textColor=colors.white, fontSize=13, leading=16)),
                Paragraph(f"Generated<br/><font size='8.5' color='#fbbf24'>{datetime.now().strftime('%Y-%m-%d %H:%M')}</font>", ParagraphStyle("PR", textColor=colors.white, fontSize=9, alignment=2, leading=12)),
            ]
        ],
        colWidths=[136 * mm, 44 * mm],
    )
    hdr.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), navy),
                ("LINEBELOW", (0, 0), (-1, -1), 3, amber),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ("TOPPADDING", (0, 0), (-1, -1), 9),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
            ]
        )
    )
    story.append(hdr)
    story.append(Spacer(1, 10))

    kpis = summary.get("kpis", {})
    story.append(Paragraph("Executive KPIs", sec_style))
    kpi_rows = [
        ["Registered Drivers", str(kpis.get("total_drivers", 0)), "Active / Verified", str(kpis.get("active_drivers", 0)), "Pending Review", str(kpis.get("pending_drivers", 0))],
        ["Suspended Drivers", str(kpis.get("suspended_drivers", 0)), "Total Vehicles", str(kpis.get("total_vehicles", 0)), "Online Drivers", str(kpis.get("online_drivers", 0))],
        ["Total Bookings", str(kpis.get("total_trips", 0)), "Completed Trips", str(kpis.get("completed_trips", 0)), "Avg Fare (₹)", f"₹ {kpis.get('avg_fare', 0):.2f}"],
        ["Total Revenue (₹)", f"₹ {kpis.get('total_revenue', 0):.2f}", "Open Complaints", str(kpis.get("pending_complaints", 0)), "Resolved Complaints", str(kpis.get("resolved_complaints", 0))],
        ["Max Distance Rule", f"{kpis.get('max_distance_km', 10):.0f} km", "Over-Limit Trips", str(kpis.get("over_limit_trips_count", 0)), "Over-Dist Violations", f"{kpis.get('over_distance_violations_count', 0)} (₹{kpis.get('over_distance_fines_total', 0):.0f})"],
    ]
    kt = Table(kpi_rows, colWidths=[34 * mm, 24 * mm, 34 * mm, 24 * mm, 36 * mm, 28 * mm])
    kt.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), light_bg),
                ("BACKGROUND", (2, 0), (2, -1), light_bg),
                ("BACKGROUND", (4, 0), (4, -1), light_bg),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("FONTNAME", (4, 0), (4, -1), "Helvetica-Bold"),
                ("TEXTCOLOR", (0, 0), (-1, -1), slate),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(kt)

    story.append(Paragraph("Stand-wise Utilization & Revenue", sec_style))
    stand_rows = [["Auto Stand", "Total Trips", "Completed", "Revenue (₹)"]]
    for s in summary.get("stand_stats", [])[:12]:
        stand_rows.append(
            [s["stand_name"], str(s["trip_count"]), str(s["completed_count"]), f"₹ {s['revenue']:.2f}"]
        )
    st = Table(stand_rows, colWidths=[88 * mm, 28 * mm, 28 * mm, 36 * mm])
    st.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), navy),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, light_bg]),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(st)

    story.append(Paragraph("Complaints by Category", sec_style))
    cat_rows = [["Category", "Count", "Open"]]
    for c in summary.get("complaints_by_category", []):
        cat_rows.append([c["category"].replace("_", " ").title(), str(c["count"]), str(c.get("open_count", 0))])
    if len(cat_rows) == 1:
        cat_rows.append(["No grievances recorded", "0", "0"])
    ct = Table(cat_rows, colWidths=[96 * mm, 42 * mm, 42 * mm])
    ct.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), navy),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("ALIGN", (1, 0), (-1, -1), "RIGHT"),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(ct)

    offenders = summary.get("repeat_offenders", [])
    if offenders:
        story.append(Paragraph("Repeat Complaint Alerts", sec_style))
        orows = [["Driver", "Code", "Vehicle", "Complaints", "Status"]]
        for o in offenders[:10]:
            orows.append(
                [o["driver_name"], o["driver_code"], o.get("vehicle_reg_number") or "-", str(o["complaint_count"]), str(o["registration_status"]).upper()]
            )
        ot = Table(orows, colWidths=[52 * mm, 30 * mm, 38 * mm, 26 * mm, 34 * mm])
        ot.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dc2626")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(ot)

    story.append(Spacer(1, 10))
    story.append(HRFlowable(width="100%", thickness=0.6, color=colors.HexColor("#cbd5e1")))
    story.append(Spacer(1, 4))
    story.append(
        Paragraph(
            "Sample demonstration dataset generated for Shivamogga Traffic Police Hackathon (PS 6). "
            "No real citizen PII is included. AI-assisted complaint categories are advisory and require officer review.",
            small,
        )
    )

    doc.build(story)
    return buf.getvalue()


def export_csv(conn: sqlite3.Connection, export_type: str) -> tuple[str, str]:
    buf = io.StringIO()
    writer = csv.writer(buf)

    if export_type == "trips":
        rows = conn.execute(
            """
            SELECT t.trip_ref, t.status, u.full_name AS passenger, d.driver_code,
                   v.vehicle_reg_number, t.pickup_name, t.drop_name, t.distance_km,
                   t.fare_rule_version, t.estimated_fare, t.final_fare, t.is_night,
                   t.requested_at, t.completed_at
            FROM trips t
            JOIN users u ON u.id = t.passenger_id
            LEFT JOIN drivers d ON d.id = t.driver_id
            LEFT JOIN vehicles v ON v.id = t.vehicle_id
            ORDER BY t.requested_at DESC
            """
        ).fetchall()
        writer.writerow(["Trip Ref", "Status", "Passenger", "Driver Code", "Vehicle", "Pickup", "Drop", "Distance (km)", "Fare Version", "Estimated Fare", "Final Fare", "Night", "Requested At", "Completed At"])
        for r in rows:
            writer.writerow(list(r))
        return "nammaauto_trips.csv", buf.getvalue()

    if export_type == "drivers":
        rows = conn.execute(
            """
            SELECT d.driver_code, u.full_name, u.email, u.phone, d.license_number,
                   d.license_expiry, d.registration_status, d.is_online, d.rating_avg,
                   v.vehicle_reg_number, v.fuel_type, v.permit_number, v.permit_expiry,
                   s.name AS home_stand
            FROM drivers d
            JOIN users u ON u.id = d.user_id
            LEFT JOIN vehicles v ON v.driver_id = d.id
            LEFT JOIN auto_stands s ON s.id = d.home_stand_id
            ORDER BY d.id
            """
        ).fetchall()
        writer.writerow(["Driver Code", "Name", "Email", "Phone", "Licence No", "Licence Expiry", "Status", "Online", "Rating", "Vehicle Reg", "Fuel", "Permit No", "Permit Expiry", "Home Stand"])
        for r in rows:
            writer.writerow(list(r))
        return "nammaauto_drivers.csv", buf.getvalue()

    if export_type == "complaints":
        rows = conn.execute(
            """
            SELECT g.complaint_ref, g.category, g.ai_suggested_category, g.ai_confidence,
                   g.severity, g.status, g.driver_code_ref, g.vehicle_reg_ref,
                   g.charged_amount, g.expected_amount, g.incident_location,
                   g.repeat_alert_flag, g.description, g.created_at, g.resolved_at
            FROM grievances g
            ORDER BY g.created_at DESC
            """
        ).fetchall()
        writer.writerow(["Complaint Ref", "Category", "AI Suggested", "Confidence", "Severity", "Status", "Driver Code", "Vehicle Reg", "Charged", "Expected", "Location", "Repeat Alert", "Description", "Created At", "Resolved At"])
        for r in rows:
            writer.writerow(list(r))
        return "nammaauto_complaints.csv", buf.getvalue()

    if export_type == "violations":
        rows = conn.execute(
            """
            SELECT vl.violation_ref, d.driver_code, v.vehicle_reg_number,
                   vl.violation_type, vl.fine_amount, vl.location,
                   vl.enforcement_action, vl.status, vl.occurred_at, vl.description
            FROM violations vl
            JOIN drivers d ON d.id = vl.driver_id
            LEFT JOIN vehicles v ON v.id = vl.vehicle_id
            ORDER BY vl.occurred_at DESC
            """
        ).fetchall()
        writer.writerow(["Violation Ref", "Driver Code", "Vehicle Reg", "Violation Type", "Fine (INR)", "Location", "Action", "Status", "Occurred At", "Description"])
        for r in rows:
            writer.writerow(list(r))
        return "nammaauto_violations.csv", buf.getvalue()

    if export_type == "fares":
        rows = conn.execute(
            """
            SELECT version, label, minimum_fare, base_distance_km, per_km_rate,
                   night_surcharge_pct, night_start_hour, night_end_hour,
                   waiting_per_min, luggage_fee, prepaid_fee, is_active, effective_from, notes
            FROM fare_rules ORDER BY version DESC
            """
        ).fetchall()
        writer.writerow(["Version", "Label", "Min Fare", "Base Km", "Per Km Rate", "Night %", "Night Start", "Night End", "Waiting/min", "Luggage Fee", "Prepaid Fee", "Active", "Effective From", "Notes"])
        for r in rows:
            writer.writerow(list(r))
        return "nammaauto_fares.csv", buf.getvalue()

    raise ValueError(f"Unsupported CSV export type: {export_type}")
