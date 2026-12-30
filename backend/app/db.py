from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Generator, Optional

from app import config


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def get_connection() -> sqlite3.Connection:
    config.ensure_directories()
    conn = sqlite3.connect(str(config.DB_PATH), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 10000;")
    conn.execute("PRAGMA temp_store = MEMORY;")
    conn.execute("PRAGMA cache_size = -16000;")
    conn.execute("PRAGMA trusted_schema = OFF;")
    return conn


@contextmanager
def db_session() -> Generator[sqlite3.Connection, None, None]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    phone TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('passenger','driver','police','admin')),
    badge_number TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auto_stands (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    area TEXT NOT NULL,
    address TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    capacity INTEGER NOT NULL DEFAULT 15,
    is_prepaid INTEGER NOT NULL DEFAULT 1,
    operating_hours TEXT NOT NULL DEFAULT '05:00 - 23:00',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS landmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    area TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    category TEXT NOT NULL DEFAULT 'landmark',
    is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS drivers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    driver_code TEXT NOT NULL UNIQUE,
    qr_token TEXT NOT NULL UNIQUE,
    address TEXT NOT NULL DEFAULT '',
    license_number TEXT NOT NULL UNIQUE,
    license_expiry TEXT NOT NULL,
    emergency_contact TEXT NOT NULL DEFAULT '',
    home_stand_id INTEGER REFERENCES auto_stands(id) ON DELETE SET NULL,
    current_stand_id INTEGER REFERENCES auto_stands(id) ON DELETE SET NULL,
    current_lat REAL,
    current_lng REAL,
    registration_status TEXT NOT NULL DEFAULT 'pending'
        CHECK(registration_status IN ('pending','active','suspended','expired','rejected')),
    is_online INTEGER NOT NULL DEFAULT 0,
    photo_filename TEXT,
    rating_avg REAL NOT NULL DEFAULT 4.5,
    rating_count INTEGER NOT NULL DEFAULT 0,
    approval_notes TEXT,
    approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    approved_at TEXT,
    active_since TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
    vehicle_reg_number TEXT NOT NULL UNIQUE,
    vehicle_type TEXT NOT NULL DEFAULT 'Auto Rickshaw',
    chassis_no TEXT NOT NULL DEFAULT '',
    fuel_type TEXT NOT NULL DEFAULT 'LPG',
    seating_capacity INTEGER NOT NULL DEFAULT 3,
    qr_token TEXT NOT NULL UNIQUE,
    permit_number TEXT NOT NULL DEFAULT '',
    permit_expiry TEXT NOT NULL,
    insurance_expiry TEXT NOT NULL,
    fc_expiry TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending','active','suspended','expired','rejected')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS permits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    permit_number TEXT NOT NULL UNIQUE,
    permit_type TEXT NOT NULL DEFAULT 'Contract Carriage - Auto',
    valid_from TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active','expiring_soon','expired','suspended')),
    issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    remarks TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_type TEXT NOT NULL CHECK(owner_type IN ('driver','vehicle','grievance')),
    owner_id INTEGER NOT NULL,
    doc_type TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    stored_filename TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    verified_status TEXT NOT NULL DEFAULT 'pending'
        CHECK(verified_status IN ('pending','verified','rejected')),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fare_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version INTEGER NOT NULL UNIQUE,
    label TEXT NOT NULL,
    minimum_fare REAL NOT NULL,
    base_distance_km REAL NOT NULL,
    per_km_rate REAL NOT NULL,
    night_surcharge_pct REAL NOT NULL DEFAULT 50.0,
    night_start_hour INTEGER NOT NULL DEFAULT 22,
    night_end_hour INTEGER NOT NULL DEFAULT 5,
    waiting_per_min REAL NOT NULL DEFAULT 1.5,
    luggage_fee REAL NOT NULL DEFAULT 10.0,
    prepaid_fee REAL NOT NULL DEFAULT 5.0,
    is_active INTEGER NOT NULL DEFAULT 0,
    effective_from TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_ref TEXT NOT NULL UNIQUE,
    passenger_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
    vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    stand_id INTEGER REFERENCES auto_stands(id) ON DELETE SET NULL,
    pickup_name TEXT NOT NULL,
    pickup_lat REAL NOT NULL,
    pickup_lng REAL NOT NULL,
    drop_name TEXT NOT NULL,
    drop_lat REAL NOT NULL,
    drop_lng REAL NOT NULL,
    straight_line_km REAL NOT NULL,
    road_factor REAL NOT NULL,
    distance_km REAL NOT NULL,
    est_duration_min INTEGER NOT NULL,
    fare_rule_id INTEGER REFERENCES fare_rules(id) ON DELETE SET NULL,
    fare_rule_version INTEGER NOT NULL,
    base_fare REAL NOT NULL,
    extra_distance_km REAL NOT NULL DEFAULT 0,
    distance_charge REAL NOT NULL DEFAULT 0,
    wait_minutes REAL NOT NULL DEFAULT 0,
    waiting_charge REAL NOT NULL DEFAULT 0,
    luggage_count INTEGER NOT NULL DEFAULT 0,
    luggage_charge REAL NOT NULL DEFAULT 0,
    prepaid_fee REAL NOT NULL DEFAULT 0,
    night_surcharge REAL NOT NULL DEFAULT 0,
    is_night INTEGER NOT NULL DEFAULT 0,
    estimated_fare REAL NOT NULL,
    final_fare REAL NOT NULL,
    payment_status TEXT NOT NULL DEFAULT 'pending',
    payment_method TEXT,
    payment_ref TEXT,
    paid_at TEXT,
    ticket_code TEXT,
    over_limit_flag INTEGER NOT NULL DEFAULT 0,
    excess_distance_km REAL NOT NULL DEFAULT 0,
    over_distance_fine REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'requested'
        CHECK(status IN ('requested','accepted','arrived','in_progress','completed','cancelled','rejected')),
    matching_score REAL,
    rejected_driver_ids TEXT NOT NULL DEFAULT '[]',
    cancel_reason TEXT,
    notes TEXT NOT NULL DEFAULT '',
    requested_at TEXT NOT NULL,
    accepted_at TEXT,
    started_at TEXT,
    completed_at TEXT,
    cancelled_at TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id INTEGER NOT NULL UNIQUE REFERENCES trips(id) ON DELETE CASCADE,
    passenger_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
    comment TEXT NOT NULL DEFAULT '',
    fare_paid REAL,
    overcharged_flag INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inspections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inspection_ref TEXT NOT NULL UNIQUE,
    driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    inspector_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    checklist_json TEXT NOT NULL,
    result TEXT NOT NULL CHECK(result IN ('pass','warning','fail')),
    remarks TEXT NOT NULL DEFAULT '',
    inspected_at TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS violations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    violation_ref TEXT NOT NULL UNIQUE,
    driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    officer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    violation_type TEXT NOT NULL,
    fine_amount REAL NOT NULL DEFAULT 0,
    location TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    enforcement_action TEXT NOT NULL DEFAULT 'Challan Issued',
    officer_remarks TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open'
        CHECK(status IN ('open','paid','contested','resolved','dismissed')),
    occurred_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS grievances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    complaint_ref TEXT NOT NULL UNIQUE,
    trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL,
    driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
    vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    driver_code_ref TEXT,
    vehicle_reg_ref TEXT,
    reporter_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reporter_name TEXT NOT NULL DEFAULT 'Anonymous Citizen',
    reporter_phone TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL CHECK(category IN ('overcharging','refusal_of_service','misconduct','unsafe_driving','permit_mismatch','suspicious_activity','other')),
    ai_suggested_category TEXT,
    ai_confidence REAL,
    ai_keywords_json TEXT NOT NULL DEFAULT '[]',
    severity TEXT NOT NULL DEFAULT 'medium' CHECK(severity IN ('low','medium','high','critical')),
    description TEXT NOT NULL,
    charged_amount REAL,
    expected_amount REAL,
    incident_location TEXT NOT NULL DEFAULT '',
    evidence_type TEXT,
    status TEXT NOT NULL DEFAULT 'submitted'
        CHECK(status IN ('submitted','acknowledged','under_investigation','resolved','dismissed')),
    assigned_officer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    officer_notes TEXT NOT NULL DEFAULT '',
    resolution_summary TEXT NOT NULL DEFAULT '',
    repeat_alert_flag INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS grievance_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    grievance_id INTEGER NOT NULL REFERENCES grievances(id) ON DELETE CASCADE,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL DEFAULT 'System',
    event_type TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    target_role TEXT,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'info',
    severity TEXT NOT NULL DEFAULT 'low',
    link TEXT,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL DEFAULT 'System',
    actor_role TEXT NOT NULL DEFAULT 'system',
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details_json TEXT NOT NULL DEFAULT '{}',
    ip_address TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS operational_issues (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    stand_id INTEGER REFERENCES auto_stands(id) ON DELETE SET NULL,
    issue_type TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','acknowledged','resolved')),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS renewal_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    driver_id INTEGER NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mv_act_sections (
    code TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    default_fine REAL NOT NULL DEFAULT 0,
    is_compoundable INTEGER NOT NULL DEFAULT 1,
    source_note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS challans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    challan_number TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending_officer_review'
        CHECK(status IN ('detected','pending_officer_review','officer_rejected','issued','contested','under_hearing','referred_to_court','paid_compounded','cancelled_after_hearing')),
    source_type TEXT NOT NULL
        CHECK(source_type IN ('anpr_cctv','red_light_cam','speed_cam','helmet_ai','auto_distance_monitor','field_officer')),
    device_id TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    incident_at TEXT NOT NULL,
    vehicle_reg_number TEXT NOT NULL,
    driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
    vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL,
    owner_name TEXT NOT NULL DEFAULT 'Registered Owner (Unverified)',
    driver_liability_note TEXT NOT NULL DEFAULT 'Do not assume registered owner was driving; verify under MV Act Sec. 133 notice if contested.',
    mv_section TEXT NOT NULL REFERENCES mv_act_sections(code),
    offence_title TEXT NOT NULL,
    statutory_fine_amount REAL NOT NULL DEFAULT 0,
    ai_confidence REAL,
    ai_flags_json TEXT NOT NULL DEFAULT '[]',
    evidence_filename TEXT,
    evidence_sha256 TEXT,
    evidence_mime TEXT,
    evidence_size_bytes INTEGER,
    evidence_uploaded_at TEXT,
    bsa_sec63_metadata_json TEXT NOT NULL DEFAULT '{}',
    reviewed_by_officer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_by_name TEXT,
    reviewed_by_badge TEXT,
    reviewed_at TEXT,
    officer_decision_reason TEXT NOT NULL DEFAULT '',
    notice_served_at TEXT,
    notice_channel TEXT,
    notice_proof_ref TEXT,
    dispute_deadline TEXT,
    payment_status TEXT NOT NULL DEFAULT 'unpaid',
    payment_method TEXT,
    payment_ref TEXT,
    paid_at TEXT,
    court_ref TEXT,
    court_notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS challan_evidence_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    challan_id INTEGER NOT NULL REFERENCES challans(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL DEFAULT 'System',
    actor_role TEXT NOT NULL DEFAULT 'system',
    sha256_checked TEXT,
    integrity_ok INTEGER,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS challan_disputes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dispute_ref TEXT NOT NULL UNIQUE,
    challan_id INTEGER NOT NULL REFERENCES challans(id) ON DELETE CASCADE,
    reason_type TEXT NOT NULL
        CHECK(reason_type IN ('wrong_plate','insufficient_evidence','different_driver','no_notice','incorrect_penalty','duplicate_error','other')),
    statement TEXT NOT NULL,
    supporting_filename TEXT,
    supporting_sha256 TEXT,
    reporter_name TEXT NOT NULL DEFAULT 'Citizen',
    reporter_phone TEXT NOT NULL DEFAULT '',
    submitted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'submitted'
        CHECK(status IN ('submitted','under_review','hearing_scheduled','upheld_cancelled','rejected')),
    hearing_date TEXT,
    authority_remarks TEXT NOT NULL DEFAULT '',
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS legal_clearance_items (
    key TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending_legal_approval',
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_drivers_status ON drivers(registration_status);
CREATE INDEX IF NOT EXISTS idx_drivers_qr ON drivers(qr_token);
CREATE INDEX IF NOT EXISTS idx_vehicles_qr ON vehicles(qr_token);
CREATE INDEX IF NOT EXISTS idx_vehicles_driver ON vehicles(driver_id);
CREATE INDEX IF NOT EXISTS idx_permits_vehicle ON permits(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_permits_valid_until ON permits(valid_until);
CREATE INDEX IF NOT EXISTS idx_trips_passenger ON trips(passenger_id);
CREATE INDEX IF NOT EXISTS idx_trips_driver ON trips(driver_id);
CREATE INDEX IF NOT EXISTS idx_trips_status ON trips(status);
CREATE INDEX IF NOT EXISTS idx_grievances_status ON grievances(status);
CREATE INDEX IF NOT EXISTS idx_grievances_driver ON grievances(driver_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_role ON notifications(target_role);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_type, owner_id);
CREATE INDEX IF NOT EXISTS idx_challans_status ON challans(status);
CREATE INDEX IF NOT EXISTS idx_challans_reg ON challans(vehicle_reg_number);
CREATE INDEX IF NOT EXISTS idx_challans_mv ON challans(mv_section);
CREATE INDEX IF NOT EXISTS idx_challan_logs_cid ON challan_evidence_logs(challan_id);
CREATE INDEX IF NOT EXISTS idx_challan_disputes_cid ON challan_disputes(challan_id);
"""


def init_db() -> None:
    with db_session() as conn:
        conn.executescript(SCHEMA_SQL)
        # Safe idempotent migration for prepaid payment & ticket columns on existing DBs
        existing_trip_cols = {
            r["name"] for r in conn.execute("PRAGMA table_info(trips)").fetchall()
        }
        for col_name, col_def in [
            ("payment_status", "TEXT NOT NULL DEFAULT 'pending'"),
            ("payment_method", "TEXT"),
            ("payment_ref", "TEXT"),
            ("paid_at", "TEXT"),
            ("ticket_code", "TEXT"),
            ("over_limit_flag", "INTEGER NOT NULL DEFAULT 0"),
            ("excess_distance_km", "REAL NOT NULL DEFAULT 0"),
            ("over_distance_fine", "REAL NOT NULL DEFAULT 0"),
            ("pickup_approach_m", "REAL NOT NULL DEFAULT 0"),
            ("pickup_convenience_fee", "REAL NOT NULL DEFAULT 0"),
            ("passenger_origin_lat", "REAL"),
            ("passenger_origin_lng", "REAL"),
        ]:
            if col_name not in existing_trip_cols:
                conn.execute(f"ALTER TABLE trips ADD COLUMN {col_name} {col_def}")
        now = utc_now_iso()
        default_settings = [
            (
                "road_tortuosity_factor",
                str(config.DEFAULT_ROAD_FACTOR),
                "Multiplier applied to Haversine straight-line distance to estimate Shivamogga road distance.",
            ),
            (
                "avg_speed_kmph",
                str(config.DEFAULT_AVG_SPEED_KMPH),
                "Average urban auto-rickshaw speed (km/h) used for duration estimation.",
            ),
            (
                "repeat_complaint_threshold",
                str(config.DEFAULT_REPEAT_COMPLAINT_THRESHOLD),
                "Number of complaints against a driver/vehicle that triggers repeat-offender alerts.",
            ),
            (
                "permit_warning_days",
                str(config.DEFAULT_PERMIT_WARNING_DAYS),
                "Days before permit/licence/insurance/FC expiry to surface expiring_soon alerts.",
            ),
            (
                "max_auto_distance_km",
                str(config.DEFAULT_MAX_AUTO_DISTANCE_KM),
                "Maximum authorized single-trip distance (km) for auto-rickshaws in Shivamogga.",
            ),
            (
                "over_distance_fine_amount",
                str(config.DEFAULT_OVER_DISTANCE_FINE_AMOUNT),
                "Traffic Police fine (INR) automatically flagged/recorded when an auto exceeds the max distance limit.",
            ),
            (
                "pickup_free_distance_m",
                str(config.DEFAULT_PICKUP_FREE_DISTANCE_M),
                "Free distance (meters) from passenger to exact pickup point before approach convenience fee applies.",
            ),
            (
                "pickup_fee_step_m",
                str(config.DEFAULT_PICKUP_FEE_STEP_M),
                "Distance slab (meters) for each tiered pickup convenience fee step (e.g. every 250 m).",
            ),
            (
                "pickup_fee_per_step",
                str(config.DEFAULT_PICKUP_FEE_PER_STEP),
                "Convenience fee (INR) charged per pickup approach slab (e.g. ₹5 per 250 m beyond free zone).",
            ),
            (
                "pickup_fee_max",
                str(config.DEFAULT_PICKUP_FEE_MAX),
                "Maximum cap (INR) for pickup approach convenience fee.",
            ),
            (
                "portal_title",
                "NammaAuto Shivamogga",
                "Public display title for the prepaid auto and passenger safety portal.",
            ),
            (
                "demo_notice",
                "Sample demonstration dataset for Shivamogga Traffic Police Hackathon (PS 6).",
                "Notice shown on verification and landing screens.",
            ),
        ]
        for key, value, desc in default_settings:
            conn.execute(
                """
                INSERT OR IGNORE INTO settings (key, value, description, updated_at)
                VALUES (?, ?, ?, ?)
                """,
                (key, value, desc, now),
            )
        # Idempotent backfill for existing seeded trips exceeding the max distance limit
        max_km = get_setting_float(conn, "max_auto_distance_km", config.DEFAULT_MAX_AUTO_DISTANCE_KM)
        fine_amt = get_setting_float(conn, "over_distance_fine_amount", config.DEFAULT_OVER_DISTANCE_FINE_AMOUNT)
        conn.execute(
            """
            UPDATE trips
            SET over_limit_flag = 1,
                excess_distance_km = ROUND(distance_km - ?, 2),
                over_distance_fine = ?
            WHERE distance_km > ? AND over_limit_flag = 0
            """,
            (max_km, fine_amt, max_km),
        )

        # Performance composite indexes for hottest queries
        composite_indexes = [
            "CREATE INDEX IF NOT EXISTS idx_trips_status_req ON trips(status, requested_at)",
            "CREATE INDEX IF NOT EXISTS idx_trips_over_limit ON trips(over_limit_flag)",
            "CREATE INDEX IF NOT EXISTS idx_challans_status_created ON challans(status, created_at)",
            "CREATE INDEX IF NOT EXISTS idx_challans_reg_num ON challans(vehicle_reg_number)",
            "CREATE INDEX IF NOT EXISTS idx_ev_logs_challan_created ON challan_evidence_logs(challan_id, created_at)",
            "CREATE INDEX IF NOT EXISTS idx_grievances_status_created ON grievances(status, created_at)",
            "CREATE INDEX IF NOT EXISTS idx_violations_driver_status ON violations(driver_id, status)",
            "CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read)",
        ]
        for idx_sql in composite_indexes:
            conn.execute(idx_sql)

        # Real DB-level immutability triggers (append-only audit & evidence custody logs)
        immutability_triggers = [
            """
            CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
            BEFORE UPDATE ON audit_logs
            BEGIN
                SELECT RAISE(ABORT, 'audit_logs is append-only and cannot be modified');
            END;
            """,
            """
            CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
            BEFORE DELETE ON audit_logs
            BEGIN
                SELECT RAISE(ABORT, 'audit_logs is append-only and cannot be deleted');
            END;
            """,
            """
            CREATE TRIGGER IF NOT EXISTS trg_evidence_logs_no_update
            BEFORE UPDATE ON challan_evidence_logs
            BEGIN
                SELECT RAISE(ABORT, 'challan_evidence_logs is append-only and cannot be modified');
            END;
            """,
            """
            CREATE TRIGGER IF NOT EXISTS trg_evidence_logs_no_delete
            BEFORE DELETE ON challan_evidence_logs
            BEGIN
                SELECT RAISE(ABORT, 'challan_evidence_logs is append-only and cannot be deleted');
            END;
            """,
        ]
        for trg_sql in immutability_triggers:
            conn.execute(trg_sql)


def get_setting(conn: sqlite3.Connection, key: str, default: str = "") -> str:
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return str(row["value"]) if row else default


def get_setting_float(conn: sqlite3.Connection, key: str, default: float) -> float:
    raw = get_setting(conn, key, str(default))
    try:
        return float(raw)
    except (TypeError, ValueError):
        return default


def get_setting_int(conn: sqlite3.Connection, key: str, default: int) -> int:
    raw = get_setting(conn, key, str(default))
    try:
        return int(float(raw))
    except (TypeError, ValueError):
        return default


def log_audit(
    conn: sqlite3.Connection,
    *,
    actor: Optional[dict[str, Any]],
    action: str,
    entity_type: str,
    entity_id: Any = None,
    details: Optional[dict[str, Any]] = None,
    ip_address: Optional[str] = None,
) -> int:
    actor_id = actor["id"] if actor else None
    actor_name = actor["full_name"] if actor else "System"
    actor_role = actor["role"] if actor else "system"
    cur = conn.execute(
        """
        INSERT INTO audit_logs
            (actor_id, actor_name, actor_role, action, entity_type, entity_id, details_json, ip_address, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            actor_id,
            actor_name,
            actor_role,
            action,
            entity_type,
            str(entity_id) if entity_id is not None else None,
            json.dumps(details or {}, default=str),
            ip_address,
            utc_now_iso(),
        ),
    )
    return int(cur.lastrowid)


def create_notification(
    conn: sqlite3.Connection,
    *,
    title: str,
    message: str,
    user_id: Optional[int] = None,
    target_role: Optional[str] = None,
    category: str = "info",
    severity: str = "low",
    link: Optional[str] = None,
) -> dict[str, Any]:
    now = utc_now_iso()
    cur = conn.execute(
        """
        INSERT INTO notifications
            (user_id, target_role, title, message, category, severity, link, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
        """,
        (user_id, target_role, title, message, category, severity, link, now),
    )
    return {
        "id": int(cur.lastrowid),
        "user_id": user_id,
        "target_role": target_role,
        "title": title,
        "message": message,
        "category": category,
        "severity": severity,
        "link": link,
        "is_read": False,
        "created_at": now,
    }


def row_to_dict(row: Optional[sqlite3.Row]) -> Optional[dict[str, Any]]:
    if row is None:
        return None
    return dict(row)
