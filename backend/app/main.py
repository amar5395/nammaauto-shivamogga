from __future__ import annotations

import json
import mimetypes
import secrets
import sqlite3
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response as RawResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app import config
from app.bot import handle_bot_message
from app.db import (
    create_notification,
    db_session,
    get_setting,
    get_setting_float,
    get_setting_int,
    init_db,
    log_audit,
    row_to_dict,
    utc_now_iso,
)
from app.security import (
    create_access_token,
    get_current_user,
    hash_password,
    mask_email,
    mask_license,
    mask_phone,
    optional_user,
    require_roles,
    sanitize_user,
    verify_password,
)
from app.challans import (
    create_over_distance_challan,
    router as challans_router,
    seed_challan_system,
)
from app.integrations import (
    gemini_answer_fallback,
    router as integrations_router,
)
from app.db_admin import router as db_admin_router
from app.seed import seed_database
from app.services import (
    calculate_fare,
    classify_complaint,
    compute_permit_status,
    count_driver_complaints,
    days_until,
    export_csv,
    generate_police_report_pdf,
    generate_qr_png_bytes,
    generate_trip_receipt_pdf,
    get_active_fare_rule,
    get_driver_alerts,
    get_system_alerts,
    smart_match_drivers,
)
from app.ws import ws_manager


@asynccontextmanager
async def lifespan(app: FastAPI):
    config.ensure_directories()
    init_db()
    seed_database()
    seed_challan_system()
    yield


app = FastAPI(
    title="NammaAuto Shivamogga API",
    description="Integrated Prepaid Auto-Rickshaw Booking, Verified Driver & Vehicle Management, and Standardized Fare API for Shivamogga Traffic Police (PS 6).",
    version=config.APP_VERSION,
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _set_auth_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=config.TOKEN_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=False,
        max_age=config.TOKEN_EXPIRE_HOURS * 3600,
        path="/",
    )


def _gen_ref(prefix: str) -> str:
    stamp = datetime.now(timezone.utc).strftime("%y%m%d")
    rand = secrets.token_hex(2).upper()
    return f"{prefix}-{stamp}-{rand}"


def _fetch_driver_bundle(conn: sqlite3.Connection, user_id: int) -> tuple[Optional[dict[str, Any]], Optional[dict[str, Any]]]:
    drow = conn.execute(
        """
        SELECT d.*, hs.name AS home_stand_name, cs.name AS current_stand_name
        FROM drivers d
        LEFT JOIN auto_stands hs ON hs.id = d.home_stand_id
        LEFT JOIN auto_stands cs ON cs.id = d.current_stand_id
        WHERE d.user_id = ?
        """,
        (user_id,),
    ).fetchone()
    if not drow:
        return None, None
    driver = dict(drow)
    driver["is_online"] = bool(driver.get("is_online"))
    driver["photo_url"] = f"/api/public/driver-photo/{driver['driver_code']}"
    vrow = conn.execute(
        "SELECT * FROM vehicles WHERE driver_id = ? ORDER BY id DESC LIMIT 1",
        (driver["id"],),
    ).fetchone()
    vehicle = dict(vrow) if vrow else None
    if vehicle:
        warning_days = get_setting_int(conn, "permit_warning_days", config.DEFAULT_PERMIT_WARNING_DAYS)
        p_status, p_days = compute_permit_status(
            vehicle.get("permit_expiry"),
            "suspended" if vehicle.get("status") == "suspended" else "active",
            warning_days,
        )
        vehicle["permit_status"] = p_status
        vehicle["permit_days_left"] = p_days
    return driver, vehicle


def _save_upload_file(
    conn: sqlite3.Connection,
    *,
    upload: UploadFile,
    owner_type: str,
    owner_id: int,
    doc_type: str,
    uploaded_by: Optional[int],
    raw_bytes: bytes,
) -> dict[str, Any]:
    orig_name = Path(upload.filename or "document").name
    ext = Path(orig_name).suffix.lower()
    if ext not in config.ALLOWED_UPLOAD_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(config.ALLOWED_UPLOAD_EXTENSIONS))}.",
        )
    if len(raw_bytes) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(raw_bytes) > config.MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds maximum allowed size of 5 MB.")

    config.ensure_directories()
    stored_name = f"{secrets.token_hex(16)}{ext}"
    dest = config.DOCS_UPLOAD_DIR / stored_name
    dest.write_bytes(raw_bytes)
    mime = upload.content_type or mimetypes.guess_type(orig_name)[0] or "application/octet-stream"
    now = utc_now_iso()
    cur = conn.execute(
        """
        INSERT INTO documents
            (owner_type, owner_id, doc_type, original_filename, stored_filename, mime_type, size_bytes, uploaded_by, verified_status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
        """,
        (owner_type, owner_id, doc_type, orig_name, stored_name, mime, len(raw_bytes), uploaded_by, now),
    )
    doc_id = int(cur.lastrowid)
    if owner_type == "driver" and doc_type == "photo" and ext in {".jpg", ".jpeg", ".png", ".webp"}:
        conn.execute(
            "UPDATE drivers SET photo_filename = ?, updated_at = ? WHERE id = ?",
            (stored_name, now, owner_id),
        )
    return {
        "id": doc_id,
        "owner_type": owner_type,
        "owner_id": owner_id,
        "doc_type": doc_type,
        "original_filename": orig_name,
        "mime_type": mime,
        "size_bytes": len(raw_bytes),
        "verified_status": "pending",
        "url": f"/api/documents/{doc_id}/file",
        "created_at": now,
    }


def _enrich_trip(conn: sqlite3.Connection, row: sqlite3.Row) -> dict[str, Any]:
    t = dict(row)
    t["is_night"] = bool(t.get("is_night"))
    t["over_limit_flag"] = bool(t.get("over_limit_flag"))
    t["excess_distance_km"] = round(float(t.get("excess_distance_km") or 0.0), 2)
    t["over_distance_fine"] = round(float(t.get("over_distance_fine") or 0.0), 2)
    t["pickup_approach_m"] = round(float(t.get("pickup_approach_m") or 0.0), 0)
    t["pickup_convenience_fee"] = round(float(t.get("pickup_convenience_fee") or 0.0), 2)
    t["max_distance_km"] = get_setting_float(conn, "max_auto_distance_km", config.DEFAULT_MAX_AUTO_DISTANCE_KM)
    try:
        t["rejected_driver_ids"] = json.loads(t.get("rejected_driver_ids") or "[]")
    except Exception:
        t["rejected_driver_ids"] = []
    fb = conn.execute(
        "SELECT id, rating, comment, fare_paid, overcharged_flag, created_at FROM feedback WHERE trip_id = ?",
        (t["id"],),
    ).fetchone()
    t["feedback"] = dict(fb) if fb else None
    if t.get("feedback"):
        t["feedback"]["overcharged_flag"] = bool(t["feedback"]["overcharged_flag"])
    if t.get("driver_code"):
        t["driver_photo_url"] = f"/api/public/driver-photo/{t['driver_code']}"
    return t


TRIP_SELECT_SQL = """
    SELECT
        t.*,
        pu.full_name AS passenger_name, pu.phone AS passenger_phone,
        du.full_name AS driver_name, du.phone AS driver_phone,
        d.driver_code, d.qr_token AS driver_qr_token, d.rating_avg AS driver_rating_avg,
        v.vehicle_reg_number, v.vehicle_type, v.fuel_type, v.qr_token AS vehicle_qr_token,
        s.name AS stand_name
    FROM trips t
    JOIN users pu ON pu.id = t.passenger_id
    LEFT JOIN drivers d ON d.id = t.driver_id
    LEFT JOIN users du ON du.id = d.user_id
    LEFT JOIN vehicles v ON v.id = t.vehicle_id
    LEFT JOIN auto_stands s ON s.id = t.stand_id
"""


def _build_receipt_dict(trip: dict[str, Any]) -> dict[str, Any]:
    return {
        "trip_id": trip["id"],
        "trip_ref": trip["trip_ref"],
        "status": trip["status"],
        "passenger_name": trip.get("passenger_name"),
        "driver_name": trip.get("driver_name"),
        "driver_code": trip.get("driver_code"),
        "vehicle_reg_number": trip.get("vehicle_reg_number"),
        "vehicle_type": trip.get("vehicle_type"),
        "stand_name": trip.get("stand_name"),
        "pickup_name": trip["pickup_name"],
        "drop_name": trip["drop_name"],
        "straight_line_km": trip["straight_line_km"],
        "road_factor": trip["road_factor"],
        "distance_km": trip["distance_km"],
        "est_duration_min": trip["est_duration_min"],
        "fare_rule_version": trip["fare_rule_version"],
        "base_fare": trip["base_fare"],
        "extra_distance_km": trip["extra_distance_km"],
        "distance_charge": trip["distance_charge"],
        "wait_minutes": trip["wait_minutes"],
        "waiting_charge": trip["waiting_charge"],
        "luggage_count": trip["luggage_count"],
        "luggage_charge": trip["luggage_charge"],
        "prepaid_fee": trip["prepaid_fee"],
        "pickup_approach_m": round(float(trip.get("pickup_approach_m") or 0.0), 0),
        "pickup_convenience_fee": round(float(trip.get("pickup_convenience_fee") or 0.0), 2),
        "night_surcharge": trip["night_surcharge"],
        "is_night": trip["is_night"],
        "estimated_fare": trip["estimated_fare"],
        "final_fare": trip["final_fare"],
        "over_limit_flag": bool(trip.get("over_limit_flag")),
        "excess_distance_km": round(float(trip.get("excess_distance_km") or 0.0), 2),
        "over_distance_fine": round(float(trip.get("over_distance_fine") or 0.0), 2),
        "max_distance_km": trip.get("max_distance_km") or config.DEFAULT_MAX_AUTO_DISTANCE_KM,
        "payment_status": trip.get("payment_status") or ("paid" if trip["status"] != "cancelled" else "voided"),
        "payment_method": trip.get("payment_method"),
        "payment_ref": trip.get("payment_ref"),
        "paid_at": trip.get("paid_at"),
        "ticket_code": trip.get("ticket_code") or f"TKT-{trip['trip_ref']}",
        "driver_qr_token": trip.get("driver_qr_token"),
        "requested_at": trip.get("requested_at"),
        "completed_at": trip.get("completed_at"),
    }


def _enrich_grievance(conn: sqlite3.Connection, row: sqlite3.Row, include_private: bool = True) -> dict[str, Any]:
    g = dict(row)
    try:
        g["ai_keywords"] = json.loads(g.get("ai_keywords_json") or "[]")
    except Exception:
        g["ai_keywords"] = []
    g["repeat_alert_flag"] = bool(g.get("repeat_alert_flag"))
    g["ai_note"] = "AI-assisted suggestion — officer reviews before enforcement"
    if not include_private:
        g["reporter_phone"] = mask_phone(g.get("reporter_phone"))
    else:
        events = conn.execute(
            "SELECT * FROM grievance_events WHERE grievance_id = ? ORDER BY id ASC",
            (g["id"],),
        ).fetchall()
        g["events"] = [dict(e) for e in events]
        docs = conn.execute(
            "SELECT id, owner_type, owner_id, doc_type, original_filename, mime_type, size_bytes, verified_status, created_at FROM documents WHERE owner_type = 'grievance' AND owner_id = ?",
            (g["id"],),
        ).fetchall()
        g["documents"] = [{**dict(dc), "url": f"/api/documents/{dc['id']}/file"} for dc in docs]
    return g


def _lookup_verify_record(conn: sqlite3.Connection, token: str) -> Optional[dict[str, Any]]:
    row = conn.execute(
        """
        SELECT
            d.*,
            u.full_name, u.phone, u.email,
            v.id AS vehicle_id, v.vehicle_reg_number, v.vehicle_type, v.chassis_no,
            v.fuel_type, v.seating_capacity, v.qr_token AS vehicle_qr_token,
            v.permit_number, v.permit_expiry, v.insurance_expiry, v.fc_expiry,
            v.status AS vehicle_status,
            hs.name AS home_stand_name, hs.area AS home_stand_area
        FROM drivers d
        JOIN users u ON u.id = d.user_id
        LEFT JOIN vehicles v ON v.driver_id = d.id
        LEFT JOIN auto_stands hs ON hs.id = d.home_stand_id
        WHERE d.qr_token = ? OR v.qr_token = ?
        LIMIT 1
        """,
        (token, token),
    ).fetchone()
    return dict(row) if row else None


def _compute_analytics_summary(conn: sqlite3.Connection) -> dict[str, Any]:
    total_drivers = conn.execute("SELECT COUNT(*) FROM drivers").fetchone()[0]
    active_drivers = conn.execute("SELECT COUNT(*) FROM drivers WHERE registration_status = 'active'").fetchone()[0]
    pending_drivers = conn.execute("SELECT COUNT(*) FROM drivers WHERE registration_status = 'pending'").fetchone()[0]
    suspended_drivers = conn.execute("SELECT COUNT(*) FROM drivers WHERE registration_status = 'suspended'").fetchone()[0]
    online_drivers = conn.execute("SELECT COUNT(*) FROM drivers WHERE registration_status = 'active' AND is_online = 1").fetchone()[0]
    total_vehicles = conn.execute("SELECT COUNT(*) FROM vehicles").fetchone()[0]

    total_trips = conn.execute("SELECT COUNT(*) FROM trips").fetchone()[0]
    completed_trips = conn.execute("SELECT COUNT(*) FROM trips WHERE status = 'completed'").fetchone()[0]
    active_trips = conn.execute("SELECT COUNT(*) FROM trips WHERE status IN ('requested','accepted','arrived','in_progress')").fetchone()[0]
    cancelled_trips = conn.execute("SELECT COUNT(*) FROM trips WHERE status = 'cancelled'").fetchone()[0]

    rev_row = conn.execute(
        "SELECT COALESCE(SUM(final_fare), 0) AS total_rev, COALESCE(AVG(final_fare), 0) AS avg_fare FROM trips WHERE status = 'completed'"
    ).fetchone()
    total_revenue = round(float(rev_row["total_rev"] or 0), 2)
    avg_fare = round(float(rev_row["avg_fare"] or 0), 2)

    pending_complaints = conn.execute(
        "SELECT COUNT(*) FROM grievances WHERE status IN ('submitted','acknowledged','under_investigation')"
    ).fetchone()[0]
    resolved_complaints = conn.execute(
        "SELECT COUNT(*) FROM grievances WHERE status = 'resolved'"
    ).fetchone()[0]
    total_complaints = conn.execute("SELECT COUNT(*) FROM grievances").fetchone()[0]

    total_inspections = conn.execute("SELECT COUNT(*) FROM inspections").fetchone()[0]
    passed_inspections = conn.execute("SELECT COUNT(*) FROM inspections WHERE result = 'pass'").fetchone()[0]
    total_violations = conn.execute("SELECT COUNT(*) FROM violations").fetchone()[0]
    open_violations = conn.execute("SELECT COUNT(*) FROM violations WHERE status = 'open'").fetchone()[0]

    alerts = get_system_alerts(conn)

    # Stand-wise stats
    stand_rows = conn.execute(
        """
        SELECT s.id AS stand_id, s.code, s.name AS stand_name, s.area, s.is_prepaid,
               COUNT(t.id) AS trip_count,
               SUM(CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
               COALESCE(SUM(CASE WHEN t.status = 'completed' THEN t.final_fare ELSE 0 END), 0) AS revenue,
               (SELECT COUNT(*) FROM drivers d WHERE d.current_stand_id = s.id AND d.registration_status = 'active' AND d.is_online = 1) AS online_autos
        FROM auto_stands s
        LEFT JOIN trips t ON t.stand_id = s.id
        GROUP BY s.id
        ORDER BY trip_count DESC, s.id ASC
        """
    ).fetchall()
    stand_stats = [
        {
            **dict(r),
            "is_prepaid": bool(r["is_prepaid"]),
            "completed_count": int(r["completed_count"] or 0),
            "revenue": round(float(r["revenue"] or 0), 2),
        }
        for r in stand_rows
    ]

    # Complaints by category
    cat_rows = conn.execute(
        """
        SELECT category, COUNT(*) AS count,
               SUM(CASE WHEN status IN ('submitted','acknowledged','under_investigation') THEN 1 ELSE 0 END) AS open_count
        FROM grievances
        GROUP BY category
        ORDER BY count DESC
        """
    ).fetchall()
    complaints_by_category = [
        {"category": r["category"], "count": int(r["count"]), "open_count": int(r["open_count"] or 0)}
        for r in cat_rows
    ]

    # Daily trips & revenue trend (last 10 days from DB)
    daily_rows = conn.execute(
        """
        SELECT substr(requested_at, 1, 10) AS day,
               COUNT(*) AS trips,
               SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
               COALESCE(SUM(CASE WHEN status = 'completed' THEN final_fare ELSE 0 END), 0) AS revenue
        FROM trips
        GROUP BY substr(requested_at, 1, 10)
        ORDER BY day ASC
        LIMIT 30
        """
    ).fetchall()
    daily_trends = [
        {
            "date": r["day"],
            "trips": int(r["trips"]),
            "completed": int(r["completed"] or 0),
            "revenue": round(float(r["revenue"] or 0), 2),
        }
        for r in daily_rows
    ]

    # Driver ratings & complaints overview
    drv_perf_rows = conn.execute(
        """
        SELECT d.id AS driver_id, d.driver_code, u.full_name AS driver_name,
               d.registration_status, d.rating_avg, v.vehicle_reg_number,
               (SELECT COUNT(*) FROM trips t WHERE t.driver_id = d.id AND t.status = 'completed') AS completed_trips,
               (SELECT COUNT(*) FROM grievances g WHERE g.driver_id = d.id AND g.status != 'dismissed') AS complaint_count,
               (SELECT COUNT(*) FROM violations vl WHERE vl.driver_id = d.id) AS violation_count
        FROM drivers d
        JOIN users u ON u.id = d.user_id
        LEFT JOIN vehicles v ON v.driver_id = d.id
        ORDER BY d.rating_avg DESC
        """
    ).fetchall()
    driver_performance = [dict(r) for r in drv_perf_rows]

    compliance_rate = round((passed_inspections / total_inspections) * 100.0, 1) if total_inspections else 100.0
    resolution_rate = round((resolved_complaints / total_complaints) * 100.0, 1) if total_complaints else 100.0

    # Demand hotspots (top drop/pickup pairs)
    hotspot_rows = conn.execute(
        """
        SELECT pickup_name || ' → ' || drop_name AS route, COUNT(*) AS trips,
               ROUND(AVG(final_fare), 2) AS avg_fare
        FROM trips
        GROUP BY pickup_name, drop_name
        ORDER BY trips DESC
        LIMIT 8
        """
    ).fetchall()
    demand_hotspots = [dict(r) for r in hotspot_rows]

    max_distance_km = get_setting_float(conn, "max_auto_distance_km", config.DEFAULT_MAX_AUTO_DISTANCE_KM)
    over_distance_fine_amount = get_setting_float(conn, "over_distance_fine_amount", config.DEFAULT_OVER_DISTANCE_FINE_AMOUNT)
    od_row = conn.execute(
        """
        SELECT COUNT(*) AS cnt, COALESCE(SUM(fine_amount), 0) AS total_fine
        FROM violations
        WHERE violation_type LIKE '%Over-Distance%' OR violation_type LIKE '%over-distance%' OR enforcement_action LIKE '%>10 km%'
        """
    ).fetchone()
    over_distance_violations_count = int(od_row["cnt"] or 0)
    over_distance_fines_total = round(float(od_row["total_fine"] or 0.0), 2)
    over_limit_trips_count = int(
        conn.execute(
            "SELECT COUNT(*) FROM trips WHERE over_limit_flag = 1 OR distance_km > ?",
            (max_distance_km,),
        ).fetchone()[0]
    )

    return {
        "kpis": {
            "total_drivers": total_drivers,
            "active_drivers": active_drivers,
            "pending_drivers": pending_drivers,
            "suspended_drivers": suspended_drivers,
            "online_drivers": online_drivers,
            "total_vehicles": total_vehicles,
            "total_trips": total_trips,
            "completed_trips": completed_trips,
            "active_trips": active_trips,
            "cancelled_trips": cancelled_trips,
            "total_revenue": total_revenue,
            "avg_fare": avg_fare,
            "pending_complaints": pending_complaints,
            "resolved_complaints": resolved_complaints,
            "total_complaints": total_complaints,
            "total_inspections": total_inspections,
            "total_violations": total_violations,
            "open_violations": open_violations,
            "compliance_rate_pct": compliance_rate,
            "resolution_rate_pct": resolution_rate,
            "expiring_alerts_count": len(alerts["expiring_permits"]),
            "repeat_offenders_count": len(alerts["repeat_offenders"]),
            "over_distance_violations_count": over_distance_violations_count,
            "over_distance_fines_total": over_distance_fines_total,
            "over_limit_trips_count": over_limit_trips_count,
            "max_distance_km": max_distance_km,
            "over_distance_fine_amount": over_distance_fine_amount,
        },
        "stand_stats": stand_stats,
        "complaints_by_category": complaints_by_category,
        "daily_trends": daily_trends,
        "driver_performance": driver_performance,
        "demand_hotspots": demand_hotspots,
        "expiring_permits": alerts["expiring_permits"],
        "repeat_offenders": alerts["repeat_offenders"],
    }


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------

class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=160)
    phone: str = Field(..., min_length=6, max_length=20)
    password: str = Field(..., min_length=6, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)
    password: str


class FareCalculateRequest(BaseModel):
    pickup_lat: float
    pickup_lng: float
    drop_lat: float
    drop_lng: float
    pickup_name: Optional[str] = None
    drop_name: Optional[str] = None
    wait_minutes: float = 0.0
    luggage_count: int = 0
    is_night: Optional[bool] = None
    pickup_approach_m: Optional[float] = None
    passenger_lat: Optional[float] = None
    passenger_lng: Optional[float] = None


class BookingRequest(BaseModel):
    pickup_name: str
    pickup_lat: float
    pickup_lng: float
    drop_name: str
    drop_lat: float
    drop_lng: float
    stand_id: Optional[int] = None
    wait_minutes: float = 0.0
    luggage_count: int = 0
    is_night: Optional[bool] = None
    preferred_driver_id: Optional[int] = None
    notes: Optional[str] = ""
    pickup_approach_m: Optional[float] = None
    passenger_lat: Optional[float] = None
    passenger_lng: Optional[float] = None


class TripRejectRequest(BaseModel):
    reason: Optional[str] = ""


class TripCompleteRequest(BaseModel):
    actual_wait_minutes: Optional[float] = None
    notes: Optional[str] = ""


class TripCancelRequest(BaseModel):
    reason: Optional[str] = ""


class FeedbackRequest(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    comment: Optional[str] = ""
    fare_paid: Optional[float] = None
    overcharged_flag: bool = False


class MismatchReportRequest(BaseModel):
    reporter_name: Optional[str] = "Anonymous Citizen"
    reporter_phone: Optional[str] = ""
    description: str = Field(..., min_length=5)
    evidence_type: Optional[str] = "qr_mismatch"


class AvailabilityRequest(BaseModel):
    is_online: bool
    current_stand_id: Optional[int] = None
    lat: Optional[float] = None
    lng: Optional[float] = None


class DriverIssueRequest(BaseModel):
    issue_type: str
    description: str
    stand_id: Optional[int] = None


class RenewRequestPayload(BaseModel):
    notes: Optional[str] = ""


class ClassifyRequest(BaseModel):
    description: str


class GrievanceUpdateRequest(BaseModel):
    status: Optional[str] = None
    assigned_officer_id: Optional[int] = None
    officer_notes: Optional[str] = None
    resolution_summary: Optional[str] = None
    category: Optional[str] = None


class DriverStatusRequest(BaseModel):
    status: str
    notes: Optional[str] = ""


class DriverRenewRequest(BaseModel):
    license_expiry: Optional[str] = None
    permit_expiry: Optional[str] = None
    insurance_expiry: Optional[str] = None
    fc_expiry: Optional[str] = None
    notes: Optional[str] = ""


class VehicleCreateRequest(BaseModel):
    driver_id: Optional[int] = None
    vehicle_reg_number: str
    vehicle_type: str = "Auto Rickshaw"
    chassis_no: str = ""
    fuel_type: str = "LPG"
    seating_capacity: int = 3
    permit_number: str = ""
    permit_expiry: str
    insurance_expiry: str
    fc_expiry: str
    status: str = "active"


class VehicleUpdateRequest(BaseModel):
    driver_id: Optional[int] = None
    vehicle_type: Optional[str] = None
    fuel_type: Optional[str] = None
    permit_number: Optional[str] = None
    permit_expiry: Optional[str] = None
    insurance_expiry: Optional[str] = None
    fc_expiry: Optional[str] = None
    status: Optional[str] = None


class PermitCreateRequest(BaseModel):
    vehicle_id: int
    permit_number: str
    permit_type: str = "Contract Carriage - Auto"
    valid_from: str
    valid_until: str
    status: str = "active"
    remarks: Optional[str] = ""


class PermitUpdateRequest(BaseModel):
    valid_from: Optional[str] = None
    valid_until: Optional[str] = None
    status: Optional[str] = None
    remarks: Optional[str] = None


class FareRuleCreateRequest(BaseModel):
    label: str
    minimum_fare: float = Field(..., ge=0)
    base_distance_km: float = Field(..., gt=0)
    per_km_rate: float = Field(..., ge=0)
    night_surcharge_pct: float = Field(50.0, ge=0, le=200)
    night_start_hour: int = Field(22, ge=0, le=23)
    night_end_hour: int = Field(5, ge=0, le=23)
    waiting_per_min: float = Field(1.5, ge=0)
    luggage_fee: float = Field(10.0, ge=0)
    prepaid_fee: float = Field(5.0, ge=0)
    notes: Optional[str] = ""


class InspectionCreateRequest(BaseModel):
    driver_id: int
    vehicle_id: int
    checklist: dict[str, bool]
    result: str
    remarks: Optional[str] = ""


class ViolationCreateRequest(BaseModel):
    driver_id: int
    vehicle_id: Optional[int] = None
    violation_type: str
    fine_amount: float = Field(0.0, ge=0)
    location: str = ""
    description: str = ""
    enforcement_action: str = "Challan Issued"
    officer_remarks: Optional[str] = ""
    status: str = "open"


class ViolationUpdateRequest(BaseModel):
    status: Optional[str] = None
    enforcement_action: Optional[str] = None
    officer_remarks: Optional[str] = None
    fine_amount: Optional[float] = None


class AdminUserUpdateRequest(BaseModel):
    role: Optional[str] = None
    is_active: Optional[bool] = None
    badge_number: Optional[str] = None


class SettingsUpdateRequest(BaseModel):
    settings: dict[str, Any]


# ---------------------------------------------------------------------------
# Health & Reference Routes
# ---------------------------------------------------------------------------

@app.get("/api/health")
def health_check():
    with db_session() as conn:
        rule = get_active_fare_rule(conn)
        stands = conn.execute("SELECT COUNT(*) FROM auto_stands").fetchone()[0]
    return {
        "status": "ok",
        "db": "sqlite",
        "version": config.APP_VERSION,
        "active_fare_version": rule["version"],
        "stands_count": stands,
    }


@app.get("/api/stands")
def list_stands():
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT s.*,
                   (SELECT COUNT(*) FROM drivers d
                    WHERE d.current_stand_id = s.id AND d.registration_status = 'active' AND d.is_online = 1) AS available_autos
            FROM auto_stands s
            WHERE s.is_active = 1
            ORDER BY s.id ASC
            """
        ).fetchall()
    return [
        {
            "id": r["id"],
            "code": r["code"],
            "name": r["name"],
            "area": r["area"],
            "address": r["address"],
            "lat": r["lat"],
            "lng": r["lng"],
            "capacity": r["capacity"],
            "is_prepaid": bool(r["is_prepaid"]),
            "operating_hours": r["operating_hours"],
            "available_autos": int(r["available_autos"] or 0),
        }
        for r in rows
    ]


@app.get("/api/stands/landmarks")
def list_stands_and_landmarks():
    with db_session() as conn:
        stands = conn.execute(
            "SELECT id, name, area, lat, lng FROM auto_stands WHERE is_active = 1 ORDER BY id ASC"
        ).fetchall()
        landmarks = conn.execute(
            "SELECT id, name, area, lat, lng FROM landmarks WHERE is_active = 1 ORDER BY id ASC"
        ).fetchall()
    out: list[dict[str, Any]] = []
    for s in stands:
        out.append({"id": f"stand-{s['id']}", "stand_id": s["id"], "name": s["name"], "area": s["area"], "lat": s["lat"], "lng": s["lng"], "type": "stand"})
    for l in landmarks:
        out.append({"id": f"landmark-{l['id']}", "landmark_id": l["id"], "name": l["name"], "area": l["area"], "lat": l["lat"], "lng": l["lng"], "type": "landmark"})
    return out


@app.get("/api/fares/current")
def get_current_fare():
    with db_session() as conn:
        rule = get_active_fare_rule(conn)
        rule["is_active"] = bool(rule["is_active"])
        return rule


@app.get("/api/fares/history")
def get_fare_history():
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM fare_rules ORDER BY version DESC").fetchall()
    return [{**dict(r), "is_active": bool(r["is_active"])} for r in rows]


@app.post("/api/fares/calculate")
def api_calculate_fare(payload: FareCalculateRequest):
    with db_session() as conn:
        result = calculate_fare(
            conn,
            pickup_lat=payload.pickup_lat,
            pickup_lng=payload.pickup_lng,
            drop_lat=payload.drop_lat,
            drop_lng=payload.drop_lng,
            wait_minutes=payload.wait_minutes,
            luggage_count=payload.luggage_count,
            is_night=payload.is_night,
            pickup_approach_m=payload.pickup_approach_m,
            passenger_lat=payload.passenger_lat,
            passenger_lng=payload.passenger_lng,
        )
    if payload.pickup_name:
        result["pickup_name"] = payload.pickup_name
    if payload.drop_name:
        result["drop_name"] = payload.drop_name
    return result


# ---------------------------------------------------------------------------
# Authentication & Session Routes
# ---------------------------------------------------------------------------

@app.get("/api/auth/demo-accounts")
def get_demo_accounts():
    return {
        "note": "Sample demonstration accounts only (no real citizen PII). Password for all demo accounts: Demo@1234",
        "password_hint": "Demo@1234",
        "accounts": [
            {"email": "passenger@shivamogga.demo", "role": "passenger", "name": "Ananya Rao", "badge": "Passenger", "description": "Book prepaid autos, view receipts & file grievances"},
            {"email": "driver1@shivamogga.demo", "role": "driver", "name": "Ramesh Gowda", "badge": "KA-14-A-4821 • Active", "description": "Online verified driver at City Bus Stand"},
            {"email": "driver2@shivamogga.demo", "role": "driver", "name": "Suresh Naik", "badge": "KA-14-B-2190 • Active", "description": "Online verified driver at Railway Station"},
            {"email": "driver3@shivamogga.demo", "role": "driver", "name": "Mahesh Shetty", "badge": "KA-14-C-7732 • Expiring", "description": "Demo expiring permit/licence alerts"},
            {"email": "driver4@shivamogga.demo", "role": "driver", "name": "Kiran Kumar", "badge": "KA-14-D-9045 • Suspended", "description": "Demo suspended driver with repeat complaints"},
            {"email": "driver5@shivamogga.demo", "role": "driver", "name": "Prakash Hegde", "badge": "KA-14-E-3318 • Pending", "description": "Pending Traffic Police registration approval"},
            {"email": "police@shivamogga.demo", "role": "police", "name": "PSI Raghavendra M", "badge": "SMG-TP-104 • Police", "description": "Approvals, permits, fares, inspections, violations"},
            {"email": "admin@shivamogga.demo", "role": "admin", "name": "ACP Kavitha Bhat", "badge": "SMG-ADM-01 • Admin", "description": "Full police + system administration & audit trail"},
        ],
    }


@app.post("/api/auth/register")
def register_passenger(payload: RegisterRequest, response: Response, request: Request):
    now = utc_now_iso()
    email = payload.email.strip().lower()
    with db_session() as conn:
        exists = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")
        cur = conn.execute(
            """
            INSERT INTO users (full_name, email, phone, password_hash, role, is_active, is_demo, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'passenger', 1, 0, ?, ?)
            """,
            (payload.full_name.strip(), email, payload.phone.strip(), hash_password(payload.password), now, now),
        )
        uid = int(cur.lastrowid)
        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        user_dict = sanitize_user(dict(user_row))
        log_audit(conn, actor=user_dict, action="passenger_registered", entity_type="user", entity_id=uid, ip_address=request.client.host if request.client else None)

    token = create_access_token(user_id=user_dict["id"], email=user_dict["email"], role=user_dict["role"])
    _set_auth_cookie(response, token)
    return {"access_token": token, "token_type": "bearer", "user": user_dict}


@app.post("/api/auth/register-driver")
async def register_driver(request: Request, response: Response):
    content_type = request.headers.get("content-type", "")
    uploads: list[tuple[str, UploadFile, bytes]] = []
    if "multipart/form-data" in content_type:
        form = await request.form()
        data: dict[str, Any] = {}
        for k, v in form.multi_items():
            if hasattr(v, "filename") and getattr(v, "filename", None):
                raw = await v.read()
                uploads.append((k, v, raw))
            else:
                data[k] = v
    else:
        data = await request.json()

    required = ["full_name", "email", "phone", "password", "license_number", "license_expiry", "vehicle_reg_number", "permit_expiry"]
    missing = [f for f in required if not str(data.get(f, "")).strip()]
    if missing:
        raise HTTPException(status_code=400, detail=f"Missing required field(s): {', '.join(missing)}")

    email = str(data["email"]).strip().lower()
    license_no = str(data["license_number"]).strip().upper()
    veh_reg = str(data["vehicle_reg_number"]).strip().upper()
    now = utc_now_iso()
    home_stand_id = int(data["home_stand_id"]) if str(data.get("home_stand_id") or "").strip().isdigit() else None

    with db_session() as conn:
        if conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone():
            raise HTTPException(status_code=409, detail="Email is already registered.")
        if conn.execute("SELECT id FROM drivers WHERE license_number = ?", (license_no,)).fetchone():
            raise HTTPException(status_code=409, detail="Driving licence number is already registered.")
        if conn.execute("SELECT id FROM vehicles WHERE vehicle_reg_number = ?", (veh_reg,)).fetchone():
            raise HTTPException(status_code=409, detail="Vehicle registration number is already registered.")

        u_cur = conn.execute(
            """
            INSERT INTO users (full_name, email, phone, password_hash, role, is_active, is_demo, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'driver', 1, 0, ?, ?)
            """,
            (str(data["full_name"]).strip(), email, str(data["phone"]).strip(), hash_password(str(data["password"])), now, now),
        )
        uid = int(u_cur.lastrowid)

        suffix = secrets.token_hex(2).upper()
        driver_code = f"SMG-DR-{uid:03d}"
        if conn.execute("SELECT id FROM drivers WHERE driver_code = ?", (driver_code,)).fetchone():
            driver_code = f"SMG-DR-{uid}{suffix}"
        drv_qr = f"NMA-DRV-{suffix}-{secrets.token_hex(3).upper()}"
        veh_qr = f"NMA-VEH-{suffix}-{secrets.token_hex(3).upper()}"

        stand_lat, stand_lng = 13.9299, 75.5681
        if home_stand_id:
            sr = conn.execute("SELECT lat, lng FROM auto_stands WHERE id = ?", (home_stand_id,)).fetchone()
            if sr:
                stand_lat, stand_lng = sr["lat"], sr["lng"]

        d_cur = conn.execute(
            """
            INSERT INTO drivers (
                user_id, driver_code, qr_token, address, license_number, license_expiry,
                emergency_contact, home_stand_id, current_stand_id, current_lat, current_lng,
                registration_status, is_online, rating_avg, rating_count, approval_notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 4.5, 0, 'Submitted online — awaiting Traffic Police verification.', ?, ?)
            """,
            (
                uid,
                driver_code,
                drv_qr,
                str(data.get("address", "")).strip(),
                license_no,
                str(data["license_expiry"]).strip(),
                str(data.get("emergency_contact", "")).strip(),
                home_stand_id,
                home_stand_id,
                stand_lat,
                stand_lng,
                now,
                now,
            ),
        )
        drv_id = int(d_cur.lastrowid)

        permit_no = str(data.get("permit_number") or f"SMG-PRM-{secrets.token_hex(3).upper()}").strip().upper()
        if conn.execute("SELECT id FROM permits WHERE permit_number = ?", (permit_no,)).fetchone():
            permit_no = f"{permit_no}-{suffix}"

        ins_exp = str(data.get("insurance_expiry") or (date.today() + timedelta(days=365)).isoformat()).strip()
        fc_exp = str(data.get("fc_expiry") or (date.today() + timedelta(days=365)).isoformat()).strip()

        v_cur = conn.execute(
            """
            INSERT INTO vehicles (
                driver_id, vehicle_reg_number, vehicle_type, chassis_no, fuel_type,
                seating_capacity, qr_token, permit_number, permit_expiry,
                insurance_expiry, fc_expiry, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
            """,
            (
                drv_id,
                veh_reg,
                str(data.get("vehicle_type") or "Auto Rickshaw").strip(),
                str(data.get("chassis_no") or "").strip(),
                str(data.get("fuel_type") or "LPG").strip(),
                int(data.get("seating_capacity") or 3),
                veh_qr,
                permit_no,
                str(data["permit_expiry"]).strip(),
                ins_exp,
                fc_exp,
                now,
                now,
            ),
        )
        veh_id = int(v_cur.lastrowid)

        conn.execute(
            """
            INSERT INTO permits (vehicle_id, permit_number, permit_type, valid_from, valid_until, status, remarks, created_at, updated_at)
            VALUES (?, ?, 'Contract Carriage - Auto', ?, ?, 'active', 'Pending Traffic Police approval', ?, ?)
            """,
            (veh_id, permit_no, date.today().isoformat(), str(data["permit_expiry"]).strip(), now, now),
        )

        # Save any optional uploaded documents
        for field_name, up_file, raw_bytes in uploads:
            if not raw_bytes:
                continue
            doc_type = field_name if field_name in ("photo", "license", "permit", "insurance", "rc", "fc") else "document"
            _save_upload_file(
                conn,
                upload=up_file,
                owner_type="driver",
                owner_id=drv_id,
                doc_type=doc_type,
                uploaded_by=uid,
                raw_bytes=raw_bytes,
            )

        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        user_dict = sanitize_user(dict(user_row))
        driver, vehicle = _fetch_driver_bundle(conn, uid)
        notif = create_notification(
            conn,
            target_role="police",
            title=f"New Driver Registration: {veh_reg}",
            message=f"{user_dict['full_name']} ({driver_code}) submitted registration for review.",
            category="registration",
            severity="medium",
            link="/police/registrations",
        )
        log_audit(conn, actor=user_dict, action="driver_registered", entity_type="driver", entity_id=drv_id, details={"vehicle_reg_number": veh_reg, "driver_code": driver_code})

    await ws_manager.broadcast("notification", notif)
    token = create_access_token(user_id=user_dict["id"], email=user_dict["email"], role=user_dict["role"])
    _set_auth_cookie(response, token)
    return {"access_token": token, "token_type": "bearer", "user": user_dict, "driver": driver, "vehicle": vehicle}


@app.post("/api/auth/login")
def login(payload: LoginRequest, response: Response):
    email = payload.email.strip().lower()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        if not row or not verify_password(payload.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        if not row["is_active"]:
            raise HTTPException(status_code=403, detail="This account has been deactivated by an administrator.")
        user_dict = sanitize_user(dict(row))
        driver, vehicle = _fetch_driver_bundle(conn, user_dict["id"]) if user_dict["role"] == "driver" else (None, None)

    token = create_access_token(user_id=user_dict["id"], email=user_dict["email"], role=user_dict["role"])
    _set_auth_cookie(response, token)
    res: dict[str, Any] = {"access_token": token, "token_type": "bearer", "user": user_dict}
    if driver is not None:
        res["driver"] = driver
    if vehicle is not None:
        res["vehicle"] = vehicle
    return res


@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie(key=config.TOKEN_COOKIE_NAME, path="/")
    return {"status": "logged_out"}


@app.get("/api/auth/me")
def get_me(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        driver, vehicle = _fetch_driver_bundle(conn, user["id"]) if user["role"] == "driver" else (None, None)
    out: dict[str, Any] = {"user": sanitize_user(user)}
    if driver is not None:
        out["driver"] = driver
    if vehicle is not None:
        out["vehicle"] = vehicle
    return out


# ---------------------------------------------------------------------------
# Public QR Verification & QR Image Generation
# ---------------------------------------------------------------------------

@app.get("/api/public/driver-photo/{driver_code}")
def get_driver_photo(driver_code: str):
    with db_session() as conn:
        row = conn.execute("SELECT photo_filename FROM drivers WHERE driver_code = ?", (driver_code,)).fetchone()
    if not row or not row["photo_filename"]:
        raise HTTPException(status_code=404, detail="Driver photo not found.")
    fname = Path(row["photo_filename"]).name
    for base in (config.DOCS_UPLOAD_DIR, config.AVATARS_DIR):
        p = base / fname
        if p.exists() and p.is_file():
            media_type = mimetypes.guess_type(str(p))[0] or "image/png"
            return FileResponse(str(p), media_type=media_type)
    raise HTTPException(status_code=404, detail="Driver photo file missing.")


@app.get("/api/qr/{token}.png")
def get_qr_png(token: str, request: Request):
    clean = token.strip()
    if not clean or len(clean) > 80:
        raise HTTPException(status_code=400, detail="Invalid QR token.")
    base_url = config.PUBLIC_BASE_URL
    png_bytes = generate_qr_png_bytes(clean, base_url=base_url)
    return RawResponse(
        content=png_bytes,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=300"},
    )


@app.get("/api/verify/{token}")
def verify_qr_public(token: str):
    clean = token.strip()
    with db_session() as conn:
        rec = _lookup_verify_record(conn, clean)
        if not rec:
            return JSONResponse(
                status_code=404,
                content={
                    "verified": False,
                    "qr_token": clean,
                    "verification_badge": "UNAUTHORISED",
                    "message": "No authorised NammaAuto Shivamogga record matches this QR code. Do NOT board blindly — report mismatch below.",
                    "detail": "Unauthorised or unknown QR code.",
                },
            )
        warning_days = get_setting_int(conn, "permit_warning_days", config.DEFAULT_PERMIT_WARNING_DAYS)
        p_status, p_days = compute_permit_status(
            rec.get("permit_expiry"),
            "suspended" if rec.get("registration_status") == "suspended" else "active",
            warning_days,
        )
        total_trips = conn.execute(
            "SELECT COUNT(*) FROM trips WHERE driver_id = ? AND status = 'completed'",
            (rec["id"],),
        ).fetchone()[0]

    reg_status = rec["registration_status"]
    if reg_status == "suspended":
        badge = "SUSPENDED"
        message = "WARNING: This driver/auto is SUSPENDED by Shivamogga Traffic Police. Avoid boarding and report if operating."
    elif reg_status == "pending":
        badge = "PENDING"
        message = "Registration submitted and awaiting final Traffic Police inspection & approval."
    elif reg_status == "rejected":
        badge = "UNAUTHORISED"
        message = "Registration was rejected by Traffic Police. Not authorised for prepaid operation."
    elif p_status == "expired" or reg_status == "expired":
        badge = "EXPIRED"
        message = "Permit has expired. Vehicle must renew permit before operating."
    elif p_status == "expiring_soon":
        badge = "ACTIVE"
        message = f"Authorised & active. Note: permit expires in {p_days} day(s)."
    else:
        badge = "ACTIVE"
        message = "Verified & Authorised by Shivamogga Traffic Police."

    # STRICT PRIVACY: No unmasked phone, licence, email, or home address in public QR response
    return {
        "verified": badge == "ACTIVE",
        "qr_token": clean,
        "driver_code": rec["driver_code"],
        "full_name": rec["full_name"],
        "photo_url": f"/api/public/driver-photo/{rec['driver_code']}",
        "masked_phone": mask_phone(rec.get("phone")),
        "masked_license": mask_license(rec.get("license_number")),
        "vehicle_reg_number": rec.get("vehicle_reg_number"),
        "vehicle_type": rec.get("vehicle_type"),
        "fuel_type": rec.get("fuel_type"),
        "home_stand_name": rec.get("home_stand_name"),
        "registration_status": reg_status,
        "permit_status": p_status,
        "permit_expiry": rec.get("permit_expiry"),
        "permit_days_left": p_days,
        "verification_badge": badge,
        "message": message,
        "rating_avg": round(float(rec.get("rating_avg") or 0), 2),
        "total_trips": int(total_trips),
        "active_since": rec.get("active_since"),
        "demo_notice": "Sample demonstration record — zero real citizen PII.",
    }


@app.get("/api/verify/{token}/details")
def verify_qr_police_details(
    token: str,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    with db_session() as conn:
        rec = _lookup_verify_record(conn, token.strip())
        if not rec:
            raise HTTPException(status_code=404, detail="QR token not found.")
        docs = conn.execute(
            "SELECT id, owner_type, owner_id, doc_type, original_filename, mime_type, size_bytes, verified_status, created_at FROM documents WHERE (owner_type='driver' AND owner_id=?) OR (owner_type='vehicle' AND owner_id=?)",
            (rec["id"], rec.get("vehicle_id") or -1),
        ).fetchall()
        inspections = conn.execute(
            "SELECT * FROM inspections WHERE driver_id = ? ORDER BY inspected_at DESC LIMIT 10",
            (rec["id"],),
        ).fetchall()
        violations = conn.execute(
            "SELECT * FROM violations WHERE driver_id = ? ORDER BY occurred_at DESC LIMIT 10",
            (rec["id"],),
        ).fetchall()
        complaints = conn.execute(
            "SELECT id, complaint_ref, category, severity, status, description, charged_amount, expected_amount, created_at FROM grievances WHERE driver_id = ? ORDER BY created_at DESC LIMIT 10",
            (rec["id"],),
        ).fetchall()
        permits = conn.execute(
            "SELECT * FROM permits WHERE vehicle_id = ? ORDER BY valid_until DESC",
            (rec.get("vehicle_id") or -1,),
        ).fetchall()
    return {
        "driver": {
            "id": rec["id"],
            "driver_code": rec["driver_code"],
            "full_name": rec["full_name"],
            "phone": rec["phone"],
            "email": rec["email"],
            "address": rec["address"],
            "license_number": rec["license_number"],
            "license_expiry": rec["license_expiry"],
            "emergency_contact": rec["emergency_contact"],
            "registration_status": rec["registration_status"],
            "is_online": bool(rec["is_online"]),
            "photo_url": f"/api/public/driver-photo/{rec['driver_code']}",
            "approval_notes": rec.get("approval_notes"),
        },
        "vehicle": {
            "id": rec.get("vehicle_id"),
            "vehicle_reg_number": rec.get("vehicle_reg_number"),
            "vehicle_type": rec.get("vehicle_type"),
            "chassis_no": rec.get("chassis_no"),
            "fuel_type": rec.get("fuel_type"),
            "permit_number": rec.get("permit_number"),
            "permit_expiry": rec.get("permit_expiry"),
            "insurance_expiry": rec.get("insurance_expiry"),
            "fc_expiry": rec.get("fc_expiry"),
            "status": rec.get("vehicle_status"),
        },
        "permits": [dict(p) for p in permits],
        "documents": [{**dict(dc), "url": f"/api/documents/{dc['id']}/file"} for dc in docs],
        "inspections": [{**dict(i), "checklist": json.loads(i["checklist_json"] or "{}")} for i in inspections],
        "violations": [dict(v) for v in violations],
        "recent_complaints": [dict(c) for c in complaints],
    }


@app.post("/api/verify/{token}/report-mismatch")
async def report_qr_mismatch(
    token: str,
    payload: MismatchReportRequest,
    user: Optional[dict[str, Any]] = Depends(optional_user),
):
    now = utc_now_iso()
    cref = _gen_ref("SMG-CMP")
    with db_session() as conn:
        rec = _lookup_verify_record(conn, token.strip())
        drv_id = rec["id"] if rec else None
        veh_id = rec.get("vehicle_id") if rec else None
        dcode = rec.get("driver_code") if rec else None
        vreg = rec.get("vehicle_reg_number") if rec else None

        cur = conn.execute(
            """
            INSERT INTO grievances (
                complaint_ref, driver_id, vehicle_id, driver_code_ref, vehicle_reg_ref,
                reporter_user_id, reporter_name, reporter_phone, category,
                ai_suggested_category, ai_confidence, ai_keywords_json, severity,
                description, incident_location, evidence_type, status, repeat_alert_flag,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'permit_mismatch', 'permit_mismatch', 0.95, ?, 'high', ?, ?, ?, 'submitted', ?, ?, ?)
            """,
            (
                cref,
                drv_id,
                veh_id,
                dcode,
                vreg,
                user["id"] if user else None,
                payload.reporter_name or (user["full_name"] if user else "Anonymous Citizen"),
                payload.reporter_phone or (user["phone"] if user else ""),
                json.dumps(["qr", "mismatch"]),
                f"[QR Token: {token}] {payload.description}",
                rec.get("home_stand_name") if rec else "Unknown Location",
                payload.evidence_type or "qr_mismatch",
                1 if (drv_id and count_driver_complaints(conn, drv_id) >= 1) else 0,
                now,
                now,
            ),
        )
        gid = int(cur.lastrowid)
        conn.execute(
            """
            INSERT INTO grievance_events (grievance_id, actor_id, actor_name, event_type, message, created_at)
            VALUES (?, ?, ?, 'submitted', 'QR mismatch safety alert submitted by citizen.', ?)
            """,
            (gid, user["id"] if user else None, payload.reporter_name or "Anonymous Citizen", now),
        )
        notif = create_notification(
            conn,
            target_role="police",
            title=f"QR Mismatch Report: {cref}",
            message=f"Citizen reported mismatch for QR token '{token}' ({vreg or 'Unregistered'}).",
            category="alert",
            severity="high",
            link="/police/grievances",
        )
        log_audit(conn, actor=user, action="qr_mismatch_reported", entity_type="grievance", entity_id=gid, details={"qr_token": token, "complaint_ref": cref})

    await ws_manager.broadcast("grievance_created", {"id": gid, "complaint_ref": cref, "category": "permit_mismatch", "severity": "high"})
    await ws_manager.broadcast("notification", notif)
    return {"id": gid, "complaint_ref": cref, "category": "permit_mismatch", "severity": "high", "status": "submitted"}


# ---------------------------------------------------------------------------
# Documents & Uploads
# ---------------------------------------------------------------------------

@app.post("/api/documents/upload")
async def upload_document(
    owner_type: str = Form(...),
    owner_id: int = Form(...),
    doc_type: str = Form(...),
    file: UploadFile = File(...),
    user: dict[str, Any] = Depends(get_current_user),
):
    if owner_type not in ("driver", "vehicle", "grievance"):
        raise HTTPException(status_code=400, detail="owner_type must be driver, vehicle, or grievance.")
    raw = await file.read()
    with db_session() as conn:
        # Scope permission check
        if user["role"] not in ("police", "admin"):
            if owner_type == "driver":
                drow = conn.execute("SELECT user_id FROM drivers WHERE id = ?", (owner_id,)).fetchone()
                if not drow or drow["user_id"] != user["id"]:
                    raise HTTPException(status_code=403, detail="Not authorized to upload for this driver.")
            elif owner_type == "vehicle":
                vrow = conn.execute(
                    "SELECT d.user_id FROM vehicles v LEFT JOIN drivers d ON d.id = v.driver_id WHERE v.id = ?",
                    (owner_id,),
                ).fetchone()
                if not vrow or vrow["user_id"] != user["id"]:
                    raise HTTPException(status_code=403, detail="Not authorized to upload for this vehicle.")
            elif owner_type == "grievance":
                grow = conn.execute("SELECT reporter_user_id FROM grievances WHERE id = ?", (owner_id,)).fetchone()
                if not grow or (grow["reporter_user_id"] and grow["reporter_user_id"] != user["id"]):
                    raise HTTPException(status_code=403, detail="Not authorized to upload for this grievance.")

        doc = _save_upload_file(
            conn,
            upload=file,
            owner_type=owner_type,
            owner_id=owner_id,
            doc_type=doc_type,
            uploaded_by=user["id"],
            raw_bytes=raw,
        )
        log_audit(conn, actor=user, action="document_uploaded", entity_type="document", entity_id=doc["id"], details={"owner_type": owner_type, "owner_id": owner_id, "doc_type": doc_type})
    return doc


@app.get("/api/documents")
def list_documents(
    owner_type: Optional[str] = None,
    owner_id: Optional[int] = None,
    user: dict[str, Any] = Depends(get_current_user),
):
    clauses: list[str] = []
    params: list[Any] = []
    if owner_type:
        clauses.append("owner_type = ?")
        params.append(owner_type)
    if owner_id is not None:
        clauses.append("owner_id = ?")
        params.append(owner_id)
    if user["role"] not in ("police", "admin"):
        clauses.append("uploaded_by = ?")
        params.append(user["id"])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        rows = conn.execute(
            f"SELECT id, owner_type, owner_id, doc_type, original_filename, mime_type, size_bytes, verified_status, created_at FROM documents {where} ORDER BY id DESC",
            params,
        ).fetchall()
    return [{**dict(r), "url": f"/api/documents/{r['id']}/file"} for r in rows]


@app.get("/api/documents/{doc_id}/file")
def download_document(doc_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        doc = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")
        allowed = user["role"] in ("police", "admin") or doc["uploaded_by"] == user["id"]
        if not allowed and doc["owner_type"] == "driver":
            d = conn.execute("SELECT user_id FROM drivers WHERE id = ?", (doc["owner_id"],)).fetchone()
            allowed = bool(d and d["user_id"] == user["id"])
        if not allowed and doc["owner_type"] == "vehicle":
            v = conn.execute(
                "SELECT d.user_id FROM vehicles v LEFT JOIN drivers d ON d.id = v.driver_id WHERE v.id = ?",
                (doc["owner_id"],),
            ).fetchone()
            allowed = bool(v and v["user_id"] == user["id"])
        if not allowed and doc["owner_type"] == "grievance":
            g = conn.execute("SELECT reporter_user_id FROM grievances WHERE id = ?", (doc["owner_id"],)).fetchone()
            allowed = bool(g and g["reporter_user_id"] == user["id"])
        if not allowed:
            raise HTTPException(status_code=403, detail="Not authorized to access this document.")

    file_path = config.DOCS_UPLOAD_DIR / Path(doc["stored_filename"]).name
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Stored file not found on server.")
    return FileResponse(
        str(file_path),
        media_type=doc["mime_type"] or "application/octet-stream",
        filename=doc["original_filename"],
    )


# ---------------------------------------------------------------------------
# Bookings & Trips Lifecycle
# ---------------------------------------------------------------------------

@app.post("/api/bookings")
async def create_booking(
    payload: BookingRequest,
    user: dict[str, Any] = Depends(require_roles("passenger", "admin", "police")),
):
    now = utc_now_iso()
    trip_ref = _gen_ref("SMG-TRIP")
    with db_session() as conn:
        calc = calculate_fare(
            conn,
            pickup_lat=payload.pickup_lat,
            pickup_lng=payload.pickup_lng,
            drop_lat=payload.drop_lat,
            drop_lng=payload.drop_lng,
            wait_minutes=payload.wait_minutes,
            luggage_count=payload.luggage_count,
            is_night=payload.is_night,
            pickup_approach_m=payload.pickup_approach_m,
            passenger_lat=payload.passenger_lat,
            passenger_lng=payload.passenger_lng,
        )
        candidates = smart_match_drivers(
            conn,
            payload.pickup_lat,
            payload.pickup_lng,
            preferred_driver_id=payload.preferred_driver_id,
            require_online=True,
        )
        matched = candidates[0] if candidates else None
        driver_id = matched["driver_id"] if matched else None
        vehicle_id = matched["vehicle_id"] if matched else None
        match_score = matched["score"] if matched else None

        cur = conn.execute(
            """
            INSERT INTO trips (
                trip_ref, passenger_id, driver_id, vehicle_id, stand_id,
                pickup_name, pickup_lat, pickup_lng, drop_name, drop_lat, drop_lng,
                straight_line_km, road_factor, distance_km, est_duration_min,
                fare_rule_id, fare_rule_version, base_fare, extra_distance_km,
                distance_charge, wait_minutes, waiting_charge, luggage_count,
                luggage_charge, prepaid_fee, night_surcharge, is_night,
                estimated_fare, final_fare, over_limit_flag, excess_distance_km,
                over_distance_fine, pickup_approach_m, pickup_convenience_fee,
                passenger_origin_lat, passenger_origin_lng,
                status, matching_score,
                notes, requested_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'requested', ?, ?, ?, ?)
            """,
            (
                trip_ref,
                user["id"],
                driver_id,
                vehicle_id,
                payload.stand_id,
                payload.pickup_name,
                payload.pickup_lat,
                payload.pickup_lng,
                payload.drop_name,
                payload.drop_lat,
                payload.drop_lng,
                calc["straight_line_km"],
                calc["road_factor"],
                calc["distance_km"],
                calc["est_duration_min"],
                calc["fare_rule_id"],
                calc["fare_rule_version"],
                calc["base_fare"],
                calc["extra_distance_km"],
                calc["distance_charge"],
                calc["wait_minutes"],
                calc["waiting_charge"],
                calc["luggage_count"],
                calc["luggage_charge"],
                calc["prepaid_fee"],
                calc["night_surcharge"],
                1 if calc["is_night"] else 0,
                calc["total_fare"],
                calc["total_fare"],
                1 if calc["exceeds_max_distance"] else 0,
                calc["excess_distance_km"],
                calc["over_distance_fine"],
                calc["pickup_approach_m"],
                calc["pickup_convenience_fee"],
                payload.passenger_lat,
                payload.passenger_lng,
                match_score,
                payload.notes or "",
                now,
                now,
            ),
        )
        tid = int(cur.lastrowid)
        trip_row = conn.execute(f"{TRIP_SELECT_SQL} WHERE t.id = ?", (tid,)).fetchone()
        trip = _enrich_trip(conn, trip_row)
        trip["match_candidates"] = candidates[:5]
        trip["limit_warning"] = calc["limit_warning"]
        if driver_id:
            drv_u = conn.execute("SELECT user_id FROM drivers WHERE id = ?", (driver_id,)).fetchone()
            if drv_u:
                create_notification(
                    conn,
                    user_id=drv_u["user_id"],
                    title=f"New Ride Request: {trip_ref}" + (" (OVER 10 KM!)" if calc["exceeds_max_distance"] else ""),
                    message=f"{payload.pickup_name} → {payload.drop_name} (₹{calc['total_fare']:.0f})"
                    + (f" — WARNING: Exceeds {calc['max_distance_km']:.0f} km limit (₹{calc['over_distance_fine']:.0f} fine on completion)." if calc["exceeds_max_distance"] else ""),
                    category="trip",
                    severity="high" if calc["exceeds_max_distance"] else "medium",
                    link="/driver/trips",
                )
        if calc["exceeds_max_distance"]:
            create_notification(
                conn,
                target_role="police",
                title=f"Over-Limit Booking Flagged: {trip_ref}",
                message=f"{payload.pickup_name} → {payload.drop_name} ({calc['distance_km']:.2f} km > {calc['max_distance_km']:.0f} km limit; ₹{calc['over_distance_fine']:.0f} fine applies on completion).",
                category="alert",
                severity="high",
                link="/police/violations",
            )
        log_audit(conn, actor=user, action="booking_created", entity_type="trip", entity_id=tid, details={"trip_ref": trip_ref, "matched_driver": driver_id, "fare": calc["total_fare"], "over_limit_flag": calc["exceeds_max_distance"]})

    await ws_manager.broadcast("booking_created", {"trip_id": tid, "trip_ref": trip_ref, "driver_id": driver_id, "status": "requested", "pickup_name": payload.pickup_name, "drop_name": payload.drop_name, "estimated_fare": calc["total_fare"]})
    return trip


@app.get("/api/trips")
def list_trips(
    status_filter: Optional[str] = Query(None, alias="status"),
    stand_id: Optional[int] = None,
    driver_id: Optional[int] = None,
    search: Optional[str] = None,
    user: dict[str, Any] = Depends(get_current_user),
):
    clauses: list[str] = []
    params: list[Any] = []
    with db_session() as conn:
        if user["role"] == "passenger":
            clauses.append("t.passenger_id = ?")
            params.append(user["id"])
        elif user["role"] == "driver":
            drv = conn.execute("SELECT id FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
            if not drv:
                return []
            clauses.append("t.driver_id = ?")
            params.append(drv["id"])

        if status_filter:
            clauses.append("t.status = ?")
            params.append(status_filter)
        if stand_id is not None:
            clauses.append("t.stand_id = ?")
            params.append(stand_id)
        if driver_id is not None and user["role"] in ("police", "admin"):
            clauses.append("t.driver_id = ?")
            params.append(driver_id)
        if search:
            like = f"%{search.strip()}%"
            clauses.append("(t.trip_ref LIKE ? OR t.pickup_name LIKE ? OR t.drop_name LIKE ? OR v.vehicle_reg_number LIKE ? OR pu.full_name LIKE ?)")
            params.extend([like, like, like, like, like])

        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(f"{TRIP_SELECT_SQL} {where} ORDER BY t.id DESC LIMIT 200", params).fetchall()
        return [_enrich_trip(conn, r) for r in rows]


def _get_authorized_trip(conn: sqlite3.Connection, trip_id: int, user: dict[str, Any]) -> dict[str, Any]:
    row = conn.execute(f"{TRIP_SELECT_SQL} WHERE t.id = ?", (trip_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Trip not found.")
    trip = _enrich_trip(conn, row)
    if user["role"] in ("police", "admin"):
        return trip
    if user["role"] == "passenger" and trip["passenger_id"] == user["id"]:
        return trip
    if user["role"] == "driver":
        drv = conn.execute("SELECT id FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
        if drv and trip["driver_id"] == drv["id"]:
            return trip
    raise HTTPException(status_code=403, detail="Not authorized to view this trip.")


@app.get("/api/trips/{trip_id}")
def get_trip(trip_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        return _get_authorized_trip(conn, trip_id, user)


@app.get("/api/trips/{trip_id}/receipt")
def get_trip_receipt(trip_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        trip = _get_authorized_trip(conn, trip_id, user)
    return _build_receipt_dict(trip)


@app.get("/api/trips/{trip_id}/receipt.pdf")
def get_trip_receipt_pdf(trip_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        trip = _get_authorized_trip(conn, trip_id, user)
    receipt = _build_receipt_dict(trip)
    pdf_bytes = generate_trip_receipt_pdf(receipt)
    return RawResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="receipt_{receipt["trip_ref"]}.pdf"'},
    )


@app.post("/api/trips/{trip_id}/accept")
async def accept_trip(trip_id: int, user: dict[str, Any] = Depends(require_roles("driver", "admin"))):
    now = utc_now_iso()
    with db_session() as conn:
        trip = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        if not trip:
            raise HTTPException(status_code=404, detail="Trip not found.")
        if user["role"] == "driver":
            drv = conn.execute("SELECT * FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
            if not drv or drv["id"] != trip["driver_id"]:
                raise HTTPException(status_code=403, detail="This trip is not assigned to you.")
        if trip["status"] != "requested":
            raise HTTPException(status_code=400, detail=f"Cannot accept trip in status '{trip['status']}'.")
        conn.execute(
            "UPDATE trips SET status = 'accepted', accepted_at = ?, updated_at = ? WHERE id = ?",
            (now, now, trip_id),
        )
        create_notification(
            conn,
            user_id=trip["passenger_id"],
            title=f"Driver Accepted: {trip['trip_ref']}",
            message=f"{user['full_name']} accepted your prepaid auto request.",
            category="trip",
            severity="low",
            link="/trips",
        )
        row = conn.execute(f"{TRIP_SELECT_SQL} WHERE t.id = ?", (trip_id,)).fetchone()
        out = _enrich_trip(conn, row)
    await ws_manager.broadcast("trip_updated", {"trip_id": trip_id, "trip_ref": out["trip_ref"], "status": "accepted"})
    return out


@app.post("/api/trips/{trip_id}/reject")
async def reject_trip(
    trip_id: int,
    payload: TripRejectRequest,
    user: dict[str, Any] = Depends(require_roles("driver", "admin")),
):
    now = utc_now_iso()
    with db_session() as conn:
        trip = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        if not trip:
            raise HTTPException(status_code=404, detail="Trip not found.")
        drv_id = trip["driver_id"]
        if user["role"] == "driver":
            drv = conn.execute("SELECT id FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
            if not drv or drv["id"] != trip["driver_id"]:
                raise HTTPException(status_code=403, detail="This trip is not assigned to you.")
            drv_id = drv["id"]
        if trip["status"] != "requested":
            raise HTTPException(status_code=400, detail="Only requested trips can be rejected.")

        try:
            rejected_ids = set(json.loads(trip["rejected_driver_ids"] or "[]"))
        except Exception:
            rejected_ids = set()
        if drv_id:
            rejected_ids.add(drv_id)

        candidates = smart_match_drivers(
            conn,
            trip["pickup_lat"],
            trip["pickup_lng"],
            exclude_driver_ids=rejected_ids,
            require_online=True,
        )
        if candidates:
            nxt = candidates[0]
            conn.execute(
                """
                UPDATE trips
                SET driver_id = ?, vehicle_id = ?, matching_score = ?, rejected_driver_ids = ?, status = 'requested', updated_at = ?
                WHERE id = ?
                """,
                (nxt["driver_id"], nxt["vehicle_id"], nxt["score"], json.dumps(sorted(rejected_ids)), now, trip_id),
            )
            reassigned_to = nxt["driver_code"]
        else:
            conn.execute(
                """
                UPDATE trips
                SET driver_id = NULL, vehicle_id = NULL, rejected_driver_ids = ?, status = 'rejected', cancel_reason = ?, updated_at = ?
                WHERE id = ?
                """,
                (json.dumps(sorted(rejected_ids)), payload.reason or "Rejected by driver", now, trip_id),
            )
            reassigned_to = None

        row = conn.execute(f"{TRIP_SELECT_SQL} WHERE t.id = ?", (trip_id,)).fetchone()
        out = _enrich_trip(conn, row)
        out["reassigned_to"] = reassigned_to
    await ws_manager.broadcast("trip_updated", {"trip_id": trip_id, "trip_ref": out["trip_ref"], "status": out["status"], "reassigned_to": reassigned_to})
    return out


@app.post("/api/trips/{trip_id}/start")
async def start_trip(trip_id: int, user: dict[str, Any] = Depends(require_roles("driver", "admin"))):
    now = utc_now_iso()
    with db_session() as conn:
        trip = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        if not trip:
            raise HTTPException(status_code=404, detail="Trip not found.")
        if user["role"] == "driver":
            drv = conn.execute("SELECT id FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
            if not drv or drv["id"] != trip["driver_id"]:
                raise HTTPException(status_code=403, detail="This trip is not assigned to you.")
        if trip["status"] not in ("accepted", "arrived"):
            raise HTTPException(status_code=400, detail=f"Cannot start trip in status '{trip['status']}'.")
        conn.execute(
            "UPDATE trips SET status = 'in_progress', started_at = ?, updated_at = ? WHERE id = ?",
            (now, now, trip_id),
        )
        row = conn.execute(f"{TRIP_SELECT_SQL} WHERE t.id = ?", (trip_id,)).fetchone()
        out = _enrich_trip(conn, row)
    await ws_manager.broadcast("trip_updated", {"trip_id": trip_id, "trip_ref": out["trip_ref"], "status": "in_progress"})
    return out


@app.post("/api/trips/{trip_id}/complete")
async def complete_trip(
    trip_id: int,
    payload: TripCompleteRequest,
    user: dict[str, Any] = Depends(require_roles("driver", "admin")),
):
    now = utc_now_iso()
    with db_session() as conn:
        trip = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        if not trip:
            raise HTTPException(status_code=404, detail="Trip not found.")
        if user["role"] == "driver":
            drv = conn.execute("SELECT id FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
            if not drv or drv["id"] != trip["driver_id"]:
                raise HTTPException(status_code=403, detail="This trip is not assigned to you.")
        if trip["status"] != "in_progress":
            raise HTTPException(status_code=400, detail=f"Cannot complete trip in status '{trip['status']}'.")

        wait_mins = float(payload.actual_wait_minutes) if payload.actual_wait_minutes is not None else float(trip["wait_minutes"] or 0.0)
        rule_row = conn.execute("SELECT * FROM fare_rules WHERE id = ?", (trip["fare_rule_id"],)).fetchone()
        rule = dict(rule_row) if rule_row else get_active_fare_rule(conn)
        wait_charge = round(max(0.0, wait_mins) * float(rule["waiting_per_min"]), 2)
        night_pct = float(rule["night_surcharge_pct"])
        sub = float(trip["base_fare"]) + float(trip["distance_charge"]) + wait_charge
        night_surcharge = round(sub * (night_pct / 100.0), 2) if trip["is_night"] else 0.0
        final_fare = round(
            float(trip["base_fare"])
            + float(trip["distance_charge"])
            + wait_charge
            + float(trip["luggage_charge"])
            + float(trip["prepaid_fee"])
            + night_surcharge,
            2,
        )
        notes = payload.notes if payload.notes is not None else trip["notes"]
        max_km = get_setting_float(conn, "max_auto_distance_km", config.DEFAULT_MAX_AUTO_DISTANCE_KM)
        fine_amt = get_setting_float(conn, "over_distance_fine_amount", config.DEFAULT_OVER_DISTANCE_FINE_AMOUNT)
        dist_km = float(trip["distance_km"] or 0.0)
        exceeds = dist_km > max_km
        excess_km = round(max(0.0, dist_km - max_km), 2)
        over_fine = round(fine_amt, 2) if exceeds else 0.0

        conn.execute(
            """
            UPDATE trips
            SET status = 'completed', wait_minutes = ?, waiting_charge = ?, night_surcharge = ?,
                final_fare = ?, over_limit_flag = ?, excess_distance_km = ?, over_distance_fine = ?,
                notes = ?, completed_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (wait_mins, wait_charge, night_surcharge, final_fare, 1 if exceeds else 0, excess_km, over_fine, notes, now, now, trip_id),
        )
        create_notification(
            conn,
            user_id=trip["passenger_id"],
            title=f"Trip Completed: {trip['trip_ref']}",
            message=f"Final standardized fare: ₹{final_fare:.2f}. Digital PDF receipt is ready.",
            category="trip",
            severity="low",
            link="/trips",
        )

        auto_violation: Optional[dict[str, Any]] = None
        if exceeds and trip["driver_id"]:
            vref = _gen_ref("SMG-VIO")
            vtype = f"Over-Distance Operation (>{max_km:.0f} km)"
            loc = f"{trip['pickup_name']} → {trip['drop_name']}"
            desc = (
                f"Auto-flagged on trip completion ({trip['trip_ref']}): travelled {dist_km:.2f} km, "
                f"exceeding the {max_km:.0f} km maximum authorized auto-rickshaw distance limit by {excess_km:.2f} km."
            )
            v_cur = conn.execute(
                """
                INSERT INTO violations (
                    violation_ref, driver_id, vehicle_id, officer_id, violation_type,
                    fine_amount, location, description, enforcement_action,
                    officer_remarks, status, occurred_at, created_at, updated_at
                ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)
                """,
                (
                    vref,
                    trip["driver_id"],
                    trip["vehicle_id"],
                    vtype,
                    over_fine,
                    loc,
                    desc,
                    f"Auto-flagged (>{max_km:.0f} km limit)",
                    f"Distance {dist_km:.2f} km (+{excess_km:.2f} km over {max_km:.0f} km limit). Pending officer review/collection.",
                    now,
                    now,
                    now,
                ),
            )
            auto_violation = {
                "id": int(v_cur.lastrowid),
                "violation_ref": vref,
                "violation_type": vtype,
                "fine_amount": over_fine,
                "excess_distance_km": excess_km,
                "max_distance_km": max_km,
                "status": "open",
            }
            drv_u = conn.execute("SELECT user_id FROM drivers WHERE id = ?", (trip["driver_id"],)).fetchone()
            if drv_u:
                create_notification(
                    conn,
                    user_id=drv_u["user_id"],
                    title=f"Over-Distance Fine: {vref} (₹{over_fine:.0f})",
                    message=f"Trip {trip['trip_ref']} ({dist_km:.2f} km) exceeded {max_km:.0f} km limit by {excess_km:.2f} km.",
                    category="violation",
                    severity="critical",
                    link="/driver/trips",
                )
            create_notification(
                conn,
                target_role="police",
                title=f"Auto Violation: {vref} (>{max_km:.0f} km)",
                message=f"{trip['trip_ref']} travelled {dist_km:.2f} km (+{excess_km:.2f} km over limit). Fine ₹{over_fine:.0f} recorded.",
                category="violation",
                severity="high",
                link="/police/violations",
            )
            log_audit(
                conn,
                actor=user,
                action="over_distance_violation_auto_recorded",
                entity_type="violation",
                entity_id=vref,
                details={
                    "trip_ref": trip["trip_ref"],
                    "distance_km": dist_km,
                    "max_distance_km": max_km,
                    "excess_distance_km": excess_km,
                    "fine_amount": over_fine,
                },
            )

        row = conn.execute(f"{TRIP_SELECT_SQL} WHERE t.id = ?", (trip_id,)).fetchone()
        out = _enrich_trip(conn, row)
        auto_challan: Optional[dict[str, Any]] = None
        if exceeds:
            auto_challan = create_over_distance_challan(
                conn,
                trip=dict(trip),
                dist_km=dist_km,
                max_km=max_km,
                excess_km=excess_km,
                fine_amt=over_fine,
            )
            out["auto_challan"] = auto_challan
        if auto_violation:
            out["auto_violation"] = auto_violation
    await ws_manager.broadcast("trip_updated", {"trip_id": trip_id, "trip_ref": out["trip_ref"], "status": "completed", "final_fare": final_fare, "over_limit_flag": exceeds})
    if auto_violation:
        await ws_manager.broadcast("violation_recorded", auto_violation)
    if auto_challan:
        await ws_manager.broadcast("challan_updated", {"challan_id": auto_challan["id"], "challan_number": auto_challan["challan_number"], "status": "pending_officer_review"})
    return out


@app.post("/api/trips/{trip_id}/cancel")
async def cancel_trip(
    trip_id: int,
    payload: TripCancelRequest,
    user: dict[str, Any] = Depends(require_roles("passenger", "police", "admin")),
):
    now = utc_now_iso()
    with db_session() as conn:
        trip = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        if not trip:
            raise HTTPException(status_code=404, detail="Trip not found.")
        if user["role"] == "passenger" and trip["passenger_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Not authorized to cancel this trip.")
        if trip["status"] in ("in_progress", "completed", "cancelled"):
            raise HTTPException(status_code=400, detail=f"Trip in status '{trip['status']}' cannot be cancelled.")
        conn.execute(
            "UPDATE trips SET status = 'cancelled', cancel_reason = ?, cancelled_at = ?, updated_at = ? WHERE id = ?",
            (payload.reason or "Cancelled by user", now, now, trip_id),
        )
        row = conn.execute(f"{TRIP_SELECT_SQL} WHERE t.id = ?", (trip_id,)).fetchone()
        out = _enrich_trip(conn, row)
    await ws_manager.broadcast("trip_updated", {"trip_id": trip_id, "trip_ref": out["trip_ref"], "status": "cancelled"})
    return out


@app.post("/api/trips/{trip_id}/feedback")
async def submit_feedback(
    trip_id: int,
    payload: FeedbackRequest,
    user: dict[str, Any] = Depends(require_roles("passenger", "admin")),
):
    now = utc_now_iso()
    alert_complaint_ref: Optional[str] = None
    with db_session() as conn:
        trip = conn.execute("SELECT * FROM trips WHERE id = ?", (trip_id,)).fetchone()
        if not trip:
            raise HTTPException(status_code=404, detail="Trip not found.")
        if user["role"] == "passenger" and trip["passenger_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Not authorized to rate this trip.")
        if trip["status"] != "completed":
            raise HTTPException(status_code=400, detail="Feedback can only be submitted for completed trips.")
        existing = conn.execute("SELECT id FROM feedback WHERE trip_id = ?", (trip_id,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="Feedback has already been submitted for this trip.")

        cur = conn.execute(
            """
            INSERT INTO feedback (trip_id, passenger_id, driver_id, rating, comment, fare_paid, overcharged_flag, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                trip_id,
                user["id"],
                trip["driver_id"],
                payload.rating,
                payload.comment or "",
                payload.fare_paid,
                1 if payload.overcharged_flag else 0,
                now,
            ),
        )
        fb_id = int(cur.lastrowid)

        # Update driver rolling rating
        if trip["driver_id"]:
            avg_row = conn.execute(
                "SELECT AVG(rating) AS avg_r, COUNT(*) AS cnt FROM feedback WHERE driver_id = ?",
                (trip["driver_id"],),
            ).fetchone()
            conn.execute(
                "UPDATE drivers SET rating_avg = ?, rating_count = ?, updated_at = ? WHERE id = ?",
                (round(float(avg_row["avg_r"] or payload.rating), 2), int(avg_row["cnt"]), now, trip["driver_id"]),
            )

        if payload.overcharged_flag:
            cref = _gen_ref("SMG-CMP")
            alert_complaint_ref = cref
            drv = conn.execute("SELECT driver_code FROM drivers WHERE id = ?", (trip["driver_id"],)).fetchone()
            veh = conn.execute("SELECT vehicle_reg_number FROM vehicles WHERE id = ?", (trip["vehicle_id"],)).fetchone()
            desc = f"Overcharging flagged in trip feedback ({trip['trip_ref']}). {payload.comment or ''}".strip()
            g_cur = conn.execute(
                """
                INSERT INTO grievances (
                    complaint_ref, trip_id, driver_id, vehicle_id, driver_code_ref, vehicle_reg_ref,
                    reporter_user_id, reporter_name, reporter_phone, category,
                    ai_suggested_category, ai_confidence, ai_keywords_json, severity,
                    description, charged_amount, expected_amount, incident_location,
                    status, repeat_alert_flag, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'overcharging', 'overcharging', 0.94, ?, 'high', ?, ?, ?, ?, 'submitted', ?, ?, ?)
                """,
                (
                    cref,
                    trip_id,
                    trip["driver_id"],
                    trip["vehicle_id"],
                    drv["driver_code"] if drv else None,
                    veh["vehicle_reg_number"] if veh else None,
                    user["id"],
                    user["full_name"],
                    user["phone"],
                    json.dumps(["overcharged", "fare"]),
                    desc,
                    payload.fare_paid,
                    trip["final_fare"],
                    trip["pickup_name"],
                    1 if (trip["driver_id"] and count_driver_complaints(conn, trip["driver_id"]) >= 1) else 0,
                    now,
                    now,
                ),
            )
            gid = int(g_cur.lastrowid)
            conn.execute(
                "INSERT INTO grievance_events (grievance_id, actor_id, actor_name, event_type, message, created_at) VALUES (?, ?, ?, 'submitted', 'Auto-created from passenger overcharging feedback flag.', ?)",
                (gid, user["id"], user["full_name"], now),
            )
            create_notification(
                conn,
                target_role="police",
                title=f"Overcharge Flag: {trip['trip_ref']}",
                message=f"Passenger flagged overcharging (paid ₹{payload.fare_paid or '?'} vs expected ₹{trip['final_fare']:.0f}).",
                category="alert",
                severity="high",
                link="/police/grievances",
            )

    if alert_complaint_ref:
        await ws_manager.broadcast("grievance_created", {"complaint_ref": alert_complaint_ref, "category": "overcharging", "severity": "high"})
    return {
        "id": fb_id,
        "trip_id": trip_id,
        "rating": payload.rating,
        "comment": payload.comment or "",
        "overcharged_flag": payload.overcharged_flag,
        "grievance_created": alert_complaint_ref is not None,
        "complaint_ref": alert_complaint_ref,
    }


# ---------------------------------------------------------------------------
# Driver Operations
# ---------------------------------------------------------------------------

@app.get("/api/driver/me")
def get_driver_me(user: dict[str, Any] = Depends(require_roles("driver", "admin"))):
    with db_session() as conn:
        driver, vehicle = _fetch_driver_bundle(conn, user["id"])
        if not driver:
            raise HTTPException(status_code=404, detail="No driver profile linked to this account.")
        alerts = get_driver_alerts(conn, driver["id"])
        total_trips = conn.execute("SELECT COUNT(*) FROM trips WHERE driver_id = ?", (driver["id"],)).fetchone()[0]
        completed_trips = conn.execute("SELECT COUNT(*) FROM trips WHERE driver_id = ? AND status = 'completed'", (driver["id"],)).fetchone()[0]
        earnings = conn.execute("SELECT COALESCE(SUM(final_fare), 0) FROM trips WHERE driver_id = ? AND status = 'completed'", (driver["id"],)).fetchone()[0]
        active_requests = conn.execute("SELECT COUNT(*) FROM trips WHERE driver_id = ? AND status IN ('requested','accepted','in_progress')", (driver["id"],)).fetchone()[0]
        complaints = count_driver_complaints(conn, driver["id"])
    return {
        "driver": driver,
        "vehicle": vehicle,
        "alerts": alerts,
        "stats": {
            "total_trips": int(total_trips),
            "completed_trips": int(completed_trips),
            "total_earnings": round(float(earnings or 0), 2),
            "active_requests": int(active_requests),
            "complaint_count": int(complaints),
            "rating_avg": round(float(driver.get("rating_avg") or 4.5), 2),
        },
        "qr_urls": {
            "driver_qr_png": f"/api/qr/{driver['qr_token']}.png",
            "vehicle_qr_png": f"/api/qr/{vehicle['qr_token']}.png" if vehicle else None,
            "verify_path": f"/verify/{driver['qr_token']}",
        },
    }


@app.patch("/api/driver/availability")
async def update_driver_availability(
    payload: AvailabilityRequest,
    user: dict[str, Any] = Depends(require_roles("driver")),
):
    now = utc_now_iso()
    with db_session() as conn:
        drv = conn.execute("SELECT * FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
        if not drv:
            raise HTTPException(status_code=404, detail="Driver profile not found.")
        if payload.is_online and drv["registration_status"] != "active":
            raise HTTPException(
                status_code=403,
                detail=f"Cannot go online while registration status is '{drv['registration_status']}'.",
            )
        stand_id = payload.current_stand_id if payload.current_stand_id is not None else drv["current_stand_id"]
        lat = payload.lat if payload.lat is not None else drv["current_lat"]
        lng = payload.lng if payload.lng is not None else drv["current_lng"]
        if payload.current_stand_id and payload.lat is None:
            srow = conn.execute("SELECT lat, lng FROM auto_stands WHERE id = ?", (payload.current_stand_id,)).fetchone()
            if srow:
                lat, lng = srow["lat"], srow["lng"]
        conn.execute(
            "UPDATE drivers SET is_online = ?, current_stand_id = ?, current_lat = ?, current_lng = ?, updated_at = ? WHERE id = ?",
            (1 if payload.is_online else 0, stand_id, lat, lng, now, drv["id"]),
        )
        driver, vehicle = _fetch_driver_bundle(conn, user["id"])
    await ws_manager.broadcast("driver_status", {"driver_id": driver["id"], "driver_code": driver["driver_code"], "is_online": driver["is_online"], "current_stand_id": stand_id})
    return {"driver": driver, "vehicle": vehicle}


@app.get("/api/driver/requests")
def get_driver_requests(user: dict[str, Any] = Depends(require_roles("driver"))):
    with db_session() as conn:
        drv = conn.execute("SELECT id FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
        if not drv:
            return []
        rows = conn.execute(
            f"{TRIP_SELECT_SQL} WHERE t.driver_id = ? AND t.status IN ('requested','accepted','arrived','in_progress') ORDER BY t.id DESC",
            (drv["id"],),
        ).fetchall()
        return [_enrich_trip(conn, r) for r in rows]


@app.post("/api/driver/issues")
async def report_driver_issue(
    payload: DriverIssueRequest,
    user: dict[str, Any] = Depends(require_roles("driver")),
):
    now = utc_now_iso()
    with db_session() as conn:
        drv = conn.execute("SELECT id, driver_code FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
        if not drv:
            raise HTTPException(status_code=404, detail="Driver profile not found.")
        cur = conn.execute(
            "INSERT INTO operational_issues (driver_id, stand_id, issue_type, description, status, created_at) VALUES (?, ?, ?, ?, 'open', ?)",
            (drv["id"], payload.stand_id, payload.issue_type, payload.description, now),
        )
        notif = create_notification(
            conn,
            target_role="police",
            title=f"Driver Operational Issue ({drv['driver_code']})",
            message=f"{payload.issue_type}: {payload.description}",
            category="issue",
            severity="medium",
            link="/police",
        )
        log_audit(conn, actor=user, action="driver_issue_reported", entity_type="operational_issue", entity_id=cur.lastrowid, details={"issue_type": payload.issue_type})
    await ws_manager.broadcast("notification", notif)
    return {"id": int(cur.lastrowid), "status": "open", "created_at": now}


@app.post("/api/driver/renew-request")
async def driver_renew_request(
    payload: RenewRequestPayload,
    user: dict[str, Any] = Depends(require_roles("driver")),
):
    now = utc_now_iso()
    with db_session() as conn:
        drv = conn.execute("SELECT id, driver_code FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
        if not drv:
            raise HTTPException(status_code=404, detail="Driver profile not found.")
        veh = conn.execute("SELECT id, vehicle_reg_number FROM vehicles WHERE driver_id = ? LIMIT 1", (drv["id"],)).fetchone()
        cur = conn.execute(
            "INSERT INTO renewal_requests (driver_id, vehicle_id, notes, status, created_at, updated_at) VALUES (?, ?, ?, 'pending', ?, ?)",
            (drv["id"], veh["id"] if veh else None, payload.notes or "", now, now),
        )
        notif = create_notification(
            conn,
            target_role="police",
            title=f"Renewal Request: {veh['vehicle_reg_number'] if veh else drv['driver_code']}",
            message=f"{user['full_name']} requested permit/licence renewal. {payload.notes or ''}".strip(),
            category="permit",
            severity="medium",
            link="/police/permits",
        )
    await ws_manager.broadcast("notification", notif)
    return {"id": int(cur.lastrowid), "status": "pending", "created_at": now}


# ---------------------------------------------------------------------------
# Grievances / Safety Complaints
# ---------------------------------------------------------------------------

@app.post("/api/grievances/classify")
def api_classify_complaint(payload: ClassifyRequest):
    return classify_complaint(payload.description)


@app.post("/api/grievances")
async def submit_grievance(
    request: Request,
    user: Optional[dict[str, Any]] = Depends(optional_user),
):
    content_type = request.headers.get("content-type", "")
    uploads: list[tuple[UploadFile, bytes]] = []
    if "multipart/form-data" in content_type:
        form = await request.form()
        data: dict[str, Any] = {}
        for k, v in form.multi_items():
            if hasattr(v, "filename") and getattr(v, "filename", None):
                uploads.append((v, await v.read()))
            else:
                data[k] = v
    else:
        data = await request.json()

    description = str(data.get("description") or "").strip()
    if len(description) < 5:
        raise HTTPException(status_code=400, detail="Please provide a complaint description (at least 5 characters).")

    ai = classify_complaint(description)
    raw_cat = str(data.get("category") or "").strip().lower()
    valid_cats = {"overcharging", "refusal_of_service", "misconduct", "unsafe_driving", "permit_mismatch", "suspicious_activity", "other"}
    category = raw_cat if raw_cat in valid_cats else ai["category"]
    severity = ai["severity"]

    trip_id = int(data["trip_id"]) if str(data.get("trip_id") or "").strip().isdigit() else None
    driver_id = int(data["driver_id"]) if str(data.get("driver_id") or "").strip().isdigit() else None
    vehicle_id = int(data["vehicle_id"]) if str(data.get("vehicle_id") or "").strip().isdigit() else None
    driver_code_ref = str(data.get("driver_code") or "").strip().upper() or None
    vehicle_reg_ref = str(data.get("vehicle_reg_number") or "").strip().upper() or None
    charged = float(data["charged_amount"]) if str(data.get("charged_amount") or "").strip() not in ("", "None", "null") else None
    expected = float(data["expected_amount"]) if str(data.get("expected_amount") or "").strip() not in ("", "None", "null") else None
    location = str(data.get("incident_location") or "").strip()
    reporter_name = str(data.get("reporter_name") or (user["full_name"] if user else "Anonymous Citizen")).strip()
    reporter_phone = str(data.get("reporter_phone") or (user["phone"] if user else "")).strip()

    now = utc_now_iso()
    cref = _gen_ref("SMG-CMP")
    with db_session() as conn:
        if trip_id and not driver_id:
            tr = conn.execute("SELECT driver_id, vehicle_id FROM trips WHERE id = ?", (trip_id,)).fetchone()
            if tr:
                driver_id = tr["driver_id"]
                vehicle_id = vehicle_id or tr["vehicle_id"]
        if driver_code_ref and not driver_id:
            dr = conn.execute("SELECT id FROM drivers WHERE driver_code = ?", (driver_code_ref,)).fetchone()
            if dr:
                driver_id = dr["id"]
        if vehicle_reg_ref and not vehicle_id:
            vr = conn.execute("SELECT id, driver_id FROM vehicles WHERE vehicle_reg_number = ?", (vehicle_reg_ref,)).fetchone()
            if vr:
                vehicle_id = vr["id"]
                driver_id = driver_id or vr["driver_id"]
        if driver_id and not driver_code_ref:
            dr = conn.execute("SELECT driver_code FROM drivers WHERE id = ?", (driver_id,)).fetchone()
            if dr:
                driver_code_ref = dr["driver_code"]
        if vehicle_id and not vehicle_reg_ref:
            vr = conn.execute("SELECT vehicle_reg_number FROM vehicles WHERE id = ?", (vehicle_id,)).fetchone()
            if vr:
                vehicle_reg_ref = vr["vehicle_reg_number"]

        threshold = get_setting_int(conn, "repeat_complaint_threshold", config.DEFAULT_REPEAT_COMPLAINT_THRESHOLD)
        prior_count = count_driver_complaints(conn, driver_id) if driver_id else 0
        repeat_flag = 1 if (driver_id and (prior_count + 1) >= threshold) else 0

        cur = conn.execute(
            """
            INSERT INTO grievances (
                complaint_ref, trip_id, driver_id, vehicle_id, driver_code_ref, vehicle_reg_ref,
                reporter_user_id, reporter_name, reporter_phone, category,
                ai_suggested_category, ai_confidence, ai_keywords_json, severity,
                description, charged_amount, expected_amount, incident_location,
                status, repeat_alert_flag, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?)
            """,
            (
                cref, trip_id, driver_id, vehicle_id, driver_code_ref, vehicle_reg_ref,
                user["id"] if user else None, reporter_name, reporter_phone, category,
                ai["category"], ai["confidence"], json.dumps(ai["matched_keywords"]), severity,
                description, charged, expected, location, repeat_flag, now, now,
            ),
        )
        gid = int(cur.lastrowid)

        for up_file, raw in uploads:
            if raw:
                _save_upload_file(
                    conn,
                    upload=up_file,
                    owner_type="grievance",
                    owner_id=gid,
                    doc_type="evidence",
                    uploaded_by=user["id"] if user else None,
                    raw_bytes=raw,
                )

        conn.execute(
            "INSERT INTO grievance_events (grievance_id, actor_id, actor_name, event_type, message, created_at) VALUES (?, ?, ?, 'submitted', ?, ?)",
            (gid, user["id"] if user else None, reporter_name, f"Complaint submitted. AI suggestion: {ai['category']} ({int(ai['confidence']*100)}%).", now),
        )

        if repeat_flag:
            create_notification(
                conn,
                target_role="police",
                title=f"REPEAT COMPLAINT ALERT: {vehicle_reg_ref or driver_code_ref}",
                message=f"Complaint {cref} brings total non-dismissed complaints to {prior_count + 1} (threshold: {threshold}).",
                category="alert",
                severity="critical",
                link="/police/grievances",
            )
        else:
            create_notification(
                conn,
                target_role="police",
                title=f"New Grievance: {cref}",
                message=f"{category.replace('_', ' ').title()} ({severity.upper()}) — {description[:80]}",
                category="grievance",
                severity=severity,
                link="/police/grievances",
            )

        log_audit(conn, actor=user, action="grievance_created", entity_type="grievance", entity_id=gid, details={"complaint_ref": cref, "category": category, "repeat_alert": bool(repeat_flag)})
        row = conn.execute("SELECT * FROM grievances WHERE id = ?", (gid,)).fetchone()
        out = _enrich_grievance(conn, row, include_private=True)
        out["driver_total_complaints"] = prior_count + (1 if driver_id else 0)

    await ws_manager.broadcast("grievance_created", {"id": gid, "complaint_ref": cref, "category": category, "severity": severity, "repeat_alert_flag": bool(repeat_flag)})
    return out


@app.get("/api/grievances")
def list_grievances(
    status_filter: Optional[str] = Query(None, alias="status"),
    category: Optional[str] = None,
    severity: Optional[str] = None,
    driver_id: Optional[int] = None,
    search: Optional[str] = None,
    user: dict[str, Any] = Depends(get_current_user),
):
    clauses: list[str] = []
    params: list[Any] = []
    if user["role"] not in ("police", "admin"):
        clauses.append("g.reporter_user_id = ?")
        params.append(user["id"])
    if status_filter:
        clauses.append("g.status = ?")
        params.append(status_filter)
    if category:
        clauses.append("g.category = ?")
        params.append(category)
    if severity:
        clauses.append("g.severity = ?")
        params.append(severity)
    if driver_id is not None and user["role"] in ("police", "admin"):
        clauses.append("g.driver_id = ?")
        params.append(driver_id)
    if search:
        like = f"%{search.strip()}%"
        clauses.append("(g.complaint_ref LIKE ? OR g.description LIKE ? OR g.vehicle_reg_ref LIKE ? OR g.driver_code_ref LIKE ?)")
        params.extend([like, like, like, like])

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        rows = conn.execute(
            f"""
            SELECT g.*, u.full_name AS driver_name,
                   (SELECT COUNT(*) FROM grievances g2 WHERE g2.driver_id = g.driver_id AND g2.driver_id IS NOT NULL AND g2.status != 'dismissed') AS driver_complaint_count
            FROM grievances g
            LEFT JOIN drivers d ON d.id = g.driver_id
            LEFT JOIN users u ON u.id = d.user_id
            {where}
            ORDER BY g.id DESC LIMIT 200
            """,
            params,
        ).fetchall()
        return [_enrich_grievance(conn, r, include_private=True) for r in rows]


@app.get("/api/grievances/track/{complaint_ref}")
def track_grievance(complaint_ref: str):
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM grievances WHERE UPPER(complaint_ref) = UPPER(?)",
            (complaint_ref.strip(),),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="No complaint found with that reference number.")
        g = _enrich_grievance(conn, row, include_private=False)
        events = conn.execute(
            "SELECT event_type, message, created_at FROM grievance_events WHERE grievance_id = ? ORDER BY id ASC",
            (row["id"],),
        ).fetchall()
    return {
        "complaint_ref": g["complaint_ref"],
        "category": g["category"],
        "ai_suggested_category": g["ai_suggested_category"],
        "severity": g["severity"],
        "status": g["status"],
        "vehicle_reg_ref": g["vehicle_reg_ref"],
        "driver_code_ref": g["driver_code_ref"],
        "incident_location": g["incident_location"],
        "resolution_summary": g["resolution_summary"],
        "created_at": g["created_at"],
        "updated_at": g["updated_at"],
        "resolved_at": g["resolved_at"],
        "timeline": [dict(e) for e in events],
    }


@app.get("/api/grievances/{grievance_id}")
def get_grievance_detail(grievance_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM grievances WHERE id = ?", (grievance_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Grievance not found.")
        if user["role"] not in ("police", "admin") and row["reporter_user_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="Not authorized to view this grievance.")
        return _enrich_grievance(conn, row, include_private=True)


@app.patch("/api/grievances/{grievance_id}")
async def update_grievance(
    grievance_id: int,
    payload: GrievanceUpdateRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    now = utc_now_iso()
    valid_statuses = {"submitted", "acknowledged", "under_investigation", "resolved", "dismissed"}
    with db_session() as conn:
        row = conn.execute("SELECT * FROM grievances WHERE id = ?", (grievance_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Grievance not found.")
        new_status = payload.status or row["status"]
        if new_status not in valid_statuses:
            raise HTTPException(status_code=400, detail=f"Invalid grievance status '{new_status}'.")
        new_cat = payload.category or row["category"]
        assigned = payload.assigned_officer_id if payload.assigned_officer_id is not None else (row["assigned_officer_id"] or user["id"])
        notes = payload.officer_notes if payload.officer_notes is not None else row["officer_notes"]
        resolution = payload.resolution_summary if payload.resolution_summary is not None else row["resolution_summary"]
        resolved_at = now if new_status in ("resolved", "dismissed") else row["resolved_at"]

        conn.execute(
            """
            UPDATE grievances
            SET status = ?, category = ?, assigned_officer_id = ?, officer_notes = ?,
                resolution_summary = ?, resolved_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_status, new_cat, assigned, notes, resolution, resolved_at, now, grievance_id),
        )
        msg_parts = [f"Status updated to {new_status.replace('_', ' ')}."]
        if payload.category and payload.category != row["category"]:
            msg_parts.append(f"Category reviewed: {new_cat}.")
        if payload.resolution_summary:
            msg_parts.append(payload.resolution_summary)
        conn.execute(
            "INSERT INTO grievance_events (grievance_id, actor_id, actor_name, event_type, message, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (grievance_id, user["id"], user["full_name"], new_status, " ".join(msg_parts), now),
        )
        if row["reporter_user_id"]:
            create_notification(
                conn,
                user_id=row["reporter_user_id"],
                title=f"Grievance Update: {row['complaint_ref']}",
                message=f"Status is now '{new_status.replace('_', ' ')}'. {resolution or ''}".strip(),
                category="grievance",
                severity="low",
                link="/grievances",
            )
        log_audit(conn, actor=user, action="grievance_updated", entity_type="grievance", entity_id=grievance_id, details={"complaint_ref": row["complaint_ref"], "status": new_status, "category": new_cat})
        updated = conn.execute("SELECT * FROM grievances WHERE id = ?", (grievance_id,)).fetchone()
        out = _enrich_grievance(conn, updated, include_private=True)

    await ws_manager.broadcast("grievance_updated", {"id": grievance_id, "complaint_ref": out["complaint_ref"], "status": new_status})
    return out


# ---------------------------------------------------------------------------
# Traffic Police Operations
# ---------------------------------------------------------------------------

@app.get("/api/police/dashboard")
def police_dashboard(user: dict[str, Any] = Depends(require_roles("police", "admin"))):
    with db_session() as conn:
        summary = _compute_analytics_summary(conn)
        recent_audit = conn.execute("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 12").fetchall()
        summary["recent_activity"] = [
            {**dict(a), "details": json.loads(a["details_json"] or "{}")}
            for a in recent_audit
        ]
    return summary


@app.get("/api/police/drivers")
def police_list_drivers(
    status_filter: Optional[str] = Query(None, alias="status"),
    search: Optional[str] = None,
    stand_id: Optional[int] = None,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    clauses: list[str] = []
    params: list[Any] = []
    if status_filter and status_filter != "all":
        clauses.append("d.registration_status = ?")
        params.append(status_filter)
    if stand_id is not None:
        clauses.append("d.home_stand_id = ?")
        params.append(stand_id)
    if search:
        like = f"%{search.strip()}%"
        clauses.append("(u.full_name LIKE ? OR d.driver_code LIKE ? OR v.vehicle_reg_number LIKE ? OR u.email LIKE ?)")
        params.extend([like, like, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        warning_days = get_setting_int(conn, "permit_warning_days", config.DEFAULT_PERMIT_WARNING_DAYS)
        rows = conn.execute(
            f"""
            SELECT d.*, u.full_name, u.email, u.phone,
                   v.id AS vehicle_id, v.vehicle_reg_number, v.vehicle_type, v.fuel_type,
                   v.permit_number, v.permit_expiry, v.insurance_expiry, v.fc_expiry,
                   v.status AS vehicle_status, v.qr_token AS vehicle_qr_token,
                   hs.name AS home_stand_name,
                   (SELECT COUNT(*) FROM trips t WHERE t.driver_id = d.id AND t.status = 'completed') AS trip_count,
                   (SELECT COUNT(*) FROM grievances g WHERE g.driver_id = d.id AND g.status != 'dismissed') AS complaint_count,
                   (SELECT COUNT(*) FROM violations vl WHERE vl.driver_id = d.id) AS violation_count
            FROM drivers d
            JOIN users u ON u.id = d.user_id
            LEFT JOIN vehicles v ON v.driver_id = d.id
            LEFT JOIN auto_stands hs ON hs.id = d.home_stand_id
            {where}
            ORDER BY d.id ASC
            """,
            params,
        ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        item = dict(r)
        item["is_online"] = bool(item["is_online"])
        item["photo_url"] = f"/api/public/driver-photo/{item['driver_code']}"
        p_status, p_days = compute_permit_status(
            item.get("permit_expiry"),
            "suspended" if item["registration_status"] == "suspended" else "active",
            warning_days,
        )
        item["permit_status"] = p_status
        item["permit_days_left"] = p_days
        out.append(item)
    return out


@app.get("/api/police/drivers/{driver_id}")
def police_driver_dossier(
    driver_id: int,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    with db_session() as conn:
        drow = conn.execute(
            """
            SELECT d.*, u.full_name, u.email, u.phone, hs.name AS home_stand_name, cs.name AS current_stand_name
            FROM drivers d
            JOIN users u ON u.id = d.user_id
            LEFT JOIN auto_stands hs ON hs.id = d.home_stand_id
            LEFT JOIN auto_stands cs ON cs.id = d.current_stand_id
            WHERE d.id = ?
            """,
            (driver_id,),
        ).fetchone()
        if not drow:
            raise HTTPException(status_code=404, detail="Driver not found.")
        driver = dict(drow)
        driver["is_online"] = bool(driver["is_online"])
        driver["photo_url"] = f"/api/public/driver-photo/{driver['driver_code']}"
        vrow = conn.execute("SELECT * FROM vehicles WHERE driver_id = ? LIMIT 1", (driver_id,)).fetchone()
        vehicle = dict(vrow) if vrow else None
        permits = conn.execute("SELECT * FROM permits WHERE vehicle_id = ? ORDER BY valid_until DESC", (vehicle["id"],)).fetchall() if vehicle else []
        docs = conn.execute(
            "SELECT id, owner_type, owner_id, doc_type, original_filename, mime_type, size_bytes, verified_status, created_at FROM documents WHERE (owner_type='driver' AND owner_id=?) OR (owner_type='vehicle' AND owner_id=?)",
            (driver_id, vehicle["id"] if vehicle else -1),
        ).fetchall()
        trips = conn.execute(f"{TRIP_SELECT_SQL} WHERE t.driver_id = ? ORDER BY t.id DESC LIMIT 20", (driver_id,)).fetchall()
        inspections = conn.execute("SELECT * FROM inspections WHERE driver_id = ? ORDER BY inspected_at DESC", (driver_id,)).fetchall()
        violations = conn.execute("SELECT * FROM violations WHERE driver_id = ? ORDER BY occurred_at DESC", (driver_id,)).fetchall()
        grievances = conn.execute("SELECT * FROM grievances WHERE driver_id = ? ORDER BY created_at DESC", (driver_id,)).fetchall()
        alerts = get_driver_alerts(conn, driver_id)
    return {
        "driver": driver,
        "vehicle": vehicle,
        "permits": [dict(p) for p in permits],
        "documents": [{**dict(dc), "url": f"/api/documents/{dc['id']}/file"} for dc in docs],
        "trips": [dict(t) for t in trips],
        "inspections": [{**dict(i), "checklist": json.loads(i["checklist_json"] or "{}")} for i in inspections],
        "violations": [dict(v) for v in violations],
        "grievances": [dict(g) for g in grievances],
        "alerts": alerts,
    }


@app.post("/api/police/drivers/{driver_id}/status")
async def police_update_driver_status(
    driver_id: int,
    payload: DriverStatusRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    valid = {"active", "suspended", "expired", "rejected", "pending"}
    if payload.status not in valid:
        raise HTTPException(status_code=400, detail=f"Invalid status. Allowed: {', '.join(sorted(valid))}.")
    now = utc_now_iso()
    with db_session() as conn:
        drv = conn.execute("SELECT * FROM drivers WHERE id = ?", (driver_id,)).fetchone()
        if not drv:
            raise HTTPException(status_code=404, detail="Driver not found.")
        online = drv["is_online"] if payload.status == "active" else 0
        active_since = drv["active_since"] or (date.today().isoformat() if payload.status == "active" else None)
        conn.execute(
            """
            UPDATE drivers
            SET registration_status = ?, is_online = ?, approval_notes = ?,
                approved_by = ?, approved_at = ?, active_since = ?, updated_at = ?
            WHERE id = ?
            """,
            (payload.status, online, payload.notes or "", user["id"], now, active_since, now, driver_id),
        )
        conn.execute(
            "UPDATE vehicles SET status = ?, updated_at = ? WHERE driver_id = ?",
            (payload.status, now, driver_id),
        )
        if payload.status in ("suspended", "expired"):
            conn.execute(
                "UPDATE permits SET status = ?, updated_at = ? WHERE vehicle_id IN (SELECT id FROM vehicles WHERE driver_id = ?)",
                (payload.status, now, driver_id),
            )
        elif payload.status == "active":
            conn.execute(
                "UPDATE permits SET status = 'active', updated_at = ? WHERE vehicle_id IN (SELECT id FROM vehicles WHERE driver_id = ?) AND status = 'suspended'",
                (now, driver_id),
            )
        create_notification(
            conn,
            user_id=drv["user_id"],
            title=f"Registration Status: {payload.status.upper()}",
            message=f"Traffic Police updated your status to {payload.status.upper()}. {payload.notes or ''}".strip(),
            category="registration",
            severity="high" if payload.status in ("suspended", "rejected", "expired") else "low",
            link="/driver",
        )
        log_audit(conn, actor=user, action="driver_status_changed", entity_type="driver", entity_id=driver_id, details={"driver_code": drv["driver_code"], "old_status": drv["registration_status"], "new_status": payload.status, "notes": payload.notes})
    await ws_manager.broadcast("driver_status", {"driver_id": driver_id, "status": payload.status})
    return {"driver_id": driver_id, "status": payload.status, "notes": payload.notes}


@app.post("/api/police/drivers/{driver_id}/renew")
async def police_renew_driver(
    driver_id: int,
    payload: DriverRenewRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    now = utc_now_iso()
    with db_session() as conn:
        drv = conn.execute("SELECT * FROM drivers WHERE id = ?", (driver_id,)).fetchone()
        if not drv:
            raise HTTPException(status_code=404, detail="Driver not found.")
        if payload.license_expiry:
            conn.execute("UPDATE drivers SET license_expiry = ?, updated_at = ? WHERE id = ?", (payload.license_expiry, now, driver_id))
        veh = conn.execute("SELECT * FROM vehicles WHERE driver_id = ? LIMIT 1", (driver_id,)).fetchone()
        if veh:
            p_exp = payload.permit_expiry or veh["permit_expiry"]
            i_exp = payload.insurance_expiry or veh["insurance_expiry"]
            f_exp = payload.fc_expiry or veh["fc_expiry"]
            conn.execute(
                "UPDATE vehicles SET permit_expiry = ?, insurance_expiry = ?, fc_expiry = ?, status = 'active', updated_at = ? WHERE id = ?",
                (p_exp, i_exp, f_exp, now, veh["id"]),
            )
            if payload.permit_expiry:
                conn.execute(
                    "UPDATE permits SET valid_until = ?, status = 'active', remarks = ?, updated_at = ? WHERE vehicle_id = ?",
                    (p_exp, payload.notes or "Renewed by Traffic Police", now, veh["id"]),
                )
        conn.execute(
            "UPDATE drivers SET registration_status = 'active', updated_at = ? WHERE id = ? AND registration_status = 'expired'",
            (now, driver_id),
        )
        conn.execute("UPDATE renewal_requests SET status = 'approved', updated_at = ? WHERE driver_id = ? AND status = 'pending'", (now, driver_id))
        create_notification(
            conn,
            user_id=drv["user_id"],
            title="Documents / Permit Renewed",
            message=f"Traffic Police updated your validity dates. {payload.notes or ''}".strip(),
            category="permit",
            severity="low",
            link="/driver",
        )
        log_audit(conn, actor=user, action="driver_renewed", entity_type="driver", entity_id=driver_id, details=payload.model_dump(exclude_none=True))
    return {"driver_id": driver_id, "status": "renewed"}


@app.get("/api/police/vehicles")
def police_list_vehicles(user: dict[str, Any] = Depends(require_roles("police", "admin"))):
    with db_session() as conn:
        warning_days = get_setting_int(conn, "permit_warning_days", config.DEFAULT_PERMIT_WARNING_DAYS)
        rows = conn.execute(
            """
            SELECT v.*, d.driver_code, u.full_name AS driver_name, d.registration_status AS driver_status
            FROM vehicles v
            LEFT JOIN drivers d ON d.id = v.driver_id
            LEFT JOIN users u ON u.id = d.user_id
            ORDER BY v.id ASC
            """
        ).fetchall()
    out = []
    for r in rows:
        item = dict(r)
        p_status, p_days = compute_permit_status(item.get("permit_expiry"), "suspended" if item["status"] == "suspended" else "active", warning_days)
        item["permit_status"] = p_status
        item["permit_days_left"] = p_days
        item["qr_png_url"] = f"/api/qr/{item['qr_token']}.png"
        out.append(item)
    return out


@app.post("/api/police/vehicles")
def police_create_vehicle(
    payload: VehicleCreateRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    now = utc_now_iso()
    reg = payload.vehicle_reg_number.strip().upper()
    vqr = f"NMA-VEH-{secrets.token_hex(4).upper()}"
    pno = payload.permit_number.strip().upper() or f"SMG-PRM-{secrets.token_hex(3).upper()}"
    with db_session() as conn:
        if conn.execute("SELECT id FROM vehicles WHERE vehicle_reg_number = ?", (reg,)).fetchone():
            raise HTTPException(status_code=409, detail="Vehicle registration number already exists.")
        cur = conn.execute(
            """
            INSERT INTO vehicles (
                driver_id, vehicle_reg_number, vehicle_type, chassis_no, fuel_type,
                seating_capacity, qr_token, permit_number, permit_expiry,
                insurance_expiry, fc_expiry, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.driver_id, reg, payload.vehicle_type, payload.chassis_no,
                payload.fuel_type, payload.seating_capacity, vqr, pno,
                payload.permit_expiry, payload.insurance_expiry, payload.fc_expiry,
                payload.status, now, now,
            ),
        )
        vid = int(cur.lastrowid)
        conn.execute(
            """
            INSERT INTO permits (vehicle_id, permit_number, permit_type, valid_from, valid_until, status, issued_by, remarks, created_at, updated_at)
            VALUES (?, ?, 'Contract Carriage - Auto', ?, ?, 'active', ?, 'Issued directly by Traffic Police', ?, ?)
            """,
            (vid, pno, date.today().isoformat(), payload.permit_expiry, user["id"], now, now),
        )
        log_audit(conn, actor=user, action="vehicle_created", entity_type="vehicle", entity_id=vid, details={"vehicle_reg_number": reg})
        row = conn.execute("SELECT * FROM vehicles WHERE id = ?", (vid,)).fetchone()
    return dict(row)


@app.patch("/api/police/vehicles/{vehicle_id}")
def police_update_vehicle(
    vehicle_id: int,
    payload: VehicleUpdateRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    now = utc_now_iso()
    updates = payload.model_dump(exclude_none=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")
    with db_session() as conn:
        if not conn.execute("SELECT id FROM vehicles WHERE id = ?", (vehicle_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Vehicle not found.")
        cols = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE vehicles SET {cols}, updated_at = ? WHERE id = ?", [*updates.values(), now, vehicle_id])
        log_audit(conn, actor=user, action="vehicle_updated", entity_type="vehicle", entity_id=vehicle_id, details=updates)
        row = conn.execute("SELECT * FROM vehicles WHERE id = ?", (vehicle_id,)).fetchone()
    return dict(row)


@app.get("/api/police/permits")
def police_list_permits(
    status_filter: Optional[str] = Query(None, alias="status"),
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    with db_session() as conn:
        warning_days = get_setting_int(conn, "permit_warning_days", config.DEFAULT_PERMIT_WARNING_DAYS)
        rows = conn.execute(
            """
            SELECT p.*, v.vehicle_reg_number, v.vehicle_type, v.fuel_type,
                   d.id AS driver_id, d.driver_code, u.full_name AS driver_name
            FROM permits p
            JOIN vehicles v ON v.id = p.vehicle_id
            LEFT JOIN drivers d ON d.id = v.driver_id
            LEFT JOIN users u ON u.id = d.user_id
            ORDER BY p.valid_until ASC
            """
        ).fetchall()
    out = []
    for r in rows:
        item = dict(r)
        computed_status, days_left = compute_permit_status(item["valid_until"], item["status"], warning_days)
        item["computed_status"] = computed_status
        item["status"] = computed_status
        item["days_left"] = days_left
        if status_filter and status_filter != "all" and computed_status != status_filter:
            continue
        out.append(item)
    return out


@app.post("/api/police/permits")
def police_issue_permit(
    payload: PermitCreateRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    now = utc_now_iso()
    pno = payload.permit_number.strip().upper()
    with db_session() as conn:
        veh = conn.execute("SELECT id, vehicle_reg_number FROM vehicles WHERE id = ?", (payload.vehicle_id,)).fetchone()
        if not veh:
            raise HTTPException(status_code=404, detail="Vehicle not found.")
        cur = conn.execute(
            """
            INSERT INTO permits (vehicle_id, permit_number, permit_type, valid_from, valid_until, status, issued_by, remarks, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (payload.vehicle_id, pno, payload.permit_type, payload.valid_from, payload.valid_until, payload.status, user["id"], payload.remarks or "", now, now),
        )
        conn.execute(
            "UPDATE vehicles SET permit_number = ?, permit_expiry = ?, status = CASE WHEN ? = 'suspended' THEN 'suspended' ELSE 'active' END, updated_at = ? WHERE id = ?",
            (pno, payload.valid_until, payload.status, now, payload.vehicle_id),
        )
        log_audit(conn, actor=user, action="permit_issued", entity_type="permit", entity_id=cur.lastrowid, details={"permit_number": pno, "vehicle_reg_number": veh["vehicle_reg_number"], "valid_until": payload.valid_until})
        row = conn.execute("SELECT * FROM permits WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


@app.patch("/api/police/permits/{permit_id}")
def police_update_permit(
    permit_id: int,
    payload: PermitUpdateRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    now = utc_now_iso()
    updates = payload.model_dump(exclude_none=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No updates supplied.")
    with db_session() as conn:
        perm = conn.execute("SELECT * FROM permits WHERE id = ?", (permit_id,)).fetchone()
        if not perm:
            raise HTTPException(status_code=404, detail="Permit not found.")
        cols = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE permits SET {cols}, updated_at = ? WHERE id = ?", [*updates.values(), now, permit_id])
        if payload.valid_until:
            conn.execute("UPDATE vehicles SET permit_expiry = ?, updated_at = ? WHERE id = ?", (payload.valid_until, now, perm["vehicle_id"]))
        log_audit(conn, actor=user, action="permit_updated", entity_type="permit", entity_id=permit_id, details=updates)
        row = conn.execute("SELECT * FROM permits WHERE id = ?", (permit_id,)).fetchone()
    return dict(row)


@app.post("/api/police/fares")
async def police_publish_fare_rule(
    payload: FareRuleCreateRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    now = utc_now_iso()
    with db_session() as conn:
        max_v = conn.execute("SELECT COALESCE(MAX(version), 0) FROM fare_rules").fetchone()[0]
        next_v = int(max_v) + 1
        conn.execute("UPDATE fare_rules SET is_active = 0")
        cur = conn.execute(
            """
            INSERT INTO fare_rules (
                version, label, minimum_fare, base_distance_km, per_km_rate,
                night_surcharge_pct, night_start_hour, night_end_hour,
                waiting_per_min, luggage_fee, prepaid_fee, is_active,
                effective_from, notes, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
            """,
            (
                next_v, payload.label, payload.minimum_fare, payload.base_distance_km,
                payload.per_km_rate, payload.night_surcharge_pct, payload.night_start_hour,
                payload.night_end_hour, payload.waiting_per_min, payload.luggage_fee,
                payload.prepaid_fee, date.today().isoformat(), payload.notes or "", user["id"], now,
            ),
        )
        new_rule = dict(conn.execute("SELECT * FROM fare_rules WHERE id = ?", (cur.lastrowid,)).fetchone())
        new_rule["is_active"] = True
        log_audit(conn, actor=user, action="fare_rule_published", entity_type="fare_rule", entity_id=new_rule["id"], details={"version": next_v, "label": payload.label, "minimum_fare": payload.minimum_fare, "per_km_rate": payload.per_km_rate})
        create_notification(
            conn,
            target_role="driver",
            title=f"New Standardized Fare v{next_v}",
            message=f"Minimum ₹{payload.minimum_fare:.0f}, ₹{payload.per_km_rate:.2f}/km now effective.",
            category="fare",
            severity="medium",
            link="/driver",
        )
    await ws_manager.broadcast("fare_updated", {"version": next_v, "label": payload.label, "minimum_fare": payload.minimum_fare, "per_km_rate": payload.per_km_rate})
    return new_rule


@app.get("/api/police/inspections")
def police_list_inspections(user: dict[str, Any] = Depends(require_roles("police", "admin"))):
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT i.*, d.driver_code, u.full_name AS driver_name,
                   v.vehicle_reg_number, ins.full_name AS inspector_name
            FROM inspections i
            JOIN drivers d ON d.id = i.driver_id
            JOIN users u ON u.id = d.user_id
            JOIN vehicles v ON v.id = i.vehicle_id
            LEFT JOIN users ins ON ins.id = i.inspector_id
            ORDER BY i.id DESC LIMIT 100
            """
        ).fetchall()
    return [{**dict(r), "checklist": json.loads(r["checklist_json"] or "{}")} for r in rows]


@app.post("/api/police/inspections")
async def police_record_inspection(
    payload: InspectionCreateRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    if payload.result not in ("pass", "warning", "fail"):
        raise HTTPException(status_code=400, detail="result must be pass, warning, or fail.")
    now = utc_now_iso()
    iref = _gen_ref("SMG-INSP")
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO inspections (inspection_ref, driver_id, vehicle_id, inspector_id, checklist_json, result, remarks, inspected_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (iref, payload.driver_id, payload.vehicle_id, user["id"], json.dumps(payload.checklist), payload.result, payload.remarks or "", now, now),
        )
        iid = int(cur.lastrowid)
        log_audit(conn, actor=user, action="inspection_recorded", entity_type="inspection", entity_id=iref, details={"driver_id": payload.driver_id, "vehicle_id": payload.vehicle_id, "result": payload.result})
        row = conn.execute(
            """
            SELECT i.*, d.driver_code, u.full_name AS driver_name, v.vehicle_reg_number, ins.full_name AS inspector_name
            FROM inspections i
            JOIN drivers d ON d.id = i.driver_id
            JOIN users u ON u.id = d.user_id
            JOIN vehicles v ON v.id = i.vehicle_id
            LEFT JOIN users ins ON ins.id = i.inspector_id
            WHERE i.id = ?
            """,
            (iid,),
        ).fetchone()
        out = {**dict(row), "checklist": json.loads(row["checklist_json"] or "{}")}
    await ws_manager.broadcast("inspection_recorded", {"inspection_ref": iref, "result": payload.result, "vehicle_reg_number": out["vehicle_reg_number"]})
    return out


@app.get("/api/police/violations")
def police_list_violations(
    status_filter: Optional[str] = Query(None, alias="status"),
    violation_type: Optional[str] = None,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    clauses: list[str] = []
    params: list[Any] = []
    if status_filter and status_filter != "all":
        clauses.append("vl.status = ?")
        params.append(status_filter)
    if violation_type and violation_type != "all":
        clauses.append("vl.violation_type = ?")
        params.append(violation_type)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        rows = conn.execute(
            f"""
            SELECT vl.*, d.driver_code, u.full_name AS driver_name, v.vehicle_reg_number,
                   o.full_name AS officer_name,
                   (SELECT COUNT(*) FROM violations v2 WHERE v2.driver_id = vl.driver_id) AS driver_violation_count
            FROM violations vl
            JOIN drivers d ON d.id = vl.driver_id
            JOIN users u ON u.id = d.user_id
            LEFT JOIN vehicles v ON v.id = vl.vehicle_id
            LEFT JOIN users o ON o.id = vl.officer_id
            {where}
            ORDER BY vl.id DESC LIMIT 150
            """,
            params,
        ).fetchall()
    return [dict(r) for r in rows]


@app.post("/api/police/violations")
async def police_record_violation(
    payload: ViolationCreateRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    now = utc_now_iso()
    vref = _gen_ref("SMG-VIO")
    with db_session() as conn:
        veh_id = payload.vehicle_id
        if not veh_id:
            vr = conn.execute("SELECT id FROM vehicles WHERE driver_id = ? LIMIT 1", (payload.driver_id,)).fetchone()
            veh_id = vr["id"] if vr else None
        cur = conn.execute(
            """
            INSERT INTO violations (
                violation_ref, driver_id, vehicle_id, officer_id, violation_type,
                fine_amount, location, description, enforcement_action,
                officer_remarks, status, occurred_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                vref, payload.driver_id, veh_id, user["id"], payload.violation_type,
                payload.fine_amount, payload.location, payload.description,
                payload.enforcement_action, payload.officer_remarks or "",
                payload.status, now, now, now,
            ),
        )
        vid = int(cur.lastrowid)
        drv = conn.execute("SELECT user_id, driver_code FROM drivers WHERE id = ?", (payload.driver_id,)).fetchone()
        if drv:
            create_notification(
                conn,
                user_id=drv["user_id"],
                title=f"Violation Recorded: {vref}",
                message=f"{payload.violation_type} — Fine ₹{payload.fine_amount:.0f}. {payload.enforcement_action}",
                category="violation",
                severity="high",
                link="/driver",
            )
        log_audit(conn, actor=user, action="violation_recorded", entity_type="violation", entity_id=vref, details={"driver_id": payload.driver_id, "violation_type": payload.violation_type, "fine_amount": payload.fine_amount})
        row = conn.execute(
            """
            SELECT vl.*, d.driver_code, u.full_name AS driver_name, v.vehicle_reg_number, o.full_name AS officer_name
            FROM violations vl
            JOIN drivers d ON d.id = vl.driver_id
            JOIN users u ON u.id = d.user_id
            LEFT JOIN vehicles v ON v.id = vl.vehicle_id
            LEFT JOIN users o ON o.id = vl.officer_id
            WHERE vl.id = ?
            """,
            (vid,),
        ).fetchone()
        out = dict(row)
    await ws_manager.broadcast("violation_recorded", {"violation_ref": vref, "violation_type": payload.violation_type, "fine_amount": payload.fine_amount})
    return out


@app.patch("/api/police/violations/{violation_id}")
def police_update_violation(
    violation_id: int,
    payload: ViolationUpdateRequest,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    now = utc_now_iso()
    updates = payload.model_dump(exclude_none=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")
    with db_session() as conn:
        if not conn.execute("SELECT id FROM violations WHERE id = ?", (violation_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Violation not found.")
        cols = ", ".join(f"{k} = ?" for k in updates)
        conn.execute(f"UPDATE violations SET {cols}, updated_at = ? WHERE id = ?", [*updates.values(), now, violation_id])
        log_audit(conn, actor=user, action="violation_updated", entity_type="violation", entity_id=violation_id, details=updates)
        row = conn.execute("SELECT * FROM violations WHERE id = ?", (violation_id,)).fetchone()
    return dict(row)


@app.get("/api/police/reports/summary")
def police_reports_summary(user: dict[str, Any] = Depends(require_roles("police", "admin"))):
    with db_session() as conn:
        return _compute_analytics_summary(conn)


@app.get("/api/police/reports/export.csv")
def police_export_csv(
    type: str = Query("trips"),
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    with db_session() as conn:
        try:
            filename, csv_text = export_csv(conn, type.strip().lower())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    return RawResponse(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/police/reports/export.pdf")
def police_export_pdf(user: dict[str, Any] = Depends(require_roles("police", "admin"))):
    with db_session() as conn:
        summary = _compute_analytics_summary(conn)
    pdf_bytes = generate_police_report_pdf(summary)
    return RawResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="nammaauto_shivamogga_report.pdf"'},
    )


# ---------------------------------------------------------------------------
# Notifications
# ---------------------------------------------------------------------------

@app.get("/api/notifications")
def list_notifications(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        if user["role"] == "admin":
            rows = conn.execute(
                "SELECT * FROM notifications WHERE user_id = ? OR target_role IN ('admin','police') ORDER BY id DESC LIMIT 50",
                (user["id"],),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM notifications WHERE user_id = ? OR target_role = ? ORDER BY id DESC LIMIT 50",
                (user["id"], user["role"]),
            ).fetchall()
    return [{**dict(r), "is_read": bool(r["is_read"])} for r in rows]


@app.post("/api/notifications/{notif_id}/read")
def mark_notification_read(notif_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        conn.execute("UPDATE notifications SET is_read = 1 WHERE id = ?", (notif_id,))
    return {"id": notif_id, "is_read": True}


@app.post("/api/notifications/read-all")
def mark_all_notifications_read(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        if user["role"] == "admin":
            conn.execute(
                "UPDATE notifications SET is_read = 1 WHERE user_id = ? OR target_role IN ('admin','police')",
                (user["id"],),
            )
        else:
            conn.execute(
                "UPDATE notifications SET is_read = 1 WHERE user_id = ? OR target_role = ?",
                (user["id"], user["role"]),
            )
    return {"status": "ok"}


# ---------------------------------------------------------------------------
# Admin Operations
# ---------------------------------------------------------------------------

@app.get("/api/admin/users")
def admin_list_users(user: dict[str, Any] = Depends(require_roles("admin"))):
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM users ORDER BY id ASC").fetchall()
    return [sanitize_user(dict(r)) for r in rows]


@app.patch("/api/admin/users/{target_user_id}")
def admin_update_user(
    target_user_id: int,
    payload: AdminUserUpdateRequest,
    user: dict[str, Any] = Depends(require_roles("admin")),
):
    now = utc_now_iso()
    with db_session() as conn:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (target_user_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="User not found.")
        role = payload.role if payload.role is not None else target["role"]
        if role not in ("passenger", "driver", "police", "admin"):
            raise HTTPException(status_code=400, detail="Invalid role.")
        is_active = int(payload.is_active) if payload.is_active is not None else target["is_active"]
        badge = payload.badge_number if payload.badge_number is not None else target["badge_number"]
        conn.execute(
            "UPDATE users SET role = ?, is_active = ?, badge_number = ?, updated_at = ? WHERE id = ?",
            (role, is_active, badge, now, target_user_id),
        )
        log_audit(conn, actor=user, action="user_updated", entity_type="user", entity_id=target_user_id, details={"role": role, "is_active": bool(is_active)})
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (target_user_id,)).fetchone()
    return sanitize_user(dict(updated))


@app.get("/api/admin/audit-logs")
def admin_audit_logs(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    action: Optional[str] = None,
    search: Optional[str] = None,
    user: dict[str, Any] = Depends(require_roles("police", "admin")),
):
    clauses: list[str] = []
    params: list[Any] = []
    if action:
        clauses.append("action = ?")
        params.append(action)
    if search:
        like = f"%{search.strip()}%"
        clauses.append("(actor_name LIKE ? OR action LIKE ? OR entity_type LIKE ? OR details_json LIKE ?)")
        params.extend([like, like, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db_session() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM audit_logs {where}", params).fetchone()[0]
        rows = conn.execute(
            f"SELECT * FROM audit_logs {where} ORDER BY id DESC LIMIT ? OFFSET ?",
            [*params, limit, offset],
        ).fetchall()
    return {
        "total": int(total),
        "limit": limit,
        "offset": offset,
        "items": [{**dict(r), "details": json.loads(r["details_json"] or "{}")} for r in rows],
    }


@app.get("/api/admin/settings")
def admin_get_settings(user: dict[str, Any] = Depends(require_roles("admin", "police"))):
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM settings ORDER BY key ASC").fetchall()
    return {r["key"]: {"value": r["value"], "description": r["description"], "updated_at": r["updated_at"]} for r in rows}


@app.patch("/api/admin/settings")
def admin_update_settings(
    payload: SettingsUpdateRequest,
    user: dict[str, Any] = Depends(require_roles("admin")),
):
    now = utc_now_iso()
    with db_session() as conn:
        for k, v in payload.settings.items():
            conn.execute(
                """
                INSERT INTO settings (key, value, description, updated_by, updated_at)
                VALUES (?, ?, '', ?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
                """,
                (str(k), str(v), user["id"], now),
            )
        log_audit(conn, actor=user, action="settings_updated", entity_type="settings", entity_id="global", details=payload.settings)
        rows = conn.execute("SELECT * FROM settings ORDER BY key ASC").fetchall()
    return {r["key"]: {"value": r["value"], "description": r["description"], "updated_at": r["updated_at"]} for r in rows}


# ---------------------------------------------------------------------------
# NammaBot AI Assistant — Guided Actions, Simulated Online Payment & Ticket
# ---------------------------------------------------------------------------

class BotMessageRequest(BaseModel):
    message: str = ""


class BotPayAndTicketRequest(BaseModel):
    pickup_name: str
    pickup_lat: float
    pickup_lng: float
    drop_name: str
    drop_lat: float
    drop_lng: float
    stand_id: Optional[int] = None
    wait_minutes: float = 0.0
    luggage_count: int = 0
    is_night: Optional[bool] = None
    payment_method: str = "upi"
    notes: Optional[str] = "Booked via NammaBot Assistant"
    pickup_approach_m: Optional[float] = None
    passenger_lat: Optional[float] = None
    passenger_lng: Optional[float] = None


@app.post("/api/bot/message")
async def bot_message(
    payload: BotMessageRequest,
    user: Optional[dict[str, Any]] = Depends(optional_user),
):
    with db_session() as conn:
        result = handle_bot_message(conn, payload.message, user)
    if result.get("intent") == "fallback" and config.get_gemini_api_key():
        role = user["role"] if user else "guest"
        ai_text = await gemini_answer_fallback(
            payload.message,
            role,
            {"bot_name": "Turbo", "portal": "NammaAuto Shivamogga"},
        )
        if ai_text:
            result["reply"] = ai_text
            result["engine_note"] = "Powered by Google Gemini (fallback Q&A) + NammaAuto live APIs."
            result["powered_by"] = "gemini"
    return result


@app.post("/api/bot/pay-and-ticket")
async def bot_pay_and_ticket(
    payload: BotPayAndTicketRequest,
    user: dict[str, Any] = Depends(require_roles("passenger", "admin", "police")),
):
    """
    Completes a SIMULATED online prepaid payment for the hackathon demo, creates a real
    trip in SQLite with smart driver matching, records audit log + WebSocket broadcast,
    and returns a printable/downloadable Digital Prepaid Ticket + verification QR URL.
    """
    allowed_methods = {"upi", "card", "netbanking", "wallet"}
    pay_method = (payload.payment_method or "upi").strip().lower()
    if pay_method not in allowed_methods:
        raise HTTPException(status_code=400, detail="Unsupported payment method.")

    now = utc_now_iso()
    trip_ref = _gen_ref("SMG-TRIP")
    ticket_code = _gen_ref("TKT-SMG")
    payment_ref = f"{pay_method.upper()}-SMG-{secrets.token_hex(4).upper()}"

    with db_session() as conn:
        calc = calculate_fare(
            conn,
            pickup_lat=payload.pickup_lat,
            pickup_lng=payload.pickup_lng,
            drop_lat=payload.drop_lat,
            drop_lng=payload.drop_lng,
            wait_minutes=payload.wait_minutes,
            luggage_count=payload.luggage_count,
            is_night=payload.is_night,
            pickup_approach_m=payload.pickup_approach_m,
            passenger_lat=payload.passenger_lat,
            passenger_lng=payload.passenger_lng,
        )
        candidates = smart_match_drivers(
            conn,
            payload.pickup_lat,
            payload.pickup_lng,
            require_online=True,
        )
        matched = candidates[0] if candidates else None
        driver_id = matched["driver_id"] if matched else None
        vehicle_id = matched["vehicle_id"] if matched else None
        match_score = matched["score"] if matched else None

        cur = conn.execute(
            """
            INSERT INTO trips (
                trip_ref, passenger_id, driver_id, vehicle_id, stand_id,
                pickup_name, pickup_lat, pickup_lng, drop_name, drop_lat, drop_lng,
                straight_line_km, road_factor, distance_km, est_duration_min,
                fare_rule_id, fare_rule_version, base_fare, extra_distance_km,
                distance_charge, wait_minutes, waiting_charge, luggage_count,
                luggage_charge, prepaid_fee, night_surcharge, is_night,
                estimated_fare, final_fare, over_limit_flag, excess_distance_km,
                over_distance_fine, pickup_approach_m, pickup_convenience_fee,
                passenger_origin_lat, passenger_origin_lng,
                payment_status, payment_method,
                payment_ref, paid_at, ticket_code, status, matching_score,
                notes, requested_at, updated_at
            ) VALUES (
                ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?, ?, ?, ?, ?, ?,
                'paid', ?,
                ?, ?, ?, 'requested', ?,
                ?, ?, ?
            )
            """,
            (
                trip_ref,
                user["id"],
                driver_id,
                vehicle_id,
                payload.stand_id,
                payload.pickup_name,
                payload.pickup_lat,
                payload.pickup_lng,
                payload.drop_name,
                payload.drop_lat,
                payload.drop_lng,
                calc["straight_line_km"],
                calc["road_factor"],
                calc["distance_km"],
                calc["est_duration_min"],
                calc["fare_rule_id"],
                calc["fare_rule_version"],
                calc["base_fare"],
                calc["extra_distance_km"],
                calc["distance_charge"],
                calc["wait_minutes"],
                calc["waiting_charge"],
                calc["luggage_count"],
                calc["luggage_charge"],
                calc["prepaid_fee"],
                calc["night_surcharge"],
                1 if calc["is_night"] else 0,
                calc["total_fare"],
                calc["total_fare"],
                1 if calc["exceeds_max_distance"] else 0,
                calc["excess_distance_km"],
                calc["over_distance_fine"],
                calc["pickup_approach_m"],
                calc["pickup_convenience_fee"],
                payload.passenger_lat,
                payload.passenger_lng,
                pay_method,
                payment_ref,
                now,
                ticket_code,
                match_score,
                payload.notes or "Booked via Turbo Assistant",
                now,
                now,
            ),
        )
        tid = int(cur.lastrowid)
        trip_row = conn.execute(f"{TRIP_SELECT_SQL} WHERE t.id = ?", (tid,)).fetchone()
        trip = _enrich_trip(conn, trip_row)

        if driver_id:
            drv_u = conn.execute("SELECT user_id FROM drivers WHERE id = ?", (driver_id,)).fetchone()
            if drv_u:
                create_notification(
                    conn,
                    user_id=drv_u["user_id"],
                    title=f"Prepaid Ticket {ticket_code}" + (" (OVER 10 KM!)" if calc["exceeds_max_distance"] else ""),
                    message=f"PAID ({pay_method.upper()}) • {payload.pickup_name} → {payload.drop_name} (₹{calc['total_fare']:.0f})",
                    category="trip",
                    severity="high" if calc["exceeds_max_distance"] else "medium",
                    link="/driver/trips",
                )
        if calc["exceeds_max_distance"]:
            create_notification(
                conn,
                target_role="police",
                title=f"Over-Limit Ticket Flagged: {ticket_code}",
                message=f"{payload.pickup_name} → {payload.drop_name} ({calc['distance_km']:.2f} km > {calc['max_distance_km']:.0f} km limit; ₹{calc['over_distance_fine']:.0f} fine applies on completion).",
                category="alert",
                severity="high",
                link="/police/violations",
            )
        create_notification(
            conn,
            user_id=user["id"],
            title=f"Ticket Generated: {ticket_code}",
            message=f"Paid ₹{calc['total_fare']:.2f} (Simulated {pay_method.upper()}). Ref: {payment_ref}",
            category="trip",
            severity="low",
            link="/trips",
        )
        log_audit(
            conn,
            actor=user,
            action="bot_prepaid_ticket_issued",
            entity_type="trip",
            entity_id=tid,
            details={
                "trip_ref": trip_ref,
                "ticket_code": ticket_code,
                "payment_ref": payment_ref,
                "payment_method": pay_method,
                "amount": calc["total_fare"],
                "simulated_payment": True,
            },
        )

    await ws_manager.broadcast(
        "booking_created",
        {
            "trip_id": tid,
            "trip_ref": trip_ref,
            "ticket_code": ticket_code,
            "driver_id": driver_id,
            "status": "requested",
            "payment_status": "paid",
            "pickup_name": payload.pickup_name,
            "drop_name": payload.drop_name,
            "estimated_fare": calc["total_fare"],
        },
    )

    driver_qr = trip.get("driver_qr_token")
    return {
        "trip": trip,
        "ticket": {
            "ticket_code": ticket_code,
            "trip_id": tid,
            "trip_ref": trip_ref,
            "status": "requested",
            "payment_status": "paid",
            "payment_method": pay_method,
            "payment_ref": payment_ref,
            "paid_at": now,
            "simulated_payment_notice": "Simulated online payment for hackathon demo — no real money charged.",
            "passenger_name": trip.get("passenger_name"),
            "pickup_name": trip["pickup_name"],
            "drop_name": trip["drop_name"],
            "distance_km": trip["distance_km"],
            "est_duration_min": trip["est_duration_min"],
            "fare_rule_version": trip["fare_rule_version"],
            "base_fare": trip["base_fare"],
            "extra_distance_km": trip["extra_distance_km"],
            "distance_charge": trip["distance_charge"],
            "waiting_charge": trip["waiting_charge"],
            "luggage_charge": trip["luggage_charge"],
            "prepaid_fee": trip["prepaid_fee"],
            "night_surcharge": trip["night_surcharge"],
            "total_fare": trip["final_fare"],
            "over_limit_flag": bool(trip.get("over_limit_flag")),
            "excess_distance_km": trip.get("excess_distance_km", 0.0),
            "over_distance_fine": trip.get("over_distance_fine", 0.0),
            "max_distance_km": calc["max_distance_km"],
            "limit_warning": calc["limit_warning"],
            "driver_name": trip.get("driver_name"),
            "driver_code": trip.get("driver_code"),
            "vehicle_reg_number": trip.get("vehicle_reg_number"),
            "vehicle_type": trip.get("vehicle_type"),
            "driver_qr_token": driver_qr,
            "qr_image_url": f"/api/qr/{driver_qr}.png" if driver_qr else None,
            "verify_url": f"/verify/{driver_qr}" if driver_qr else "/verify",
            "receipt_pdf_url": f"/api/trips/{tid}/receipt.pdf",
        },
    }


# Mount Legally Defensible e-Challan, Integrations & DB Hardening Routers BEFORE SPA catch-all
app.include_router(challans_router)
app.include_router(integrations_router)
app.include_router(db_admin_router)


# ---------------------------------------------------------------------------
# Live Auto-Rickshaw & Active Trip Tracking (Traffic Police Portal)
# ---------------------------------------------------------------------------

class DriverLocationUpdateRequest(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    driver_id: Optional[int] = None


@app.post("/api/driver/location")
async def update_driver_location(
    payload: DriverLocationUpdateRequest,
    user: dict[str, Any] = Depends(require_roles("driver", "admin")),
):
    now = utc_now_iso()
    with db_session() as conn:
        if user["role"] == "driver":
            drv = conn.execute("SELECT * FROM drivers WHERE user_id = ?", (user["id"],)).fetchone()
        elif payload.driver_id:
            drv = conn.execute("SELECT * FROM drivers WHERE id = ?", (payload.driver_id,)).fetchone()
        else:
            raise HTTPException(status_code=400, detail="driver_id required for admin updates.")
        if not drv:
            raise HTTPException(status_code=404, detail="Driver profile not found.")
        conn.execute(
            "UPDATE drivers SET current_lat = ?, current_lng = ?, updated_at = ? WHERE id = ?",
            (payload.lat, payload.lng, now, drv["id"]),
        )
        evt_payload = {
            "driver_id": drv["id"],
            "driver_code": drv["driver_code"],
            "lat": payload.lat,
            "lng": payload.lng,
            "updated_at": now,
        }
    await ws_manager.broadcast("driver_location_updated", evt_payload)
    return {"ok": True, **evt_payload}


@app.get("/api/police/live-tracking")
def police_live_tracking(user: dict[str, Any] = Depends(require_roles("police", "admin"))):
    """
    Officer-only live tracking feed showing every online auto-rickshaw on board
    together with active trips of every registered customer.
    """
    active_statuses = ("requested", "accepted", "arrived", "in_progress")
    with db_session() as conn:
        warning_days = get_setting_int(conn, "permit_warning_days", config.DEFAULT_PERMIT_WARNING_DAYS)
        online_rows = conn.execute(
            """
            SELECT
                d.id AS driver_id, d.driver_code, d.qr_token, d.registration_status,
                d.is_online, d.current_lat, d.current_lng, d.rating_avg, d.updated_at,
                u.full_name AS driver_name, u.phone AS driver_phone,
                v.id AS vehicle_id, v.vehicle_reg_number, v.vehicle_type, v.status AS vehicle_status,
                p.valid_until AS permit_expiry, p.status AS permit_stored_status,
                s.id AS stand_id, s.name AS stand_name, s.area AS stand_area,
                s.lat AS stand_lat, s.lng AS stand_lng
            FROM drivers d
            JOIN users u ON u.id = d.user_id
            LEFT JOIN vehicles v ON v.driver_id = d.id
            LEFT JOIN permits p ON p.vehicle_id = v.id
            LEFT JOIN auto_stands s ON s.id = COALESCE(d.current_stand_id, d.home_stand_id)
            WHERE d.is_online = 1
            ORDER BY d.id ASC
            """
        ).fetchall()

        active_trip_rows = conn.execute(
            f"""
            {TRIP_SELECT_SQL}
            WHERE t.status IN (?, ?, ?, ?)
            ORDER BY t.updated_at DESC, t.id DESC
            """,
            active_statuses,
        ).fetchall()
        active_trips = [_enrich_trip(conn, r) for r in active_trip_rows]

        # Also pull recent completed trips for quick registered customer history context
        trip_by_driver: dict[int, dict[str, Any]] = {}
        for t in active_trips:
            did = t.get("driver_id")
            if did and did not in trip_by_driver:
                trip_by_driver[int(did)] = t

        online_autos: list[dict[str, Any]] = []
        on_trip_count = 0
        for row in online_rows:
            d = dict(row)
            lat = d.get("current_lat") if d.get("current_lat") is not None else d.get("stand_lat")
            lng = d.get("current_lng") if d.get("current_lng") is not None else d.get("stand_lng")
            if lat is None or lng is None:
                lat, lng = 13.9299, 75.5681
            p_status, p_days = compute_permit_status(
                d.get("permit_expiry"),
                "suspended" if d.get("registration_status") == "suspended" else (d.get("permit_stored_status") or "active"),
                warning_days,
            )
            cur_trip = trip_by_driver.get(int(d["driver_id"]))
            if cur_trip:
                on_trip_count += 1
            online_autos.append(
                {
                    "driver_id": d["driver_id"],
                    "driver_code": d["driver_code"],
                    "driver_name": d["driver_name"],
                    "driver_phone": d["driver_phone"],
                    "qr_token": d["qr_token"],
                    "photo_url": f"/api/public/driver-photo/{d['driver_code']}",
                    "registration_status": d["registration_status"],
                    "rating_avg": round(float(d.get("rating_avg") or 4.5), 1),
                    "vehicle_id": d.get("vehicle_id"),
                    "vehicle_reg_number": d.get("vehicle_reg_number"),
                    "vehicle_type": d.get("vehicle_type") or "Auto Rickshaw",
                    "permit_status": p_status,
                    "permit_expiry": d.get("permit_expiry"),
                    "permit_days_left": p_days,
                    "stand_name": d.get("stand_name") or "Shivamogga Central",
                    "stand_area": d.get("stand_area") or "Shivamogga",
                    "lat": round(float(lat), 6),
                    "lng": round(float(lng), 6),
                    "telemetry_source": "simulated_demo_gps" if d.get("current_lat") is not None else "stand_anchor",
                    "on_trip": bool(cur_trip),
                    "active_trip": (
                        {
                            "id": cur_trip["id"],
                            "trip_ref": cur_trip["trip_ref"],
                            "status": cur_trip["status"],
                            "passenger_id": cur_trip["passenger_id"],
                            "passenger_name": cur_trip.get("passenger_name") or "Registered Citizen",
                            "passenger_phone": cur_trip.get("passenger_phone") or "",
                            "pickup_name": cur_trip["pickup_name"],
                            "pickup_lat": cur_trip["pickup_lat"],
                            "pickup_lng": cur_trip["pickup_lng"],
                            "drop_name": cur_trip["drop_name"],
                            "drop_lat": cur_trip["drop_lat"],
                            "drop_lng": cur_trip["drop_lng"],
                            "distance_km": cur_trip["distance_km"],
                            "final_fare": cur_trip["final_fare"],
                            "pickup_approach_m": cur_trip.get("pickup_approach_m", 0),
                            "pickup_convenience_fee": cur_trip.get("pickup_convenience_fee", 0),
                            "over_limit_flag": cur_trip.get("over_limit_flag", False),
                            "requested_at": cur_trip["requested_at"],
                        }
                        if cur_trip
                        else None
                    ),
                    "updated_at": d["updated_at"],
                }
            )

        awaiting_trips = [t for t in active_trips if not t.get("driver_id")]
        return {
            "summary": {
                "total_online_drivers": len(online_autos),
                "on_trip_drivers": on_trip_count,
                "idle_drivers": len(online_autos) - on_trip_count,
                "active_trips": len(active_trips),
                "awaiting_driver_trips": len(awaiting_trips),
            },
            "online_autos": online_autos,
            "active_trips": active_trips,
            "checked_at": utc_now_iso(),
            "telemetry_note": "Simulated demo GPS positions anchored around Shivamogga stands until live mobile GPS apps push /api/driver/location.",
        }

# ---------------------------------------------------------------------------
# WebSocket Real-time Channel
# ---------------------------------------------------------------------------

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        await websocket.send_text(
            json.dumps(
                {"type": "connected", "payload": {"message": "NammaAuto Shivamogga live stream connected"}, "ts": utc_now_iso()}
            )
        )
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text(json.dumps({"type": "pong", "ts": utc_now_iso()}))
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket)
    except Exception:
        await ws_manager.disconnect(websocket)


# ---------------------------------------------------------------------------
# Frontend SPA Static Serving (when built in frontend/dist)
# ---------------------------------------------------------------------------

if (config.FRONTEND_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(config.FRONTEND_DIST_DIR / "assets")), name="assets")


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    if full_path.startswith("api/") or full_path == "api" or full_path == "ws":
        raise HTTPException(status_code=404, detail="API endpoint not found.")
    dist_dir = config.FRONTEND_DIST_DIR
    index_file = dist_dir / "index.html"
    if dist_dir.exists() and full_path:
        candidate = (dist_dir / full_path).resolve()
        try:
            candidate.relative_to(dist_dir.resolve())
            if candidate.is_file():
                return FileResponse(str(candidate))
        except ValueError:
            pass
    if index_file.exists():
        return FileResponse(str(index_file))
    return JSONResponse(
        {
            "app": config.APP_NAME,
            "status": "backend_running",
            "docs_url": "/docs",
            "note": "Frontend dist not built yet. Run `npm run build` in frontend/ or start Vite dev server.",
        }
    )
