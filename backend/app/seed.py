from __future__ import annotations

import json
import sqlite3
from datetime import date, datetime, timedelta, timezone

from app.db import create_notification, db_session, log_audit, utc_now_iso
from app.security import hash_password
from app.services import (
    calculate_fare,
    classify_complaint,
    ensure_sample_driver_avatar,
)


def _date_offset(days: int) -> str:
    return (date.today() + timedelta(days=days)).isoformat()


def _ts_offset(hours: float = 0.0, days: float = 0.0) -> str:
    dt = datetime.now(timezone.utc) - timedelta(days=days, hours=hours)
    return dt.replace(microsecond=0).isoformat()


def seed_database() -> None:
    """Idempotent seed of realistic Shivamogga Traffic Police demo dataset (zero real PII)."""
    with db_session() as conn:
        existing = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
        if existing > 0:
            # Ensure avatars exist even if DB already seeded
            _ensure_demo_avatars()
            return

        now = utc_now_iso()
        demo_pw_hash = hash_password("Demo@1234")

        # 1. Users (exact contract emails & roles)
        users_spec = [
            ("Ananya Rao", "passenger@shivamogga.demo", "9845011101", "passenger", None),
            ("Ramesh Gowda", "driver1@shivamogga.demo", "9845022201", "driver", None),
            ("Suresh Naik", "driver2@shivamogga.demo", "9845022202", "driver", None),
            ("Mahesh Shetty", "driver3@shivamogga.demo", "9845022203", "driver", None),
            ("Kiran Kumar", "driver4@shivamogga.demo", "9845022204", "driver", None),
            ("Prakash Hegde", "driver5@shivamogga.demo", "9845022205", "driver", None),
            ("PSI Raghavendra M", "police@shivamogga.demo", "9845033301", "police", "SMG-TP-104"),
            ("ACP Kavitha Bhat", "admin@shivamogga.demo", "9845044401", "admin", "SMG-ADM-01"),
            ("Karthik Shenoy", "passenger2@shivamogga.demo", "9845011102", "passenger", None),
        ]
        user_ids: dict[str, int] = {}
        for name, email, phone, role, badge in users_spec:
            cur = conn.execute(
                """
                INSERT INTO users (full_name, email, phone, password_hash, role, badge_number, is_active, is_demo, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?)
                """,
                (name, email, phone, demo_pw_hash, role, badge, now, now),
            )
            user_ids[email] = int(cur.lastrowid)

        police_actor = {"id": user_ids["police@shivamogga.demo"], "full_name": "PSI Raghavendra M", "role": "police"}
        admin_actor = {"id": user_ids["admin@shivamogga.demo"], "full_name": "ACP Kavitha Bhat", "role": "admin"}

        # 2. 12 Real Shivamogga Authorized Auto Stands
        stands_spec = [
            ("SMG-ST-01", "City Bus Stand (KSRTC)", "Gandhi Bazaar", "Private & KSRTC Bus Stand Main Gate, Shivamogga", 13.9325, 75.5681, 35, 1, "05:00 - 23:30"),
            ("SMG-ST-02", "Shivamogga Railway Station", "Station Road", "Opp. Town Railway Station Main Entrance, Shivamogga", 13.9316, 75.5768, 30, 1, "00:00 - 23:59"),
            ("SMG-ST-03", "Kuvempu University Gate", "Shankaraghatta", "Main Arch Gate, Jnana Sahyadri Campus, Shankaraghatta", 13.7336, 75.6305, 22, 1, "06:00 - 21:30"),
            ("SMG-ST-04", "McGann Teaching Hospital", "Sagar Road", "Main Casualty & OPD Gate, McGann Hospital, Shivamogga", 13.9348, 75.5653, 24, 1, "00:00 - 23:59"),
            ("SMG-ST-05", "Gopi Circle", "Durgigudi", "Gopi Circle Central Junction, B.H. Road, Shivamogga", 13.9293, 75.5679, 18, 1, "06:00 - 22:30"),
            ("SMG-ST-06", "Sahyadri College Gate", "Vidyanagar", "B.H. Road, Sahyadri Science & Commerce College, Shivamogga", 13.9259, 75.5784, 16, 1, "06:30 - 20:30"),
            ("SMG-ST-07", "JNNCE Campus Stand", "Navule", "Savalanga Road, JNN College of Engineering Main Gate", 13.9675, 75.5788, 18, 1, "06:30 - 21:00"),
            ("SMG-ST-08", "Durgigudi Market", "Durgigudi", "Near Durgigudi Main Road & Shopping Complex", 13.9310, 75.5612, 14, 0, "06:00 - 22:00"),
            ("SMG-ST-09", "Shivamogga Airport (Kuvempu)", "Sogane", "Kuvempu Airport Arrival Forecourt, Sogane, Shivamogga", 13.8617, 75.5919, 25, 1, "06:00 - 22:00"),
            ("SMG-ST-10", "Bhadravathi Bus Stand", "Bhadravathi", "KSRTC Bus Stand Auto Bay, Bhadravathi", 13.8409, 75.7048, 28, 1, "05:30 - 22:30"),
            ("SMG-ST-11", "Vinobhanagar Circle", "Vinobhanagar", "Main Circle, 100 Feet Road, Vinobhanagar, Shivamogga", 13.9494, 75.5567, 15, 0, "06:00 - 22:00"),
            ("SMG-ST-12", "Gopalagowda Extension", "Gopalagowda", "Near Shivamogga District Court & Commercial Hub", 13.9412, 75.5458, 16, 0, "06:30 - 22:00"),
        ]
        stand_ids: dict[str, int] = {}
        for code, name, area, addr, lat, lng, cap, prepaid, hrs in stands_spec:
            cur = conn.execute(
                """
                INSERT INTO auto_stands (code, name, area, address, lat, lng, capacity, is_prepaid, operating_hours, is_active, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                """,
                (code, name, area, addr, lat, lng, cap, prepaid, hrs, now),
            )
            stand_ids[code] = int(cur.lastrowid)

        # 3. 10 Popular Shivamogga Landmarks
        landmarks_spec = [
            ("City Bus Stand", "Gandhi Bazaar", 13.9325, 75.5681, "transit"),
            ("Kuvempu University Shankaraghatta", "Shankaraghatta", 13.7336, 75.6305, "education"),
            ("Shivamogga Town Railway Station", "Station Road", 13.9316, 75.5768, "transit"),
            ("McGann Hospital", "Sagar Road", 13.9348, 75.5653, "healthcare"),
            ("Sahyadri College", "Vidyanagar", 13.9259, 75.5784, "education"),
            ("Gopi Circle", "Durgigudi", 13.9293, 75.5679, "junction"),
            ("Durgigudi", "Durgigudi", 13.9310, 75.5612, "market"),
            ("JNNCE Engineering College", "Navule", 13.9675, 75.5788, "education"),
            ("Kuvempu Airport Sogane", "Sogane", 13.8617, 75.5919, "transit"),
            ("Bhadravathi Bus Stand", "Bhadravathi", 13.8409, 75.7048, "transit"),
        ]
        for name, area, lat, lng, cat in landmarks_spec:
            conn.execute(
                """
                INSERT INTO landmarks (name, area, lat, lng, category, is_active)
                VALUES (?, ?, ?, ?, ?, 1)
                """,
                (name, area, lat, lng, cat),
            )

        # 4. Drivers & Vehicles (exact contract demo states)
        drivers_spec = [
            {
                "email": "driver1@shivamogga.demo",
                "code": "SMG-DR-001",
                "qr": "NMA-DRV-4821-ACT",
                "v_qr": "NMA-VEH-4821-ACT",
                "address": "14, Gandhi Bazaar Main Road, Shivamogga",
                "lic": "KA14-2021-004821",
                "lic_exp": _date_offset(540),
                "emerg": "9845099001",
                "stand": "SMG-ST-01",
                "lat": 13.9327,
                "lng": 75.5684,
                "status": "active",
                "online": 1,
                "photo": "driver1_ramesh.png",
                "rating": 4.8,
                "rcount": 24,
                "veh": "KA-14-A-4821",
                "vtype": "Bajaj RE Compact",
                "chassis": "MD2A4821SMG001",
                "fuel": "LPG",
                "p_no": "SMG-PRM-2025-4821",
                "p_exp": _date_offset(290),
                "ins_exp": _date_offset(210),
                "fc_exp": _date_offset(320),
                "active_since": "2023-03-14",
                "notes": "Verified documents and digital fare meter calibration OK.",
                "accent": "#059669",
                "badge": "ACTIVE DEMO",
            },
            {
                "email": "driver2@shivamogga.demo",
                "code": "SMG-DR-002",
                "qr": "NMA-DRV-2190-ACT",
                "v_qr": "NMA-VEH-2190-ACT",
                "address": "28, Tilak Nagar, Shivamogga",
                "lic": "KA14-2020-002190",
                "lic_exp": _date_offset(410),
                "emerg": "9845099002",
                "stand": "SMG-ST-02",
                "lat": 13.9319,
                "lng": 75.5764,
                "status": "active",
                "online": 1,
                "photo": "driver2_suresh.png",
                "rating": 4.6,
                "rcount": 18,
                "veh": "KA-14-B-2190",
                "vtype": "Piaggio Ape City",
                "chassis": "MD2B2190SMG002",
                "fuel": "CNG",
                "p_no": "SMG-PRM-2025-2190",
                "p_exp": _date_offset(180),
                "ins_exp": _date_offset(145),
                "fc_exp": _date_offset(260),
                "active_since": "2022-11-05",
                "notes": "Clean compliance record, railway station prepaid bay.",
                "accent": "#059669",
                "badge": "ACTIVE DEMO",
            },
            {
                "email": "driver3@shivamogga.demo",
                "code": "SMG-DR-003",
                "qr": "NMA-DRV-7732-EXP",
                "v_qr": "NMA-VEH-7732-EXP",
                "address": "9, Shankaraghatta Main Road, Bhadravathi Taluk",
                "lic": "KA14-2019-007732",
                "lic_exp": _date_offset(24),
                "emerg": "9845099003",
                "stand": "SMG-ST-03",
                "lat": 13.7339,
                "lng": 75.6309,
                "status": "active",
                "online": 0,
                "photo": "driver3_mahesh.png",
                "rating": 4.3,
                "rcount": 11,
                "veh": "KA-14-C-7732",
                "vtype": "Bajaj RE Compact",
                "chassis": "MD2C7732SMG003",
                "fuel": "LPG",
                "p_no": "SMG-PRM-2024-7732",
                "p_exp": _date_offset(12),
                "ins_exp": _date_offset(19),
                "fc_exp": _date_offset(85),
                "active_since": "2021-08-20",
                "notes": "Permit & licence renewal reminder dispatched (demo expiring soon).",
                "accent": "#f59e0b",
                "badge": "EXPIRING SOON",
            },
            {
                "email": "driver4@shivamogga.demo",
                "code": "SMG-DR-004",
                "qr": "NMA-DRV-9045-SUS",
                "v_qr": "NMA-VEH-9045-SUS",
                "address": "56, Old Mandi Road, Shivamogga",
                "lic": "KA14-2018-009045",
                "lic_exp": _date_offset(-15),
                "emerg": "9845099004",
                "stand": "SMG-ST-05",
                "lat": 13.9293,
                "lng": 75.5679,
                "status": "suspended",
                "online": 0,
                "photo": "driver4_kiran.png",
                "rating": 2.9,
                "rcount": 9,
                "veh": "KA-14-D-9045",
                "vtype": "TVS King Deluxe",
                "chassis": "MD2D9045SMG004",
                "fuel": "Petrol",
                "p_no": "SMG-PRM-2023-9045",
                "p_exp": _date_offset(-20),
                "ins_exp": _date_offset(-10),
                "fc_exp": _date_offset(40),
                "active_since": "2020-02-11",
                "notes": "SUSPENDED (DEMO): Multiple verified overcharging and refusal complaints.",
                "accent": "#dc2626",
                "badge": "SUSPENDED DEMO",
            },
            {
                "email": "driver5@shivamogga.demo",
                "code": "SMG-DR-005",
                "qr": "NMA-DRV-3318-PND",
                "v_qr": "NMA-VEH-3318-PND",
                "address": "7, Vinobhanagar 2nd Cross, Shivamogga",
                "lic": "KA14-2025-003318",
                "lic_exp": _date_offset(980),
                "emerg": "9845099005",
                "stand": "SMG-ST-11",
                "lat": 13.9494,
                "lng": 75.5567,
                "status": "pending",
                "online": 0,
                "photo": "driver5_prakash.png",
                "rating": 4.5,
                "rcount": 0,
                "veh": "KA-14-E-3318",
                "vtype": "Mahindra Treo Auto",
                "chassis": "MD2E3318SMG005",
                "fuel": "Electric",
                "p_no": "SMG-PRM-2026-3318",
                "p_exp": _date_offset(365),
                "ins_exp": _date_offset(340),
                "fc_exp": _date_offset(700),
                "active_since": None,
                "notes": "Awaiting Traffic Police physical meter & document inspection.",
                "accent": "#64748b",
                "badge": "PENDING REVIEW",
            },
        ]

        driver_ids: dict[str, int] = {}
        vehicle_ids: dict[str, int] = {}
        for d in drivers_spec:
            u_id = user_ids[d["email"]]
            s_id = stand_ids[d["stand"]]
            cur = conn.execute(
                """
                INSERT INTO drivers (
                    user_id, driver_code, qr_token, address, license_number, license_expiry,
                    emergency_contact, home_stand_id, current_stand_id, current_lat, current_lng,
                    registration_status, is_online, photo_filename, rating_avg, rating_count,
                    approval_notes, approved_by, approved_at, active_since, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    u_id,
                    d["code"],
                    d["qr"],
                    d["address"],
                    d["lic"],
                    d["lic_exp"],
                    d["emerg"],
                    s_id,
                    s_id,
                    d["lat"],
                    d["lng"],
                    d["status"],
                    d["online"],
                    d["photo"],
                    d["rating"],
                    d["rcount"],
                    d["notes"],
                    police_actor["id"] if d["status"] in ("active", "suspended") else None,
                    _ts_offset(days=30) if d["status"] in ("active", "suspended") else None,
                    d["active_since"],
                    _ts_offset(days=60),
                    now,
                ),
            )
            drv_id = int(cur.lastrowid)
            driver_ids[d["code"]] = drv_id

            v_cur = conn.execute(
                """
                INSERT INTO vehicles (
                    driver_id, vehicle_reg_number, vehicle_type, chassis_no, fuel_type,
                    seating_capacity, qr_token, permit_number, permit_expiry,
                    insurance_expiry, fc_expiry, status, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 3, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    drv_id,
                    d["veh"],
                    d["vtype"],
                    d["chassis"],
                    d["fuel"],
                    d["v_qr"],
                    d["p_no"],
                    d["p_exp"],
                    d["ins_exp"],
                    d["fc_exp"],
                    d["status"],
                    _ts_offset(days=60),
                    now,
                ),
            )
            veh_id = int(v_cur.lastrowid)
            vehicle_ids[d["code"]] = veh_id

            p_status = "active"
            if d["status"] == "suspended":
                p_status = "suspended"
            elif d["code"] == "SMG-DR-003":
                p_status = "expiring_soon"
            conn.execute(
                """
                INSERT INTO permits (
                    vehicle_id, permit_number, permit_type, valid_from, valid_until,
                    status, issued_by, remarks, created_at, updated_at
                ) VALUES (?, ?, 'Contract Carriage - Auto', ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    veh_id,
                    d["p_no"],
                    _date_offset(-300),
                    d["p_exp"],
                    p_status,
                    police_actor["id"],
                    d["notes"],
                    _ts_offset(days=60),
                    now,
                ),
            )

        _ensure_demo_avatars()

        # 5. Standardized Fare Rules (2 historical + 1 active)
        conn.execute(
            """
            INSERT INTO fare_rules (
                version, label, minimum_fare, base_distance_km, per_km_rate,
                night_surcharge_pct, night_start_hour, night_end_hour,
                waiting_per_min, luggage_fee, prepaid_fee, is_active,
                effective_from, notes, created_by, created_at
            ) VALUES (1, '2024 Base Tariff', 25.0, 1.5, 13.0, 50.0, 22, 5, 1.0, 5.0, 5.0, 0, '2024-01-01', 'Initial digital prepaid tariff schedule.', ?, ?)
            """,
            (admin_actor["id"], _ts_offset(days=360)),
        )
        conn.execute(
            """
            INSERT INTO fare_rules (
                version, label, minimum_fare, base_distance_km, per_km_rate,
                night_surcharge_pct, night_start_hour, night_end_hour,
                waiting_per_min, luggage_fee, prepaid_fee, is_active,
                effective_from, notes, created_by, created_at
            ) VALUES (2, '2025 Fuel Revision', 30.0, 1.5, 14.5, 50.0, 22, 5, 1.25, 8.0, 5.0, 0, '2025-04-01', 'LPG/CNG price adjustment ratified by District Transport Authority.', ?, ?)
            """,
            (admin_actor["id"], _ts_offset(days=180)),
        )
        conn.execute(
            """
            INSERT INTO fare_rules (
                version, label, minimum_fare, base_distance_km, per_km_rate,
                night_surcharge_pct, night_start_hour, night_end_hour,
                waiting_per_min, luggage_fee, prepaid_fee, is_active,
                effective_from, notes, created_by, created_at
            ) VALUES (3, '2026 Standardized Prepaid Tariff', 35.0, 1.5, 16.0, 50.0, 22, 5, 1.5, 10.0, 5.0, 1, '2026-01-01', 'Active Shivamogga Traffic Police prepaid standardized fare schedule.', ?, ?)
            """,
            (police_actor["id"], _ts_offset(days=45)),
        )

        # 6. 15 Realistic Completed / Active / Requested Trips
        p1 = user_ids["passenger@shivamogga.demo"]
        p2 = user_ids["passenger2@shivamogga.demo"]
        trips_spec = [
            # Showcase route: City Bus Stand -> Kuvempu University
            ("SMG-TRIP-2601", p1, "SMG-DR-001", "SMG-ST-01", "City Bus Stand (KSRTC)", 13.9325, 75.5681, "Kuvempu University Gate", 13.7336, 75.6305, 0, 1, False, "completed", 5.5),
            ("SMG-TRIP-2602", p2, "SMG-DR-002", "SMG-ST-02", "Shivamogga Railway Station", 13.9316, 75.5768, "McGann Teaching Hospital", 13.9348, 75.5653, 0, 0, False, "completed", 5.0),
            ("SMG-TRIP-2603", p1, "SMG-DR-001", "SMG-ST-01", "City Bus Stand (KSRTC)", 13.9325, 75.5681, "Sahyadri College Gate", 13.9259, 75.5784, 2, 0, False, "completed", 4.5),
            ("SMG-TRIP-2604", p2, "SMG-DR-002", "SMG-ST-02", "Shivamogga Railway Station", 13.9316, 75.5768, "JNNCE Campus Stand", 13.9675, 75.5788, 0, 1, False, "completed", 4.2),
            ("SMG-TRIP-2605", p1, "SMG-DR-003", "SMG-ST-03", "Kuvempu University Gate", 13.7336, 75.6305, "Bhadravathi Bus Stand", 13.8409, 75.7048, 0, 0, False, "completed", 3.8),
            ("SMG-TRIP-2606", p2, "SMG-DR-001", "SMG-ST-09", "Shivamogga Airport (Kuvempu)", 13.8617, 75.5919, "City Bus Stand (KSRTC)", 13.9325, 75.5681, 5, 2, True, "completed", 3.4),
            ("SMG-TRIP-2607", p1, "SMG-DR-002", "SMG-ST-05", "Gopi Circle", 13.9293, 75.5679, "Vinobhanagar Circle", 13.9494, 75.5567, 0, 0, False, "completed", 3.1),
            ("SMG-TRIP-2608", p2, "SMG-DR-004", "SMG-ST-05", "Gopi Circle", 13.9293, 75.5679, "Durgigudi Market", 13.9310, 75.5612, 0, 0, False, "completed", 2.8),
            ("SMG-TRIP-2609", p1, "SMG-DR-001", "SMG-ST-04", "McGann Teaching Hospital", 13.9348, 75.5653, "Gopalagowda Extension", 13.9412, 75.5458, 3, 0, False, "completed", 2.4),
            ("SMG-TRIP-2610", p2, "SMG-DR-002", "SMG-ST-01", "City Bus Stand (KSRTC)", 13.9325, 75.5681, "Shivamogga Airport (Kuvempu)", 13.8617, 75.5919, 0, 1, False, "completed", 1.9),
            ("SMG-TRIP-2611", p1, "SMG-DR-003", "SMG-ST-10", "Bhadravathi Bus Stand", 13.8409, 75.7048, "Kuvempu University Gate", 13.7336, 75.6305, 0, 0, False, "completed", 1.5),
            ("SMG-TRIP-2612", p2, "SMG-DR-004", "SMG-ST-02", "Shivamogga Railway Station", 13.9316, 75.5768, "Sahyadri College Gate", 13.9259, 75.5784, 0, 0, True, "completed", 1.2),
            ("SMG-TRIP-2613", p1, "SMG-DR-001", "SMG-ST-01", "City Bus Stand (KSRTC)", 13.9325, 75.5681, "Gopi Circle", 13.9293, 75.5679, 0, 0, False, "in_progress", 0.03),
            ("SMG-TRIP-2614", p2, "SMG-DR-002", "SMG-ST-02", "Shivamogga Railway Station", 13.9316, 75.5768, "McGann Teaching Hospital", 13.9348, 75.5653, 0, 0, False, "accepted", 0.01),
            ("SMG-TRIP-2615", p1, "SMG-DR-001", "SMG-ST-01", "City Bus Stand (KSRTC)", 13.9325, 75.5681, "Kuvempu University Gate", 13.7336, 75.6305, 0, 1, False, "requested", 0.005),
        ]

        trip_ids: dict[str, int] = {}
        for ref, pid, dcode, scode, pname, plat, plng, dname, dlat, dlng, wmin, lug, night, status, days_ago in trips_spec:
            calc = calculate_fare(
                conn,
                pickup_lat=plat,
                pickup_lng=plng,
                drop_lat=dlat,
                drop_lng=dlng,
                wait_minutes=wmin,
                luggage_count=lug,
                is_night=night,
            )
            req_ts = _ts_offset(days=days_ago)
            acc_ts = _ts_offset(days=max(0.0, days_ago - 0.002)) if status in ("accepted", "in_progress", "completed") else None
            str_ts = _ts_offset(days=max(0.0, days_ago - 0.005)) if status in ("in_progress", "completed") else None
            cmp_ts = _ts_offset(days=max(0.0, days_ago - 0.02)) if status == "completed" else None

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
                    over_distance_fine, status, matching_score,
                    requested_at, accepted_at, started_at, completed_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ref,
                    pid,
                    driver_ids[dcode],
                    vehicle_ids[dcode],
                    stand_ids[scode],
                    pname,
                    plat,
                    plng,
                    dname,
                    dlat,
                    dlng,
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
                    status,
                    84.5 if dcode == "SMG-DR-001" else 76.0,
                    req_ts,
                    acc_ts,
                    str_ts,
                    cmp_ts,
                    now,
                ),
            )
            trip_ids[ref] = int(cur.lastrowid)

        # Sample feedback for completed trips
        feedback_spec = [
            ("SMG-TRIP-2601", p1, "SMG-DR-001", 5, "Smooth ride to Kuvempu University, exact prepaid fare charged.", 470, 0),
            ("SMG-TRIP-2602", p2, "SMG-DR-002", 5, "Polite driver, QR matched perfectly at Railway Station.", 65, 0),
            ("SMG-TRIP-2603", p1, "SMG-DR-001", 4, "Clean auto and quick pickup.", 45, 0),
            ("SMG-TRIP-2606", p2, "SMG-DR-001", 5, "Safe night drop from airport to City Bus Stand.", 295, 0),
            ("SMG-TRIP-2608", p2, "SMG-DR-004", 2, "Demanded extra fare beyond standardized rate card.", 100, 1),
        ]
        for tref, pid, dcode, rating, comment, paid, flag in feedback_spec:
            conn.execute(
                """
                INSERT INTO feedback (trip_id, passenger_id, driver_id, rating, comment, fare_paid, overcharged_flag, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (trip_ids[tref], pid, driver_ids[dcode], rating, comment, paid, flag, _ts_offset(days=1)),
            )

        # 7. 6 Digital Inspections
        inspections_spec = [
            ("SMG-INSP-101", "SMG-DR-001", {"meter_ok": True, "docs_ok": True, "qr_visible": True, "uniform_ok": True, "vehicle_condition_ok": True, "fare_chart_displayed": True}, "pass", "All 6 checkpoints compliant at City Bus Stand.", 18),
            ("SMG-INSP-102", "SMG-DR-002", {"meter_ok": True, "docs_ok": True, "qr_visible": True, "uniform_ok": True, "vehicle_condition_ok": True, "fare_chart_displayed": True}, "pass", "Verified railway station prepaid bay auto.", 15),
            ("SMG-INSP-103", "SMG-DR-003", {"meter_ok": True, "docs_ok": False, "qr_visible": True, "uniform_ok": True, "vehicle_condition_ok": True, "fare_chart_displayed": True}, "warning", "Permit & insurance expiring within 30 days. Renewal advised.", 10),
            ("SMG-INSP-104", "SMG-DR-004", {"meter_ok": False, "docs_ok": False, "qr_visible": False, "uniform_ok": False, "vehicle_condition_ok": True, "fare_chart_displayed": False}, "fail", "Meter tampered, QR sticker missing, expired permit.", 6),
            ("SMG-INSP-105", "SMG-DR-001", {"meter_ok": True, "docs_ok": True, "qr_visible": True, "uniform_ok": True, "vehicle_condition_ok": True, "fare_chart_displayed": True}, "pass", "Random safety check at Gopi Circle — passed.", 4),
            ("SMG-INSP-106", "SMG-DR-005", {"meter_ok": True, "docs_ok": True, "qr_visible": False, "uniform_ok": True, "vehicle_condition_ok": True, "fare_chart_displayed": True}, "warning", "Pending final approval & QR sticker placement.", 1),
        ]
        for iref, dcode, checklist, res, remarks, dago in inspections_spec:
            ts = _ts_offset(days=dago)
            conn.execute(
                """
                INSERT INTO inspections (inspection_ref, driver_id, vehicle_id, inspector_id, checklist_json, result, remarks, inspected_at, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (iref, driver_ids[dcode], vehicle_ids[dcode], police_actor["id"], json.dumps(checklist), res, remarks, ts, ts),
            )

        # 8. 5 Violations
        violations_spec = [
            ("SMG-VIO-201", "SMG-DR-004", "Overcharging", 1000.0, "Gopi Circle", "Charged ₹120 instead of ₹40 prepaid tariff.", "Challan Issued & Warning", "Repeat fare complaint confirmed.", "open", 9),
            ("SMG-VIO-202", "SMG-DR-004", "Expired Permit Operation", 2000.0, "Durgigudi Market", "Operating auto with expired contract carriage permit.", "Vehicle Temporarily Suspended", "Suspended pending renewal clearance.", "open", 6),
            ("SMG-VIO-203", "SMG-DR-004", "Missing QR Display", 500.0, "Shivamogga Railway Station", "Removed NammaAuto QR sticker from interior dashboard.", "Challan Issued", "Directed to re-affix police-issued QR.", "open", 3),
            ("SMG-VIO-204", "SMG-DR-003", "Incomplete Fare Chart", 300.0, "Kuvempu University Gate", "Faded fare chart sticker on rear passenger panel.", "Advisory Challan", "Driver paid fine and promised replacement.", "paid", 12),
            ("SMG-VIO-205", "SMG-DR-002", "No-Parking Bay Wait", 200.0, "McGann Teaching Hospital", "Parked briefly outside designated auto bay.", "Spot Fine", "Cleared immediately.", "resolved", 20),
        ]
        for vref, dcode, vtype, fine, loc, desc, action, remarks, status, dago in violations_spec:
            ts = _ts_offset(days=dago)
            conn.execute(
                """
                INSERT INTO violations (
                    violation_ref, driver_id, vehicle_id, officer_id, violation_type,
                    fine_amount, location, description, enforcement_action,
                    officer_remarks, status, occurred_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    vref, driver_ids[dcode], vehicle_ids[dcode], police_actor["id"],
                    vtype, fine, loc, desc, action, remarks, status, ts, ts, ts,
                ),
            )

        # 9. 7 Grievances (3 on driver4/KA-14-D-9045 so repeat offender alerts fire!)
        grievances_spec = [
            ("SMG-CMP-301", "SMG-TRIP-2608", "SMG-DR-004", "KA-14-D-9045", p2, "Karthik Shenoy", "9845011102", "Driver demanded extra fare and refused to turn on meter near Gopi Circle.", 120.0, 45.0, "Gopi Circle", "under_investigation", 1, 7),
            ("SMG-CMP-302", "SMG-TRIP-2612", "SMG-DR-004", "KA-14-D-9045", p1, "Ananya Rao", "9845011101", "Rude behaviour and shouted abusive words when asked about the standardized fare chart.", 95.0, 60.0, "Railway Station", "acknowledged", 1, 4),
            ("SMG-CMP-303", None, "SMG-DR-004", "KA-14-D-9045", None, "Demo Commuter", "9845055001", "QR code sticker was torn off and driver photo did not match expired permit.", None, None, "Durgigudi", "submitted", 1, 2),
            ("SMG-CMP-304", "SMG-TRIP-2605", "SMG-DR-003", "KA-14-C-7732", p1, "Ananya Rao", "9845011101", "Refused short distance drop from university gate to hostel block citing low fare.", None, None, "Kuvempu University Gate", "resolved", 0, 11),
            ("SMG-CMP-305", None, "SMG-DR-002", "KA-14-B-2190", None, "Student Commuter", "9845055002", "Slightly fast driving and overtaking near Sahyadri College signal.", None, None, "Sahyadri College", "resolved", 0, 16),
            ("SMG-CMP-306", None, "SMG-DR-001", "KA-14-A-4821", p2, "Karthik Shenoy", "9845011102", "Driver forgot to return ₹10 luggage change; later returned via UPI after call.", 55.0, 45.0, "City Bus Stand", "resolved", 0, 21),
            ("SMG-CMP-307", None, None, "KA-14-X-0000", None, "Anonymous Citizen", "", "Unregistered auto took suspicious detour near isolated road at night without meter.", None, None, "Sogane Road", "under_investigation", 0, 1),
        ]

        for cref, tref, dcode, vreg, ruid, rname, rphone, desc, charged, expected, loc, status, repeat_flag, dago in grievances_spec:
            cls = classify_complaint(desc)
            ts = _ts_offset(days=dago)
            resolved_ts = _ts_offset(days=max(0, dago - 1)) if status == "resolved" else None
            cur = conn.execute(
                """
                INSERT INTO grievances (
                    complaint_ref, trip_id, driver_id, vehicle_id, driver_code_ref, vehicle_reg_ref,
                    reporter_user_id, reporter_name, reporter_phone, category,
                    ai_suggested_category, ai_confidence, ai_keywords_json, severity,
                    description, charged_amount, expected_amount, incident_location,
                    status, assigned_officer_id, officer_notes, resolution_summary,
                    repeat_alert_flag, created_at, updated_at, resolved_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cref,
                    trip_ids.get(tref) if tref else None,
                    driver_ids.get(dcode) if dcode else None,
                    vehicle_ids.get(dcode) if dcode else None,
                    dcode,
                    vreg,
                    ruid,
                    rname,
                    rphone,
                    cls["category"],
                    cls["category"],
                    cls["confidence"],
                    json.dumps(cls["matched_keywords"]),
                    cls["severity"],
                    desc,
                    charged,
                    expected,
                    loc,
                    status,
                    police_actor["id"] if status != "submitted" else None,
                    "Under Traffic Police review." if status == "under_investigation" else "",
                    "Counselled driver and closed with warning." if status == "resolved" else "",
                    repeat_flag,
                    ts,
                    now,
                    resolved_ts,
                ),
            )
            gid = int(cur.lastrowid)
            conn.execute(
                """
                INSERT INTO grievance_events (grievance_id, actor_id, actor_name, event_type, message, created_at)
                VALUES (?, ?, ?, 'submitted', ?, ?)
                """,
                (gid, ruid, rname, f"Complaint filed. AI-assisted suggestion: {cls['category']} ({int(cls['confidence']*100)}%).", ts),
            )
            if status in ("acknowledged", "under_investigation", "resolved"):
                conn.execute(
                    """
                    INSERT INTO grievance_events (grievance_id, actor_id, actor_name, event_type, message, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        gid,
                        police_actor["id"],
                        police_actor["full_name"],
                        status,
                        f"Status updated to {status.replace('_', ' ')} by Traffic Police.",
                        resolved_ts or now,
                    ),
                )

        # 10. Notifications
        create_notification(
            conn,
            target_role="police",
            title="Repeat Offender Alert: KA-14-D-9045",
            message="Driver Kiran Kumar (SMG-DR-004) has 3 recorded complaints. Suspension is currently active.",
            category="alert",
            severity="critical",
            link="/police/grievances",
        )
        create_notification(
            conn,
            target_role="police",
            title="Permit Expiring Soon: KA-14-C-7732",
            message="Mahesh Shetty (SMG-DR-003) permit expires in 12 days. Renewal follow-up required.",
            category="permit",
            severity="high",
            link="/police/permits",
        )
        create_notification(
            conn,
            target_role="police",
            title="Pending Driver Approval: KA-14-E-3318",
            message="Prakash Hegde submitted registration for electric auto KA-14-E-3318.",
            category="registration",
            severity="medium",
            link="/police/registrations",
        )
        create_notification(
            conn,
            user_id=user_ids["driver3@shivamogga.demo"],
            title="Auto Permit Expiring Soon",
            message="Your permit SMG-PRM-2024-7732 expires in 12 days. Please submit a renewal request.",
            category="permit",
            severity="high",
            link="/driver",
        )
        create_notification(
            conn,
            user_id=p1,
            title="Welcome to NammaAuto Shivamogga",
            message="Book standardized prepaid autos across Shivamogga and verify QR codes for safe travel.",
            category="info",
            severity="low",
            link="/passenger",
        )

        # 11. Audit logs
        log_audit(
            conn,
            actor=admin_actor,
            action="fare_rule_published",
            entity_type="fare_rule",
            entity_id=3,
            details={"version": 3, "label": "2026 Standardized Prepaid Tariff", "minimum_fare": 35.0, "per_km_rate": 16.0},
        )
        log_audit(
            conn,
            actor=police_actor,
            action="driver_status_changed",
            entity_type="driver",
            entity_id=driver_ids["SMG-DR-004"],
            details={"driver_code": "SMG-DR-004", "new_status": "suspended", "reason": "Repeat overcharging & expired permit (demo)"},
        )
        log_audit(
            conn,
            actor=police_actor,
            action="inspection_recorded",
            entity_type="inspection",
            entity_id="SMG-INSP-104",
            details={"vehicle": "KA-14-D-9045", "result": "fail"},
        )
        log_audit(
            conn,
            actor=police_actor,
            action="system_seeded",
            entity_type="database",
            entity_id="init",
            details={"note": "Sample Shivamogga Traffic Police demo dataset loaded (12 stands, 5 drivers, 15 trips, 7 grievances)."},
        )


def _ensure_demo_avatars() -> None:
    avatars = [
        ("driver1_ramesh.png", "Ramesh Gowda", "SMG-DR-001", "#0f2942", "#059669", "ACTIVE DEMO"),
        ("driver2_suresh.png", "Suresh Naik", "SMG-DR-002", "#0f2942", "#059669", "ACTIVE DEMO"),
        ("driver3_mahesh.png", "Mahesh Shetty", "SMG-DR-003", "#0f2942", "#f59e0b", "EXPIRING SOON"),
        ("driver4_kiran.png", "Kiran Kumar", "SMG-DR-004", "#3b1116", "#dc2626", "SUSPENDED DEMO"),
        ("driver5_prakash.png", "Prakash Hegde", "SMG-DR-005", "#1e293b", "#94a3b8", "PENDING REVIEW"),
    ]
    for fn, name, code, bg, acc, badge in avatars:
        ensure_sample_driver_avatar(fn, name, code, bg_hex=bg, accent_hex=acc, status_label=badge)
