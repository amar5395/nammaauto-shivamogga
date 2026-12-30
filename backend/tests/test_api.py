from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

import pytest

# Isolate tests on a dedicated temp database & upload dir BEFORE importing app
_TMP_DIR = tempfile.TemporaryDirectory(prefix="nammaauto_test_")
os.environ["NAMMAAUTO_DATA_DIR"] = str(Path(_TMP_DIR.name) / "data")
os.environ["NAMMAAUTO_DB_PATH"] = str(Path(_TMP_DIR.name) / "data" / "test_nammaauto.db")
os.environ["NAMMAAUTO_UPLOADS_DIR"] = str(Path(_TMP_DIR.name) / "uploads")
os.environ["NAMMAAUTO_JWT_SECRET"] = "test-secret-key-for-nammaauto-shivamogga-2026"

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _login(client: TestClient, email: str, password: str = "Demo@1234") -> dict:
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "access_token" in data
    return data


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_health_and_reference_data(client: TestClient):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["db"] == "sqlite"
    assert body["stands_count"] == 12
    assert body["active_fare_version"] >= 3

    stands = client.get("/api/stands")
    assert stands.status_code == 200
    assert len(stands.json()) == 12

    landmarks = client.get("/api/stands/landmarks")
    assert landmarks.status_code == 200
    names = [x["name"] for x in landmarks.json()]
    assert any("Kuvempu University" in n for n in names)
    assert any("City Bus Stand" in n for n in names)

    demo = client.get("/api/auth/demo-accounts")
    assert demo.status_code == 200
    assert len(demo.json()["accounts"]) >= 7
    assert "password_hash" not in demo.text


def test_auth_and_rbac(client: TestClient):
    # Unauthenticated access rejected
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/police/dashboard").status_code == 401
    assert client.get("/api/admin/users").status_code == 401

    # Passenger login
    p = _login(client, "passenger@shivamogga.demo")
    assert p["user"]["role"] == "passenger"
    me = client.get("/api/auth/me", headers=_auth_header(p["access_token"]))
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "passenger@shivamogga.demo"

    # Passenger blocked from police/admin endpoints
    assert client.get("/api/police/dashboard", headers=_auth_header(p["access_token"])).status_code == 403
    assert client.get("/api/admin/users", headers=_auth_header(p["access_token"])).status_code == 403

    # Police allowed on police endpoints, blocked on admin user management
    pol = _login(client, "police@shivamogga.demo")
    assert client.get("/api/police/dashboard", headers=_auth_header(pol["access_token"])).status_code == 200
    assert client.get("/api/admin/users", headers=_auth_header(pol["access_token"])).status_code == 403

    # Admin allowed on both
    adm = _login(client, "admin@shivamogga.demo")
    assert client.get("/api/admin/users", headers=_auth_header(adm["access_token"])).status_code == 200
    assert client.get("/api/admin/audit-logs", headers=_auth_header(adm["access_token"])).status_code == 200

    # Wrong password rejected
    bad = client.post("/api/auth/login", json={"email": "passenger@shivamogga.demo", "password": "wrong"})
    assert bad.status_code == 401


def test_fare_calculation(client: TestClient):
    # City Bus Stand -> Kuvempu University Shankaraghatta
    day_resp = client.post(
        "/api/fares/calculate",
        json={
            "pickup_lat": 13.9325,
            "pickup_lng": 75.5681,
            "drop_lat": 13.7336,
            "drop_lng": 75.6305,
            "wait_minutes": 4,
            "luggage_count": 1,
            "is_night": False,
        },
    )
    assert day_resp.status_code == 200
    day = day_resp.json()
    assert day["road_factor"] == pytest.approx(1.28, rel=1e-2)
    assert day["distance_km"] > day["straight_line_km"]
    assert day["night_surcharge"] == 0.0
    assert day["luggage_charge"] > 0
    assert day["waiting_charge"] > 0
    assert day["total_fare"] > day["base_fare"]

    night_resp = client.post(
        "/api/fares/calculate",
        json={
            "pickup_lat": 13.9325,
            "pickup_lng": 75.5681,
            "drop_lat": 13.7336,
            "drop_lng": 75.6305,
            "wait_minutes": 4,
            "luggage_count": 1,
            "is_night": True,
        },
    )
    assert night_resp.status_code == 200
    night = night_resp.json()
    assert night["night_surcharge"] > 0
    assert night["total_fare"] > day["total_fare"]


def test_qr_verification_privacy_and_police_details(client: TestClient):
    # Public QR verify for active driver1 must NOT leak raw phone or licence
    pub = client.get("/api/verify/NMA-DRV-4821-ACT")
    assert pub.status_code == 200
    data = pub.json()
    assert data["verification_badge"] == "ACTIVE"
    assert data["verified"] is True
    assert "9845022201" not in pub.text
    assert "KA14-2021-004821" not in pub.text
    assert "****" in data["masked_phone"] or "*" in data["masked_phone"]
    assert "*" in data["masked_license"]

    # Driver photo endpoint returns PNG image
    photo = client.get(data["photo_url"])
    assert photo.status_code == 200
    assert photo.headers["content-type"].startswith("image/")

    # QR PNG endpoint returns real PNG bytes
    qr_png = client.get("/api/qr/NMA-DRV-4821-ACT.png")
    assert qr_png.status_code == 200
    assert qr_png.headers["content-type"] == "image/png"
    assert qr_png.content.startswith(b"\x89PNG")

    # Suspended driver4 returns SUSPENDED badge
    sus = client.get("/api/verify/NMA-DRV-9045-SUS")
    assert sus.status_code == 200
    assert sus.json()["verification_badge"] == "SUSPENDED"
    assert sus.json()["verified"] is False

    # Unknown token returns 404 + UNAUTHORISED badge
    unk = client.get("/api/verify/FAKE-UNKNOWN-999")
    assert unk.status_code == 404
    assert unk.json()["verification_badge"] == "UNAUTHORISED"

    # Police details blocked for passenger, allowed for police
    p = _login(client, "passenger@shivamogga.demo")
    assert client.get("/api/verify/NMA-DRV-4821-ACT/details", headers=_auth_header(p["access_token"])).status_code == 403

    pol = _login(client, "police@shivamogga.demo")
    det = client.get("/api/verify/NMA-DRV-4821-ACT/details", headers=_auth_header(pol["access_token"]))
    assert det.status_code == 200
    assert det.json()["driver"]["phone"] == "9845022201"
    assert det.json()["driver"]["license_number"] == "KA14-2021-004821"


def test_full_trip_lifecycle_and_receipt_pdf(client: TestClient):
    p = _login(client, "passenger@shivamogga.demo")
    d1 = _login(client, "driver1@shivamogga.demo")

    # 1. Book trip (City Bus Stand -> Kuvempu University)
    book = client.post(
        "/api/bookings",
        headers=_auth_header(p["access_token"]),
        json={
            "pickup_name": "City Bus Stand (KSRTC)",
            "pickup_lat": 13.9325,
            "pickup_lng": 75.5681,
            "drop_name": "Kuvempu University Gate",
            "drop_lat": 13.7336,
            "drop_lng": 75.6305,
            "stand_id": 1,
            "luggage_count": 1,
            "is_night": False,
            "preferred_driver_id": d1["driver"]["id"],
        },
    )
    assert book.status_code == 200, book.text
    trip = book.json()
    tid = trip["id"]
    assert trip["trip_ref"].startswith("SMG-TRIP-")
    assert trip["status"] == "requested"
    assert trip["driver_id"] == d1["driver"]["id"]

    # 2. Accept
    acc = client.post(f"/api/trips/{tid}/accept", headers=_auth_header(d1["access_token"]))
    assert acc.status_code == 200
    assert acc.json()["status"] == "accepted"

    # 3. Start
    st = client.post(f"/api/trips/{tid}/start", headers=_auth_header(d1["access_token"]))
    assert st.status_code == 200
    assert st.json()["status"] == "in_progress"

    # 4. Complete with waiting minutes
    cmp_resp = client.post(
        f"/api/trips/{tid}/complete",
        headers=_auth_header(d1["access_token"]),
        json={"actual_wait_minutes": 5, "notes": "Dropped safely at main gate."},
    )
    assert cmp_resp.status_code == 200
    completed = cmp_resp.json()
    assert completed["status"] == "completed"
    assert completed["waiting_charge"] > 0
    assert completed["final_fare"] > trip["estimated_fare"]

    # 5. Receipt JSON & PDF
    rcpt = client.get(f"/api/trips/{tid}/receipt", headers=_auth_header(p["access_token"]))
    assert rcpt.status_code == 200
    assert rcpt.json()["trip_ref"] == trip["trip_ref"]

    pdf = client.get(f"/api/trips/{tid}/receipt.pdf", headers=_auth_header(p["access_token"]))
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF")

    # 6. Feedback
    fb = client.post(
        f"/api/trips/{tid}/feedback",
        headers=_auth_header(p["access_token"]),
        json={"rating": 5, "comment": "Very polite and followed standardized fare.", "fare_paid": completed["final_fare"], "overcharged_flag": False},
    )
    assert fb.status_code == 200
    assert fb.json()["rating"] == 5


def test_grievance_autocategorizer_and_repeat_offender(client: TestClient):
    # Preview auto-categorizer
    cls = client.post(
        "/api/grievances/classify",
        json={"description": "Auto driver refused meter and demanded double fare overcharging me at City Bus Stand"},
    )
    assert cls.status_code == 200
    cbody = cls.json()
    assert cbody["category"] == "overcharging"
    assert cbody["confidence"] > 0.5
    assert "officer reviews" in cbody["note"].lower()

    # Submit grievance against driver4 (already has repeat complaints in seed)
    p = _login(client, "passenger@shivamogga.demo")
    sub = client.post(
        "/api/grievances",
        headers=_auth_header(p["access_token"]),
        json={
            "driver_code": "SMG-DR-004",
            "vehicle_reg_number": "KA-14-D-9045",
            "description": "Charged extra money and was rude near Gopi Circle.",
            "charged_amount": 150,
            "expected_amount": 50,
            "incident_location": "Gopi Circle",
        },
    )
    assert sub.status_code == 200, sub.text
    g = sub.json()
    assert g["complaint_ref"].startswith("SMG-CMP-")
    assert g["repeat_alert_flag"] is True

    # Public tracking endpoint works without PII leak
    trk = client.get(f"/api/grievances/track/{g['complaint_ref']}")
    assert trk.status_code == 200
    assert trk.json()["status"] == "submitted"
    assert "reporter_phone" not in trk.json()

    # Dashboard shows repeat offender alert for SMG-DR-004
    pol = _login(client, "police@shivamogga.demo")
    dash = client.get("/api/police/dashboard", headers=_auth_header(pol["access_token"]))
    assert dash.status_code == 200
    offenders = dash.json()["repeat_offenders"]
    assert any(o["driver_code"] == "SMG-DR-004" and o["complaint_count"] >= 2 for o in offenders)


def test_fare_versioning_preserves_history(client: TestClient):
    pol = _login(client, "police@shivamogga.demo")
    before = client.get("/api/fares/history").json()
    before_count = len(before)
    old_active_ver = client.get("/api/fares/current").json()["version"]

    pub = client.post(
        "/api/police/fares",
        headers=_auth_header(pol["access_token"]),
        json={
            "label": "Test Revision Tariff",
            "minimum_fare": 40.0,
            "base_distance_km": 1.5,
            "per_km_rate": 17.5,
            "night_surcharge_pct": 50.0,
            "night_start_hour": 22,
            "night_end_hour": 5,
            "waiting_per_min": 2.0,
            "luggage_fee": 10.0,
            "prepaid_fee": 5.0,
            "notes": "Automated test fare rule revision.",
        },
    )
    assert pub.status_code == 200, pub.text
    new_rule = pub.json()
    assert new_rule["version"] == old_active_ver + 1
    assert new_rule["is_active"] is True

    after = client.get("/api/fares/history").json()
    assert len(after) == before_count + 1
    active_rules = [r for r in after if r["is_active"]]
    assert len(active_rules) == 1
    assert active_rules[0]["version"] == new_rule["version"]


def test_inspection_violation_audit_and_exports(client: TestClient):
    pol = _login(client, "police@shivamogga.demo")
    drivers = client.get("/api/police/drivers", headers=_auth_header(pol["access_token"])).json()
    d1 = next(d for d in drivers if d["driver_code"] == "SMG-DR-001")

    insp = client.post(
        "/api/police/inspections",
        headers=_auth_header(pol["access_token"]),
        json={
            "driver_id": d1["id"],
            "vehicle_id": d1["vehicle_id"],
            "checklist": {
                "meter_ok": True,
                "docs_ok": True,
                "qr_visible": True,
                "uniform_ok": True,
                "vehicle_condition_ok": True,
                "fare_chart_displayed": True,
            },
            "result": "pass",
            "remarks": "Routine City Bus Stand check passed.",
        },
    )
    assert insp.status_code == 200
    assert insp.json()["inspection_ref"].startswith("SMG-INSP-")

    vio = client.post(
        "/api/police/violations",
        headers=_auth_header(pol["access_token"]),
        json={
            "driver_id": d1["id"],
            "vehicle_id": d1["vehicle_id"],
            "violation_type": "Advisory Check",
            "fine_amount": 100.0,
            "location": "City Bus Stand",
            "description": "Demo advisory entry for pytest verification.",
            "enforcement_action": "Advisory",
            "status": "resolved",
        },
    )
    assert vio.status_code == 200
    assert vio.json()["violation_ref"].startswith("SMG-VIO-")

    # Audit log contains both actions
    aud = client.get("/api/admin/audit-logs?limit=20", headers=_auth_header(pol["access_token"]))
    assert aud.status_code == 200
    actions = [x["action"] for x in aud.json()["items"]]
    assert "inspection_recorded" in actions
    assert "violation_recorded" in actions

    # CSV exports
    for etype in ("trips", "drivers", "complaints", "violations", "fares"):
        csv_r = client.get(f"/api/police/reports/export.csv?type={etype}", headers=_auth_header(pol["access_token"]))
        assert csv_r.status_code == 200
        assert "text/csv" in csv_r.headers["content-type"]
        assert len(csv_r.text.splitlines()) >= 2

    # Police PDF report export
    pdf_r = client.get("/api/police/reports/export.pdf", headers=_auth_header(pol["access_token"]))
    assert pdf_r.status_code == 200
    assert pdf_r.headers["content-type"] == "application/pdf"
    assert pdf_r.content.startswith(b"%PDF")


def test_nammabot_booking_payment_and_ticket(client):
    # 1. Public booking intent extracts both Shivamogga locations and returns real fare + driver preview
    r = client.post(
        "/api/bot/message",
        json={"message": "Book an auto from City Bus Stand to Kuvempu University"},
    )
    assert r.status_code == 200
    data = r.json()
    assert data["intent"] == "booking"
    draft = data["booking_draft"]
    assert "City Bus Stand" in draft["pickup_name"]
    assert "Kuvempu University" in draft["drop_name"]
    assert draft["fare"]["total_fare"] > 0

    # 2. Missing pickup triggers helpful clarification
    r_clar = client.post(
        "/api/bot/message",
        json={"message": "Book an auto to Kuvempu University"},
    )
    assert r_clar.status_code == 200
    assert r_clar.json()["intent"] == "booking_clarify"

    # 3. QR verification through bot masks PII
    r_ver = client.post("/api/bot/message", json={"message": "Verify NMA-DRV-4821-ACT"})
    assert r_ver.status_code == 200
    vc = r_ver.json()["verification_card"]
    assert vc["verification_badge"] == "ACTIVE"
    assert "*" in vc["masked_phone"]

    # 4. Simulated online payment generates real trip + ticket code + PDF ticket with QR
    pax = _login(client, "passenger@shivamogga.demo")
    pay = client.post(
        "/api/bot/pay-and-ticket",
        headers=_auth_header(pax["access_token"]),
        json={
            "pickup_name": draft["pickup_name"],
            "pickup_lat": draft["pickup_lat"],
            "pickup_lng": draft["pickup_lng"],
            "drop_name": draft["drop_name"],
            "drop_lat": draft["drop_lat"],
            "drop_lng": draft["drop_lng"],
            "stand_id": draft["stand_id"],
            "payment_method": "upi",
        },
    )
    assert pay.status_code == 200
    ticket = pay.json()["ticket"]
    assert ticket["ticket_code"].startswith("TKT-SMG-")
    assert ticket["payment_status"] == "paid"
    assert ticket["payment_ref"].startswith("UPI-SMG-")
    assert ticket["qr_image_url"]

    # Download PDF ticket
    pdf_t = client.get(ticket["receipt_pdf_url"], headers=_auth_header(pax["access_token"]))
    assert pdf_t.status_code == 200
    assert pdf_t.headers["content-type"] == "application/pdf"
    assert pdf_t.content.startswith(b"%PDF")

    # Bot can retrieve the newly issued ticket for the logged-in passenger
    r_trips = client.post(
        "/api/bot/message",
        headers=_auth_header(pax["access_token"]),
        json={"message": f"Show my ticket {ticket['ticket_code']}"},
    )
    assert r_trips.status_code == 200
    assert r_trips.json()["intent"] == "my_trips"
    assert any(t["ticket_code"] == ticket["ticket_code"] for t in r_trips.json()["trips_list"])

    # Unauthenticated pay-and-ticket is rejected (RBAC intact)
    client.cookies.clear()
    unauth = client.post(
        "/api/bot/pay-and-ticket",
        json={
            "pickup_name": draft["pickup_name"],
            "pickup_lat": draft["pickup_lat"],
            "pickup_lng": draft["pickup_lng"],
            "drop_name": draft["drop_name"],
            "drop_lat": draft["drop_lat"],
            "drop_lng": draft["drop_lng"],
            "payment_method": "upi",
        },
    )
    assert unauth.status_code in (401, 403)


def test_nammabot_all_role_actions(client: TestClient):
    # 1. Fare chart summary (public)
    fc = client.post("/api/bot/message", json={"message": "Show current fare chart"})
    assert fc.status_code == 200
    assert fc.json()["intent"] == "fare_chart"
    assert fc.json()["fare_rule_card"]["minimum_fare"] > 0
    assert fc.json()["fare_rule_card"]["per_km_rate"] > 0

    # 2. Grievance draft with extracted charged amount
    gr = client.post(
        "/api/bot/message",
        json={"message": "Driver KA-14-D-9045 overcharged me ₹600 and refused meter"},
    )
    assert gr.status_code == 200
    gdata = gr.json()
    assert gdata["intent"] == "grievance_report"
    assert gdata["grievance_draft"]["charged_amount"] == 600.0
    assert gdata["grievance_draft"]["vehicle_reg_number"] == "KA-14-D-9045"
    assert gdata["grievance_draft"]["category"] == "overcharging"

    # 3. Quick navigate (public allowed vs restricted denied)
    nav_ok = client.post("/api/bot/message", json={"message": "Open fare calculator"})
    assert nav_ok.status_code == 200
    assert nav_ok.json()["intent"] == "navigate"
    assert nav_ok.json()["navigate_to"] == "/fare-calculator"

    nav_deny = client.post("/api/bot/message", json={"message": "Open police dashboard"})
    assert nav_deny.status_code == 200
    assert nav_deny.json()["intent"] == "access_denied"

    # 4. Passenger intents: trip_cancel, trip_feedback, my_grievances, notifications, RBAC denial on police_summary
    client.cookies.clear()
    pax = _login(client, "passenger@shivamogga.demo")
    ph = _auth_header(pax["access_token"])

    # Create a fresh requested trip to guarantee an unstarted trip exists for cancel card
    bk = client.post(
        "/api/bookings",
        headers=ph,
        json={
            "pickup_name": "City Bus Stand (KSRTC)",
            "pickup_lat": 13.9325,
            "pickup_lng": 75.5681,
            "drop_name": "Gopi Circle",
            "drop_lat": 13.9293,
            "drop_lng": 75.5679,
            "stand_id": 1,
        },
    )
    assert bk.status_code == 200
    new_trip_ref = bk.json()["trip_ref"]

    c_bot = client.post("/api/bot/message", headers=ph, json={"message": f"Cancel trip {new_trip_ref}"})
    assert c_bot.status_code == 200
    assert c_bot.json()["intent"] == "trip_cancel"
    assert c_bot.json()["trip_action_card"]["action"] == "cancel"
    assert c_bot.json()["trip_action_card"]["trip_ref"] == new_trip_ref

    f_bot = client.post("/api/bot/message", headers=ph, json={"message": "Rate my trip 5 stars great driver"})
    assert f_bot.status_code == 200
    assert f_bot.json()["intent"] == "trip_feedback"
    assert f_bot.json()["feedback_draft"]["rating"] == 5
    assert "great driver" in f_bot.json()["feedback_draft"]["comment"].lower()

    n_bot = client.post("/api/bot/message", headers=ph, json={"message": "Show my notifications"})
    assert n_bot.status_code == 200
    assert n_bot.json()["intent"] == "notifications"
    assert "unread_count" in n_bot.json()["notifications_card"]

    # RBAC: passenger denied on police summary
    p_deny = client.post("/api/bot/message", headers=ph, json={"message": "Police live stats"})
    assert p_deny.status_code == 200
    assert p_deny.json()["intent"] == "access_denied"
    assert "police_kpi_card" not in p_deny.json()

    # 5. Driver intents: online toggle, ride requests, earnings/permit/QR, issue, renew
    client.cookies.clear()
    drv = _login(client, "driver1@shivamogga.demo")
    dh = _auth_header(drv["access_token"])

    d_off = client.post("/api/bot/message", headers=dh, json={"message": "Go offline"})
    assert d_off.status_code == 200
    assert d_off.json()["intent"] == "driver_status"
    assert d_off.json()["driver_toggle_card"]["desired_online"] is False

    d_req = client.post("/api/bot/message", headers=dh, json={"message": "Show incoming ride requests"})
    assert d_req.status_code == 200
    assert d_req.json()["intent"] == "driver_requests"
    assert "trips" in d_req.json()["driver_trips_card"]

    d_sum = client.post("/api/bot/message", headers=dh, json={"message": "Show my earnings and permit"})
    assert d_sum.status_code == 200
    assert d_sum.json()["intent"] == "driver_summary"
    assert "total_earnings" in d_sum.json()["driver_summary_card"]
    assert d_sum.json()["driver_summary_card"]["qr_image_url"].endswith(".png")

    d_iss = client.post("/api/bot/message", headers=dh, json={"message": "Report issue meter cable loose at City Bus Stand"})
    assert d_iss.status_code == 200
    assert d_iss.json()["intent"] == "driver_issue"
    assert d_iss.json()["driver_issue_draft"]["issue_type"] == "meter"

    d_ren = client.post("/api/bot/message", headers=dh, json={"message": "Renew permit"})
    assert d_ren.status_code == 200
    assert d_ren.json()["intent"] == "driver_renew"
    assert "notes" in d_ren.json()["driver_renew_draft"]

    # 6. Police intents: summary, pending drivers, approve specific driver, alerts, grievances, exports, audit logs
    client.cookies.clear()
    pol = _login(client, "police@shivamogga.demo")
    polh = _auth_header(pol["access_token"])

    ps = client.post("/api/bot/message", headers=polh, json={"message": "Police live stats"})
    assert ps.status_code == 200
    assert ps.json()["intent"] == "police_summary"
    assert ps.json()["police_kpi_card"]["total_drivers"] >= 5

    pd = client.post("/api/bot/message", headers=polh, json={"message": "Approve driver SMG-DR-005"})
    assert pd.status_code == 200
    assert pd.json()["intent"] == "police_pending_drivers"
    assert any(d["driver_code"] == "SMG-DR-005" for d in pd.json()["police_drivers_card"]["drivers"])

    pa = client.post("/api/bot/message", headers=polh, json={"message": "Show expiring permits and repeat offenders"})
    assert pa.status_code == 200
    assert pa.json()["intent"] == "police_alerts"
    assert len(pa.json()["police_alerts_card"]["repeat_offenders"]) >= 1

    pg = client.post("/api/bot/message", headers=polh, json={"message": "Show open grievances"})
    assert pg.status_code == 200
    assert pg.json()["intent"] == "police_grievances"
    assert len(pg.json()["police_grievances_card"]["items"]) >= 1

    pe = client.post("/api/bot/message", headers=polh, json={"message": "Export PDF and CSV reports"})
    assert pe.status_code == 200
    assert pe.json()["intent"] == "police_exports"
    assert len(pe.json()["exports_card"]["items"]) == 6

    pal = client.post("/api/bot/message", headers=polh, json={"message": "Show audit logs"})
    assert pal.status_code == 200
    assert pal.json()["intent"] == "admin_audit"
    assert len(pal.json()["audit_logs_card"]["items"]) >= 1

    # Role-aware quick actions check
    assert any("Police" in q["label"] for q in ps.json()["quick_actions"])
    assert any("Earnings" in q["label"] for q in d_sum.json()["quick_actions"])
    assert any("Fare Chart" in q["label"] for q in fc.json()["quick_actions"])
    client.cookies.clear()


def test_turbo_knowledge_and_admin_tasks(client: TestClient):
    # 1. Turbo branding on responses
    hi = client.post("/api/bot/message", json={"message": "hi"})
    assert hi.status_code == 200
    assert hi.json()["bot_name"] == "Turbo"
    assert "Turbo" in hi.json()["reply"]

    # 2. Site knowledge base + spotless intent precedence
    for msg, expected_topic in [
        ("Website guide", "overview"),
        ("List all screens", "screens"),
        ("How does QR privacy work?", "qr_privacy"),
        ("How does fare work?", "fare_engine"),
        ("How does smart driver matching work?", "matching"),
        ("How does driver registration work?", "driver_onboarding"),
        ("How does grievance AI triage work?", "grievances_ai"),
        ("What are the demo accounts?", "demo_accounts"),
        ("What is real vs simulated?", "disclosures"),
        ("How do I speak?", "voice_help"),
    ]:
        r = client.post("/api/bot/message", json={"message": msg})
        assert r.status_code == 200, msg
        body = r.json()
        assert body["bot_name"] == "Turbo"
        assert body["intent"] == "site_guide", f"Failed precedence for '{msg}': got {body['intent']}"
        assert body["knowledge_card"]["topic"] == expected_topic
        assert len(body["knowledge_card"]["points"]) >= 3

    # Verify action commands still route to action intents (no collision with site_guide)
    assert client.post("/api/bot/message", json={"message": "Show current fare chart"}).json()["intent"] == "fare_chart"
    assert client.post("/api/bot/message", json={"message": "Fare from Railway Station to McGann Hospital"}).json()["intent"] == "fare_check"

    # 3. Booking draft payer_info clarity across guest, passenger, and driver
    guest_b = client.post("/api/bot/message", json={"message": "Book from City Bus Stand to Kuvempu University"})
    assert guest_b.status_code == 200
    g_payer = guest_b.json()["booking_draft"]["payer_info"]
    assert g_payer["authenticated"] is False
    assert g_payer["can_pay"] is False

    pax = _login(client, "passenger@shivamogga.demo")
    pax_b = client.post(
        "/api/bot/message",
        headers=_auth_header(pax["access_token"]),
        json={"message": "Book from City Bus Stand to Kuvempu University"},
    )
    p_payer = pax_b.json()["booking_draft"]["payer_info"]
    assert p_payer["authenticated"] is True
    assert p_payer["can_pay"] is True
    assert p_payer["email"] == "passenger@shivamogga.demo"
    client.cookies.clear()

    drv = _login(client, "driver1@shivamogga.demo")
    drv_b = client.post(
        "/api/bot/message",
        headers=_auth_header(drv["access_token"]),
        json={"message": "Book from City Bus Stand to Kuvempu University"},
    )
    d_payer = drv_b.json()["booking_draft"]["payer_info"]
    assert d_payer["authenticated"] is True
    assert d_payer["can_pay"] is False
    client.cookies.clear()

    # 4. Admin tasks strictly restricted to admin role
    pol = _login(client, "police@shivamogga.demo")
    pol_u = client.post("/api/bot/message", headers=_auth_header(pol["access_token"]), json={"message": "Manage users"})
    assert pol_u.json()["intent"] == "access_denied"
    pol_s = client.post("/api/bot/message", headers=_auth_header(pol["access_token"]), json={"message": "System settings"})
    assert pol_s.json()["intent"] == "access_denied"
    client.cookies.clear()

    adm = _login(client, "admin@shivamogga.demo")
    adm_h = _auth_header(adm["access_token"])

    adm_u = client.post("/api/bot/message", headers=adm_h, json={"message": "Manage users"})
    assert adm_u.status_code == 200
    assert adm_u.json()["intent"] == "admin_users"
    users = adm_u.json()["admin_users_card"]["users"]
    assert len(users) >= 7
    assert any(u["email"] == "passenger@shivamogga.demo" and "*" in u["masked_phone"] for u in users)

    adm_deact = client.post("/api/bot/message", headers=adm_h, json={"message": "Deactivate user passenger@shivamogga.demo"})
    assert adm_deact.status_code == 200
    assert adm_deact.json()["intent"] == "admin_users"
    assert len(adm_deact.json()["admin_users_card"]["users"]) == 1
    assert adm_deact.json()["admin_users_card"]["suggested_active"] is False

    adm_s = client.post("/api/bot/message", headers=adm_h, json={"message": "System settings"})
    assert adm_s.status_code == 200
    assert adm_s.json()["intent"] == "admin_settings"
    settings_keys = {s["key"] for s in adm_s.json()["admin_settings_card"]["settings"]}
    assert "road_tortuosity_factor" in settings_keys
    assert "repeat_complaint_threshold" in settings_keys

    # Admin quick actions include Manage Users & System Settings
    qa_labels = [q["label"] for q in adm_u.json()["quick_actions"]]
    assert "Manage Users" in qa_labels
    assert "System Settings" in qa_labels
    client.cookies.clear()


def test_10km_limit_and_auto_violation_fine(client: TestClient):
    # 1. /api/fares/current exposes limit & fine
    cur = client.get("/api/fares/current")
    assert cur.status_code == 200
    assert cur.json()["max_distance_km"] == pytest.approx(10.0)
    assert cur.json()["over_distance_fine_amount"] == pytest.approx(500.0)

    # 2. <=10 km fare calc (City Bus Stand -> Railway Station)
    short = client.post(
        "/api/fares/calculate",
        json={
            "pickup_lat": 13.9325,
            "pickup_lng": 75.5681,
            "drop_lat": 13.9316,
            "drop_lng": 75.5768,
            "is_night": False,
        },
    )
    assert short.status_code == 200
    sb = short.json()
    assert sb["distance_km"] <= 10.0
    assert sb["exceeds_max_distance"] is False
    assert sb["excess_distance_km"] == 0.0
    assert sb["over_distance_fine"] == 0.0
    assert sb["limit_warning"] is None

    # 3. >10 km fare calc (City Bus Stand -> Kuvempu University)
    long_r = client.post(
        "/api/fares/calculate",
        json={
            "pickup_lat": 13.9325,
            "pickup_lng": 75.5681,
            "drop_lat": 13.7336,
            "drop_lng": 75.6305,
            "is_night": False,
        },
    )
    assert long_r.status_code == 200
    lb = long_r.json()
    assert lb["distance_km"] > 10.0
    assert lb["exceeds_max_distance"] is True
    assert lb["excess_distance_km"] > 0
    assert lb["over_distance_fine"] == pytest.approx(500.0)
    assert "10" in lb["limit_warning"] and "500" in lb["limit_warning"]

    # 4. Turbo answers max distance question & warns on >10 km booking
    t_ask = client.post("/api/bot/message", json={"message": "What is the maximum distance an auto can go?"})
    assert t_ask.status_code == 200
    assert t_ask.json()["bot_name"] == "Turbo"
    assert t_ask.json()["intent"] == "site_guide"
    assert t_ask.json()["knowledge_card"]["topic"] == "distance_limit"

    t_fc = client.post("/api/bot/message", json={"message": "Show current fare chart"})
    assert t_fc.json()["fare_rule_card"]["max_distance_km"] == pytest.approx(10.0)
    assert t_fc.json()["fare_rule_card"]["over_distance_fine_amount"] == pytest.approx(500.0)

    t_bk = client.post("/api/bot/message", json={"message": "Book from City Bus Stand to Kuvempu University"})
    assert "500" in t_bk.json()["reply"] and "10" in t_bk.json()["reply"]
    assert t_bk.json()["booking_draft"]["fare"]["exceeds_max_distance"] is True
    assert any("10 km" in q["label"] for q in t_bk.json()["quick_actions"])

    # 5. Completing a >10 km trip auto-creates a ₹500 violation + audit log
    pax = _login(client, "passenger@shivamogga.demo")
    d1 = _login(client, "driver1@shivamogga.demo")
    bk = client.post(
        "/api/bookings",
        headers=_auth_header(pax["access_token"]),
        json={
            "pickup_name": "City Bus Stand (KSRTC)",
            "pickup_lat": 13.9325,
            "pickup_lng": 75.5681,
            "drop_name": "Kuvempu University Gate",
            "drop_lat": 13.7336,
            "drop_lng": 75.6305,
            "stand_id": 1,
            "preferred_driver_id": d1["driver"]["id"],
            "is_night": False,
        },
    )
    assert bk.status_code == 200
    tid = bk.json()["id"]
    assert bk.json()["over_limit_flag"] is True
    assert bk.json()["over_distance_fine"] == pytest.approx(500.0)
    assert bk.json()["limit_warning"] is not None

    assert client.post(f"/api/trips/{tid}/accept", headers=_auth_header(d1["access_token"])).status_code == 200
    assert client.post(f"/api/trips/{tid}/start", headers=_auth_header(d1["access_token"])).status_code == 200
    done = client.post(f"/api/trips/{tid}/complete", headers=_auth_header(d1["access_token"]), json={})
    assert done.status_code == 200
    done_body = done.json()
    assert done_body["over_limit_flag"] is True
    assert done_body["auto_violation"]["fine_amount"] == pytest.approx(500.0)
    assert done_body["auto_violation"]["violation_type"] == "Over-Distance Operation (>10 km)"
    assert done_body["auto_violation"]["status"] == "open"

    # Receipt JSON & PDF include over-distance warning
    rcpt = client.get(f"/api/trips/{tid}/receipt", headers=_auth_header(pax["access_token"]))
    assert rcpt.json()["over_limit_flag"] is True
    assert rcpt.json()["over_distance_fine"] == pytest.approx(500.0)
    pdf = client.get(f"/api/trips/{tid}/receipt.pdf", headers=_auth_header(pax["access_token"]))
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")

    # Police dashboard KPIs, violations & audit log updated; Admin settings expose both keys
    client.cookies.clear()
    adm = _login(client, "admin@shivamogga.demo")
    ah = _auth_header(adm["access_token"])
    dash = client.get("/api/police/dashboard", headers=ah)
    kpis = dash.json()["kpis"]
    assert kpis["over_distance_violations_count"] >= 1
    assert kpis["over_distance_fines_total"] >= 500.0
    assert kpis["over_limit_trips_count"] >= 1
    assert kpis["max_distance_km"] == pytest.approx(10.0)
    assert kpis["over_distance_fine_amount"] == pytest.approx(500.0)

    aud = client.get("/api/admin/audit-logs?limit=20", headers=ah)
    assert any(x["action"] == "over_distance_violation_auto_recorded" for x in aud.json()["items"])

    settings = client.get("/api/admin/settings", headers=ah).json()
    assert settings["max_auto_distance_km"]["value"] == "10.0"
    assert settings["over_distance_fine_amount"]["value"] == "500.0"
    assert done_body["auto_challan"]["status"] == "pending_officer_review"
    assert done_body["auto_challan"]["mv_section"] == "SMG-10KM"
    client.cookies.clear()


def test_echallan_legal_workflow_and_integrity(client: TestClient):
    # 1. Public legal framework exposes all 15 MV Act sections + SMG-10KM + honest disclaimer
    lf = client.get("/api/challans/legal-framework")
    assert lf.status_code == 200
    body = lf.json()
    codes = {s["code"] for s in body["mv_act_sections"]}
    for req in ("112", "119", "122", "129", "130", "133", "136A", "177", "179", "183", "184", "185", "194", "196", "200", "SMG-10KM"):
        assert req in codes, f"Missing MV Act section {req}"
    assert "PROTOTYPE" in body["disclaimer"]
    assert len(body["workflow_stages"]) == 10
    assert len(body["safeguards"]) == 10

    # 2. Officer captures new suspected detection -> MUST enter pending_officer_review (never auto-issued!)
    pol = _login(client, "police@shivamogga.demo")
    ph = _auth_header(pol["access_token"])
    cap = client.post(
        "/api/police/challans",
        headers=ph,
        json={
            "vehicle_reg_number": "KA-14-Z-7788",
            "source_type": "anpr_cctv",
            "device_id": "SMG-TEST-CAM",
            "location": "Gopi Circle Test Junction",
            "mv_section": "183",
            "ai_confidence": 0.68,
            "owner_name": "Sample Citizen Owner",
        },
    )
    assert cap.status_code == 200, cap.text
    chl = cap.json()
    cid = chl["id"]
    assert chl["status"] == "pending_officer_review"
    assert len(chl["evidence_sha256"]) == 64

    # 3. Officer CANNOT issue without legal_authority_confirmed=True
    bad_issue = client.post(
        f"/api/police/challans/{cid}/review",
        headers=ph,
        json={"decision": "issue", "legal_authority_confirmed": False},
    )
    assert bad_issue.status_code == 400

    # 4. SHA-256 integrity verify recomputes hash from disk and confirms match
    ver = client.post(f"/api/challans/{cid}/verify-integrity", headers=ph)
    assert ver.status_code == 200
    assert ver.json()["integrity_ok"] is True
    assert ver.json()["stored_sha256"] == ver.json()["computed_sha256"]
    assert ver.json()["bsa_sec63_status"] == "hash_match_verified"

    # Pending detection is hidden from public citizen lookup
    assert client.get("/api/challans/lookup?q=KA-14-Z-7788").json()["count"] == 0

    # 5. Officer confirms legal authority & issues notice -> status='issued' + PDF notice works
    issued = client.post(
        f"/api/police/challans/{cid}/review",
        headers=ph,
        json={
            "decision": "issue",
            "legal_authority_confirmed": True,
            "reason": "Verified plate & calibration certificate.",
        },
    )
    assert issued.status_code == 200, issued.text
    assert issued.json()["status"] == "issued"
    assert issued.json()["notice_proof_ref"].startswith("NTC-")
    assert issued.json()["reviewed_by_badge"] == "SMG-TP-104"

    pdf = client.get(f"/api/challans/{cid}/notice.pdf")
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF")

    # 6. Public lookup now finds issued challan (normalized reg without hyphens!) & masks owner info
    lk = client.get("/api/challans/lookup?q=ka14z7788")
    assert lk.status_code == 200
    assert lk.json()["count"] == 1
    pub_chl = lk.json()["challans"][0]
    assert "Sample Citizen Owner" not in pub_chl["owner_name"]
    assert "*" in pub_chl["owner_name"]

    # 7. Citizen contests -> status='contested'
    dsp = client.post(
        f"/api/challans/{cid}/disputes",
        json={
            "reason_type": "different_driver",
            "statement": "Under MV Act Sec 133, another driver was operating this vehicle.",
            "reporter_name": "Sample Owner",
            "reporter_phone": "9845099888",
        },
    )
    assert dsp.status_code == 200, dsp.text
    dsp_id = dsp.json()["id"]
    assert dsp.json()["dispute_ref"].startswith("SMG-DSP-")
    assert client.get("/api/challans/lookup?q=KA-14-Z-7788").json()["challans"][0]["status"] == "contested"

    # 8. Officer upholds dispute -> challan becomes cancelled_after_hearing
    upd = client.patch(
        f"/api/police/challan-disputes/{dsp_id}",
        headers=ph,
        json={"status": "upheld_cancelled", "authority_remarks": "Verified Sec 133 log."},
    )
    assert upd.status_code == 200
    assert client.get("/api/challans/lookup?q=KA-14-Z-7788").json()["challans"][0]["status"] == "cancelled_after_hearing"

    # 9. Non-compoundable Sec. 185 (drunken driving) BLOCKS direct compounding payment
    sec185 = client.post(
        "/api/police/challans",
        headers=ph,
        json={
            "vehicle_reg_number": "KA-14-N-1850",
            "source_type": "field_officer",
            "mv_section": "185",
            "location": "Sagar Road Checkpost",
        },
    ).json()
    s185_id = sec185["id"]
    assert client.post(
        f"/api/police/challans/{s185_id}/review",
        headers=ph,
        json={"decision": "issue", "legal_authority_confirmed": True, "reason": "Breathalyser test confirmed."},
    ).status_code == 200
    blk = client.post(f"/api/challans/{s185_id}/pay", json={"payment_method": "upi"})
    assert blk.status_code == 400
    assert "non-compoundable" in blk.json()["detail"].lower()

    # Refer non-compoundable offence to court
    crt = client.post(f"/api/police/challans/{s185_id}/refer-court", headers=ph, json={"court_notes": "Sent to JMFC traffic court."})
    assert crt.status_code == 200
    assert crt.json()["status"] == "referred_to_court"
    assert crt.json()["court_ref"].startswith("SMG-CRT-")

    # 10. Compliance dashboard, clearance update (admin) & CSV export
    comp = client.get("/api/police/challans/compliance", headers=ph)
    assert comp.status_code == 200
    assert len(comp.json()["legal_clearance_items"]) == 10
    assert len(comp.json()["recent_evidence_logs"]) >= 5

    csv_r = client.get("/api/police/challans/export.csv", headers=ph)
    assert csv_r.status_code == 200
    assert "text/csv" in csv_r.headers["content-type"]
    assert "Evidence SHA-256" in csv_r.text

    # 11. Turbo challan_law & challan_lookup intents
    t_law = client.post("/api/bot/message", json={"message": "Explain section 136a and rule 167"})
    assert t_law.status_code == 200
    assert t_law.json()["intent"] == "site_guide"
    assert t_law.json()["knowledge_card"]["topic"] == "challan_law"

    t_lk = client.post("/api/bot/message", json={"message": "Check challan KA-14-D-9045"})
    assert t_lk.status_code == 200
    assert t_lk.json()["intent"] == "challan_lookup"
    assert any(c["vehicle_reg_number"] == "KA-14-D-9045" for c in t_lk.json()["challans_list"])

    t_pend = client.post("/api/bot/message", headers=ph, json={"message": "Pending challan reviews"})
    assert t_pend.status_code == 200
    assert t_pend.json()["intent"] == "challan_lookup"
    assert len(t_pend.json()["challans_list"]) >= 1
    client.cookies.clear()


def test_integrations_status_ocr_and_razorpay_hmac(client: TestClient, monkeypatch):
    import hashlib
    import hmac
    from app.integrations import verify_razorpay_signature

    # Ensure unconfigured mode for deterministic test isolation
    for k in ("GEMINI_API_KEY", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"):
        monkeypatch.delenv(k, raising=False)

    # 1. /api/integrations/status returns ZERO secret values
    st = client.get("/api/integrations/status")
    assert st.status_code == 200
    sbody = st.json()
    assert sbody["gemini"]["configured"] is False
    assert sbody["razorpay"]["configured"] is False
    assert sbody["supabase"]["configured"] is False
    assert "api_key" not in st.text.lower()
    assert "service_role_key" not in st.text.lower()
    assert "key_secret" not in st.text.lower()

    # 2. /api/payments/config graceful fallback
    pc = client.get("/api/payments/config")
    assert pc.status_code == 200
    assert pc.json()["razorpay_enabled"] is False
    assert pc.json()["mode"] == "simulated_demo"
    assert pc.json()["key_id"] is None

    # Create order returns graceful simulated_demo fallback when unconfigured
    pax = _login(client, "passenger@shivamogga.demo")
    ord_r = client.post(
        "/api/payments/razorpay/create-order",
        headers=_auth_header(pax["access_token"]),
        json={
            "purpose": "trip",
            "trip_draft": {
                "pickup_lat": 13.9325,
                "pickup_lng": 75.5681,
                "drop_lat": 13.9675,
                "drop_lng": 75.5788,
                "is_night": False,
            },
        },
    )
    assert ord_r.status_code == 200
    assert ord_r.json()["mode"] == "simulated_demo"
    assert ord_r.json()["amount_inr"] > 0

    # 3. /api/ocr/extract-document graceful fallback on tiny valid PNG
    tiny_png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
        b"\x00\x00\x03\x01\x01\x00\x18\xdd\x8d\xb0\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    ocr = client.post(
        "/api/ocr/extract-document",
        data={"doc_type": "license"},
        files={"file": ("sample_dl.png", tiny_png, "image/png")},
    )
    assert ocr.status_code == 200
    assert ocr.json()["ok"] is False
    assert ocr.json()["mode"] == "fallback_unconfigured"
    assert "GEMINI_API_KEY" in ocr.json()["message"]

    # 4. Real HMAC-SHA256 Razorpay signature verification: valid passes, tampered fails
    secret = "test_rzp_secret_123456"
    order_id = "order_TestABC123"
    payment_id = "pay_TestXYZ789"
    valid_sig = hmac.new(secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
    assert verify_razorpay_signature(order_id, payment_id, valid_sig, secret) is True
    assert verify_razorpay_signature(order_id, payment_id, valid_sig[:-1] + ("0" if valid_sig[-1] != "0" else "1"), secret) is False
    assert verify_razorpay_signature(order_id, payment_id, valid_sig, "wrong_secret") is False

    # 5. Supabase health RBAC: passenger 403, admin graceful 200
    assert client.post("/api/admin/supabase/health", headers=_auth_header(pax["access_token"])).status_code == 403
    client.cookies.clear()
    adm = _login(client, "admin@shivamogga.demo")
    sb_h = client.post("/api/admin/supabase/health", headers=_auth_header(adm["access_token"]))
    assert sb_h.status_code == 200
    assert sb_h.json()["configured"] is False
    assert sb_h.json()["ok"] is False
    client.cookies.clear()


def test_database_immutability_and_verified_backup(client):
    import sqlite3
    from app.db import db_session

    # 1. Verify database-level append-only triggers block UPDATE and DELETE
    with db_session() as conn:
        audit_row = conn.execute("SELECT id FROM audit_logs LIMIT 1").fetchone()
        assert audit_row is not None
        aid = audit_row[0]

        with pytest.raises(sqlite3.IntegrityError, match="append-only"):
            conn.execute("UPDATE audit_logs SET action = 'tampered' WHERE id = ?", (aid,))
        with pytest.raises(sqlite3.IntegrityError, match="append-only"):
            conn.execute("DELETE FROM audit_logs WHERE id = ?", (aid,))

        ev_row = conn.execute("SELECT id FROM challan_evidence_logs LIMIT 1").fetchone()
        if ev_row is not None:
            eid = ev_row[0]
            with pytest.raises(sqlite3.IntegrityError, match="append-only"):
                conn.execute("UPDATE challan_evidence_logs SET action = 'tampered' WHERE id = ?", (eid,))
            with pytest.raises(sqlite3.IntegrityError, match="append-only"):
                conn.execute("DELETE FROM challan_evidence_logs WHERE id = ?", (eid,))

    # 2. RBAC: passenger must get 403 on DB health & backup endpoints
    pax = _login(client, "passenger@shivamogga.demo")
    assert client.get("/api/admin/db/health", headers=_auth_header(pax["access_token"])).status_code == 403
    assert client.post("/api/admin/db/backup", headers=_auth_header(pax["access_token"])).status_code == 403
    assert client.get("/api/admin/db/backups", headers=_auth_header(pax["access_token"])).status_code == 403
    client.cookies.clear()

    # 3. Admin DB health diagnostics
    adm = _login(client, "admin@shivamogga.demo")
    hdr = _auth_header(adm["access_token"])
    health_r = client.get("/api/admin/db/health", headers=hdr)
    assert health_r.status_code == 200
    h = health_r.json()
    assert h["integrity_ok"] is True
    assert h["foreign_key_violations"] == 0
    assert h["journal_mode"].lower() == "wal"
    assert h["immutability_triggers_count"] >= 4
    assert h["indexes_count"] >= 20
    assert h["tables_count"] >= 20
    assert h["total_rows"] > 0

    # 4. Atomic online backup creation + SHA-256 verification + listing + download safety
    bak_r = client.post("/api/admin/db/backup", headers=hdr)
    assert bak_r.status_code == 200
    b = bak_r.json()
    assert b["ok"] is True
    assert b["integrity_ok"] is True
    assert len(b["sha256"]) == 64
    assert b["filename"].startswith("nammaauto_backup_")
    assert b["filename"].endswith(".db")

    list_r = client.get("/api/admin/db/backups", headers=hdr)
    assert list_r.status_code == 200
    names = [x["filename"] for x in list_r.json()["backups"]]
    assert b["filename"] in names

    # Path traversal rejected
    assert client.get("/api/admin/db/backups/..%2F..%2Fnammaauto.db/download", headers=hdr).status_code in (400, 404)
    client.cookies.clear()


def test_live_tracking_and_pickup_convenience_fee(client):
    # 1. Pickup approach convenience fee slabs: <500m free (0m=0, 250m=0), starts at 500m=5, 750m=10, 1000m=15, 1500m=25
    base_req = {
        "pickup_lat": 13.9325,
        "pickup_lng": 75.5681,
        "drop_lat": 13.9675,
        "drop_lng": 75.5788,
        "is_night": False,
    }
    f0 = client.post("/api/fares/calculate", json={**base_req, "pickup_approach_m": 0}).json()
    f250 = client.post("/api/fares/calculate", json={**base_req, "pickup_approach_m": 250}).json()
    f500 = client.post("/api/fares/calculate", json={**base_req, "pickup_approach_m": 500}).json()
    f750 = client.post("/api/fares/calculate", json={**base_req, "pickup_approach_m": 750}).json()
    f1000 = client.post("/api/fares/calculate", json={**base_req, "pickup_approach_m": 1000}).json()
    f1500 = client.post("/api/fares/calculate", json={**base_req, "pickup_approach_m": 1500}).json()

    assert f0["pickup_convenience_fee"] == 0.0
    assert f250["pickup_convenience_fee"] == 0.0
    assert f500["pickup_convenience_fee"] == 5.0
    assert f750["pickup_convenience_fee"] == 10.0
    assert f1000["pickup_convenience_fee"] == 15.0
    assert f1500["pickup_convenience_fee"] == 25.0
    assert round(f250["total_fare"] - f0["total_fare"], 2) == 0.0
    assert round(f500["total_fare"] - f0["total_fare"], 2) == 5.0
    assert round(f1000["total_fare"] - f0["total_fare"], 2) == 15.0

    # 2. Booking persists pickup_approach_m and pickup_convenience_fee
    pax = _login(client, "passenger@shivamogga.demo")
    pax_hdr = _auth_header(pax["access_token"])
    bk = client.post(
        "/api/bookings",
        headers=pax_hdr,
        json={
            "pickup_name": "City Bus Stand (KSRTC)",
            "pickup_lat": 13.9325,
            "pickup_lng": 75.5681,
            "drop_name": "JNNCE Campus Stand",
            "drop_lat": 13.9675,
            "drop_lng": 75.5788,
            "pickup_approach_m": 500,
            "is_night": False,
        },
    )
    assert bk.status_code == 200
    trip = bk.json()
    assert trip["pickup_approach_m"] == 500.0
    assert trip["pickup_convenience_fee"] == 5.0
    assert trip["final_fare"] == f500["total_fare"]

    # 3. RBAC: passenger cannot view police live tracking board
    assert client.get("/api/police/live-tracking", headers=pax_hdr).status_code == 403
    client.cookies.clear()

    # 4. Driver pushes live GPS location
    drv = _login(client, "driver1@shivamogga.demo")
    drv_hdr = _auth_header(drv["access_token"])
    loc = client.post("/api/driver/location", headers=drv_hdr, json={"lat": 13.9341, "lng": 75.5699})
    assert loc.status_code == 200
    assert loc.json()["ok"] is True
    assert loc.json()["lat"] == 13.9341
    client.cookies.clear()

    # 5. Police live tracking board returns online autos, customer trips & updated GPS
    pol = _login(client, "police@shivamogga.demo")
    pol_hdr = _auth_header(pol["access_token"])
    trk = client.get("/api/police/live-tracking", headers=pol_hdr)
    assert trk.status_code == 200
    body = trk.json()
    assert body["summary"]["total_online_drivers"] >= 1
    assert body["summary"]["active_trips"] >= 1
    assert any(a["lat"] == 13.9341 and a["lng"] == 75.5699 for a in body["online_autos"])
    assert any(t["trip_ref"] == trip["trip_ref"] and t["passenger_name"] for t in body["active_trips"])
    client.cookies.clear()


