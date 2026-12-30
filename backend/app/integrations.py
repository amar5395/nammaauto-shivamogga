"""
Optional Zero-Leak Cloud & AI Integrations — NammaAuto Shivamogga.

Supports:
1. Google Gemini API (REST via httpx): multilingual Turbo fallback Q&A + Driver Licence/RC/Permit OCR.
2. Razorpay Test Mode (REST + HMAC-SHA256): authoritative server-side INR order creation & verification.
3. Supabase Cloud (REST + Storage): admin health check & aggregate public-safe JSON backup snapshots.

Every integration degrades gracefully when keys are absent from `backend/.env`.
ZERO secrets are ever exposed in API responses or logs.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import mimetypes
import os
import secrets
import time
from collections import OrderedDict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel

from app import config
from app.challans import _enrich_challan, _log_evidence_event
from app.db import (
    create_notification,
    db_session,
    log_audit,
    utc_now_iso,
)
from app.security import optional_user, require_roles
from app.services import calculate_fare, smart_match_drivers
from app.ws import ws_manager

router = APIRouter()

GEMINI_SYSTEM_PROMPT = (
    "You are Turbo, the fast assistant for NammaAuto Shivamogga (prepaid auto booking, verified registry, "
    "and legally defensible e-Challan portal for Shivamogga Traffic Police PS 6). "
    "Facts: max auto trip distance is 10 km (>10 km flags ₹500 fine & pending_officer_review SMG-10KM e-Challan). "
    "Law: MV Act 1988 Sec. 136A, 133 (owner != driver), 200 (compounding); CMVR Rule 167 (G.S.R. 575(E)); "
    "BSA 2023 Sec. 63 (SHA-256 evidence). Never fabricate bookings, payments, or court orders. "
    "Reply in 1-3 crisp sentences in English (or Kannada if asked in Kannada)."
)

# Reusable keep-alive HTTP client & short-TTL response cache to slash Turbo latency
_GEMINI_CLIENT: Optional[httpx.AsyncClient] = None
_GEMINI_CACHE: "OrderedDict[tuple[str, str], tuple[float, str]]" = OrderedDict()
_GEMINI_CACHE_TTL_SEC = 600.0
_GEMINI_CACHE_MAX = 128


def _get_gemini_http_client() -> httpx.AsyncClient:
    global _GEMINI_CLIENT
    if _GEMINI_CLIENT is None or _GEMINI_CLIENT.is_closed:
        limits = httpx.Limits(max_keepalive_connections=10, max_connections=20, keepalive_expiry=120.0)
        _GEMINI_CLIENT = httpx.AsyncClient(timeout=8.0, limits=limits)
    return _GEMINI_CLIENT


def _cache_get(cache_key: tuple[str, str]) -> Optional[str]:
    entry = _GEMINI_CACHE.get(cache_key)
    if not entry:
        return None
    ts, val = entry
    if time.monotonic() - ts > _GEMINI_CACHE_TTL_SEC:
        _GEMINI_CACHE.pop(cache_key, None)
        return None
    _GEMINI_CACHE.move_to_end(cache_key)
    return val


def _cache_set(cache_key: tuple[str, str], val: str) -> None:
    _GEMINI_CACHE[cache_key] = (time.monotonic(), val)
    _GEMINI_CACHE.move_to_end(cache_key)
    while len(_GEMINI_CACHE) > _GEMINI_CACHE_MAX:
        _GEMINI_CACHE.popitem(last=False)


def _gen_ref(prefix: str) -> str:
    stamp = datetime.now(timezone.utc).strftime("%y%m%d")
    return f"{prefix}-{stamp}-{secrets.token_hex(2).upper()}"


def _mask_key_id(key_id: str) -> Optional[str]:
    if not key_id:
        return None
    if len(key_id) <= 10:
        return key_id[:4] + "****"
    return f"{key_id[:8]}****{key_id[-4:]}"


def _extract_url_host(url: str) -> Optional[str]:
    if not url:
        return None
    try:
        return urlparse(url).netloc or None
    except Exception:
        return None


def verify_razorpay_signature(order_id: str, payment_id: str, signature: str, secret: str) -> bool:
    """Real HMAC-SHA256 verification of Razorpay checkout payment signature."""
    if not order_id or not payment_id or not signature or not secret:
        return False
    msg = f"{order_id}|{payment_id}".encode("utf-8")
    expected = hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


# ---------------------------------------------------------------------------
# Public-Safe Status & Payment Config
# ---------------------------------------------------------------------------

@router.get("/api/integrations/status")
def integrations_status():
    gemini_key = config.get_gemini_api_key()
    rzp_id = config.get_razorpay_key_id()
    rzp_secret = config.get_razorpay_key_secret()
    sb_url = config.get_supabase_url()
    sb_service = config.get_supabase_service_role_key()
    db_url = config.get_database_url()

    rzp_ok = bool(rzp_id and rzp_secret)
    rzp_key_type = "test" if rzp_id.startswith("rzp_test_") else ("live" if rzp_id.startswith("rzp_live_") else ("unknown" if rzp_id else None))
    sb_ok = bool(sb_url and (sb_service or config.get_supabase_anon_key()))

    return {
        "env_file_present": config.ENV_FILE.exists(),
        "gemini": {
            "configured": bool(gemini_key),
            "mode": "live" if gemini_key else "local_fallback",
            "model": config.get_gemini_model(),
            "features": ["turbo_multilingual_qa", "driver_document_ocr"],
        },
        "razorpay": {
            "configured": rzp_ok,
            "mode": "razorpay_test" if (rzp_ok and rzp_key_type != "live") else ("razorpay_live" if rzp_ok else "simulated_demo"),
            "key_type": rzp_key_type,
            "key_id_masked": _mask_key_id(rzp_id),
            "hmac_verification": "HMAC-SHA256",
        },
        "supabase": {
            "configured": sb_ok,
            "mode": "cloud_connected" if sb_ok else "local_sqlite_wal",
            "url_host": _extract_url_host(sb_url),
            "has_service_role": bool(sb_service),
            "has_database_url": bool(db_url),
            "backup_bucket": config.get_supabase_backup_bucket(),
            "evidence_bucket": config.get_supabase_evidence_bucket(),
        },
    }


@router.get("/api/payments/config")
def payments_config():
    rzp_id = config.get_razorpay_key_id()
    rzp_secret = config.get_razorpay_key_secret()
    enabled = bool(rzp_id and rzp_secret)
    is_test = rzp_id.startswith("rzp_test_") if rzp_id else True
    return {
        "razorpay_enabled": enabled,
        "mode": "razorpay_test" if (enabled and is_test) else ("razorpay_live" if enabled else "simulated_demo"),
        "key_id": rzp_id if enabled else None,
        "currency": "INR",
        "is_test_mode": is_test,
    }


# ---------------------------------------------------------------------------
# Google Gemini REST Helpers & OCR Endpoint
# ---------------------------------------------------------------------------

async def gemini_answer_fallback(
    message: str,
    role: str,
    context: Optional[dict[str, Any]] = None,
) -> Optional[str]:
    api_key = config.get_gemini_api_key()
    if not api_key:
        return None
    norm_msg = " ".join((message or "").lower().split())
    cache_key = (role or "guest", norm_msg)
    cached = _cache_get(cache_key)
    if cached:
        return cached

    model = config.get_gemini_model()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    prompt = f"Role: {role}\nQuestion: {message}"
    gen_cfg: dict[str, Any] = {"temperature": 0.2, "maxOutputTokens": 180}
    use_zero_think = model.startswith("gemini-3") or model.startswith("gemini-2.5")
    if use_zero_think:
        gen_cfg["thinkingConfig"] = {"thinkingBudget": 0}

    payload = {
        "system_instruction": {"parts": [{"text": GEMINI_SYSTEM_PROMPT}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": gen_cfg,
    }
    try:
        client = _get_gemini_http_client()
        resp = await client.post(url, params={"key": api_key}, json=payload)
        if resp.status_code == 400 and use_zero_think:
            # Graceful retry for models that don't support thinkingBudget
            gen_cfg.pop("thinkingConfig", None)
            resp = await client.post(url, params={"key": api_key}, json=payload)
        if resp.status_code != 200:
            return None
        data = resp.json()
        candidates = data.get("candidates") or []
        if not candidates:
            return None
        parts = candidates[0].get("content", {}).get("parts") or []
        text = "".join(p.get("text", "") for p in parts).strip()
        if text:
            _cache_set(cache_key, text)
        return text or None
    except Exception:
        return None


def _strip_json_fences(raw_text: str) -> str:
    txt = (raw_text or "").strip()
    if txt.startswith("```"):
        lines = txt.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
        txt = "\n".join(lines).strip()
    return txt


@router.post("/api/ocr/extract-document")
async def ocr_extract_document(
    file: UploadFile = File(...),
    doc_type: str = Form("license"),
):
    allowed_img_exts = {".jpg", ".jpeg", ".png", ".webp"}
    orig_name = Path(file.filename or "document.png").name
    ext = Path(orig_name).suffix.lower()
    if ext not in allowed_img_exts:
        raise HTTPException(
            status_code=400,
            detail="Unsupported image format for OCR. Allowed: jpg, jpeg, png, webp.",
        )
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")
    if len(raw) > config.MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Image exceeds 5 MB limit.")

    api_key = config.get_gemini_api_key()
    if not api_key:
        return {
            "ok": False,
            "mode": "fallback_unconfigured",
            "doc_type": doc_type,
            "message": "Add GEMINI_API_KEY in backend/.env to enable AI OCR auto-fill.",
            "fields": {},
        }

    mime = file.content_type or mimetypes.guess_type(orig_name)[0] or "image/png"
    b64 = base64.b64encode(raw).decode("ascii")
    model = config.get_gemini_model()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    prompt = (
        f"Extract structured Indian transport document fields from this {doc_type} image. "
        "Return ONLY valid JSON with keys: "
        '{"full_name": null, "license_number": null, "license_expiry": null, '
        '"vehicle_reg_number": null, "chassis_no": null, "permit_number": null, '
        '"permit_expiry": null, "confidence": 0.0, "notes": ""}. '
        "Use ISO YYYY-MM-DD for dates when legible, else null. Never invent values."
    )
    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime, "data": b64}},
                ],
            }
        ],
        "generationConfig": {"temperature": 0.1, "maxOutputTokens": 400},
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, params={"key": api_key}, json=payload)
            if resp.status_code != 200:
                return {
                    "ok": False,
                    "mode": "gemini_error",
                    "doc_type": doc_type,
                    "message": f"Gemini OCR request failed (HTTP {resp.status_code}). Please enter details manually.",
                    "fields": {},
                }
            data = resp.json()
            candidates = data.get("candidates") or []
            parts = candidates[0].get("content", {}).get("parts") or [] if candidates else []
            text = _strip_json_fences("".join(p.get("text", "") for p in parts))
            parsed = json.loads(text) if text else {}
            if not isinstance(parsed, dict):
                parsed = {}
            allowed_keys = (
                "full_name",
                "license_number",
                "license_expiry",
                "vehicle_reg_number",
                "chassis_no",
                "permit_number",
                "permit_expiry",
                "confidence",
                "notes",
            )
            fields = {k: parsed.get(k) for k in allowed_keys if parsed.get(k) not in (None, "")}
            return {
                "ok": True,
                "mode": "gemini_live",
                "doc_type": doc_type,
                "model": model,
                "message": "Document fields extracted via Gemini AI OCR. Please double-check before submitting.",
                "fields": fields,
            }
    except Exception as exc:
        return {
            "ok": False,
            "mode": "gemini_error",
            "doc_type": doc_type,
            "message": f"OCR parsing fallback ({type(exc).__name__}). Please enter fields manually.",
            "fields": {},
        }


# ---------------------------------------------------------------------------
# Razorpay Test Mode Endpoints
# ---------------------------------------------------------------------------

class RazorpayOrderRequest(BaseModel):
    purpose: str  # "trip" | "challan"
    trip_draft: Optional[dict[str, Any]] = None
    challan_id: Optional[int] = None


class RazorpayVerifyRequest(BaseModel):
    purpose: str  # "trip" | "challan"
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
    trip_draft: Optional[dict[str, Any]] = None
    challan_id: Optional[int] = None


def _compute_authoritative_order_amount(
    conn,
    purpose: str,
    trip_draft: Optional[dict[str, Any]],
    challan_id: Optional[int],
    user: Optional[dict[str, Any]],
) -> tuple[float, dict[str, Any]]:
    if purpose == "trip":
        if not user or user["role"] not in ("passenger", "admin", "police"):
            raise HTTPException(status_code=401, detail="Passenger sign-in required for trip payment.")
        if not trip_draft:
            raise HTTPException(status_code=400, detail="trip_draft is required for trip payment.")
        calc = calculate_fare(
            conn,
            pickup_lat=float(trip_draft["pickup_lat"]),
            pickup_lng=float(trip_draft["pickup_lng"]),
            drop_lat=float(trip_draft["drop_lat"]),
            drop_lng=float(trip_draft["drop_lng"]),
            wait_minutes=float(trip_draft.get("wait_minutes") or 0.0),
            luggage_count=int(trip_draft.get("luggage_count") or 0),
            is_night=trip_draft.get("is_night"),
        )
        return float(calc["total_fare"]), {"calc": calc}

    if purpose == "challan":
        if challan_id is None:
            raise HTTPException(status_code=400, detail="challan_id is required for challan compounding.")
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
                detail=f"MV Act Sec. {chl['mv_section']} ({sec['title']}) is NON-COMPOUNDABLE — requires court adjudication.",
            )
        return float(chl["statutory_fine_amount"]), {"challan_number": chl["challan_number"]}

    raise HTTPException(status_code=400, detail="purpose must be 'trip' or 'challan'.")


@router.post("/api/payments/razorpay/create-order")
async def create_razorpay_order(
    payload: RazorpayOrderRequest,
    user: Optional[dict[str, Any]] = Depends(optional_user),
):
    purpose = (payload.purpose or "").strip().lower()
    with db_session() as conn:
        amount_inr, meta = _compute_authoritative_order_amount(
            conn, purpose, payload.trip_draft, payload.challan_id, user
        )

    amount_paise = max(100, int(round(amount_inr * 100)))
    key_id = config.get_razorpay_key_id()
    key_secret = config.get_razorpay_key_secret()
    if not key_id or not key_secret:
        return {
            "mode": "simulated_demo",
            "razorpay_enabled": False,
            "amount_inr": round(amount_inr, 2),
            "amount_paise": amount_paise,
            "currency": "INR",
            "purpose": purpose,
            "message": "Razorpay keys not configured in backend/.env; use simulated demo checkout.",
        }

    receipt_id = _gen_ref("RZP-TRP" if purpose == "trip" else "RZP-CHL")
    order_body = {
        "amount": amount_paise,
        "currency": "INR",
        "receipt": receipt_id,
        "notes": {"purpose": purpose, "portal": "NammaAuto Shivamogga"},
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                "https://api.razorpay.com/v1/orders",
                auth=(key_id, key_secret),
                json=order_body,
            )
            if resp.status_code not in (200, 201):
                raise HTTPException(status_code=502, detail=f"Razorpay order API returned HTTP {resp.status_code}.")
            order_data = resp.json()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Unable to reach Razorpay API: {type(exc).__name__}.")

    return {
        "mode": "razorpay_test" if key_id.startswith("rzp_test_") else "razorpay_live",
        "razorpay_enabled": True,
        "order_id": order_data["id"],
        "amount_paise": amount_paise,
        "amount_inr": round(amount_inr, 2),
        "currency": "INR",
        "key_id": key_id,
        "purpose": purpose,
        "meta": {"challan_number": meta.get("challan_number"), "receipt": receipt_id},
    }


@router.post("/api/payments/razorpay/verify")
async def verify_razorpay_payment(
    payload: RazorpayVerifyRequest,
    user: Optional[dict[str, Any]] = Depends(optional_user),
):
    key_secret = config.get_razorpay_key_secret()
    if not key_secret:
        raise HTTPException(status_code=400, detail="Razorpay secret is not configured in backend/.env.")

    if not verify_razorpay_signature(
        payload.razorpay_order_id,
        payload.razorpay_payment_id,
        payload.razorpay_signature,
        key_secret,
    ):
        raise HTTPException(status_code=400, detail="Invalid Razorpay payment signature (HMAC-SHA256 mismatch).")

    purpose = (payload.purpose or "").strip().lower()
    now = utc_now_iso()

    if purpose == "trip":
        if not user or user["role"] not in ("passenger", "admin", "police"):
            raise HTTPException(status_code=401, detail="Passenger sign-in required for trip verification.")
        td = payload.trip_draft or {}
        if not all(k in td for k in ("pickup_lat", "pickup_lng", "drop_lat", "drop_lng")):
            raise HTTPException(status_code=400, detail="trip_draft coordinates missing.")

        trip_ref = _gen_ref("SMG-TRIP")
        ticket_code = _gen_ref("TKT-SMG")
        with db_session() as conn:
            calc = calculate_fare(
                conn,
                pickup_lat=float(td["pickup_lat"]),
                pickup_lng=float(td["pickup_lng"]),
                drop_lat=float(td["drop_lat"]),
                drop_lng=float(td["drop_lng"]),
                wait_minutes=float(td.get("wait_minutes") or 0.0),
                luggage_count=int(td.get("luggage_count") or 0),
                is_night=td.get("is_night"),
            )
            candidates = smart_match_drivers(conn, float(td["pickup_lat"]), float(td["pickup_lng"]), require_online=True)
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
                    over_distance_fine, payment_status, payment_method,
                    payment_ref, paid_at, ticket_code, status, matching_score,
                    notes, requested_at, updated_at
                ) VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                    'paid', 'razorpay_test', ?, ?, ?, 'requested', ?, ?, ?, ?
                )
                """,
                (
                    trip_ref, user["id"], driver_id, vehicle_id, td.get("stand_id"),
                    str(td.get("pickup_name") or "Pickup"), float(td["pickup_lat"]), float(td["pickup_lng"]),
                    str(td.get("drop_name") or "Destination"), float(td["drop_lat"]), float(td["drop_lng"]),
                    calc["straight_line_km"], calc["road_factor"], calc["distance_km"], calc["est_duration_min"],
                    calc["fare_rule_id"], calc["fare_rule_version"], calc["base_fare"], calc["extra_distance_km"],
                    calc["distance_charge"], calc["wait_minutes"], calc["waiting_charge"], calc["luggage_count"],
                    calc["luggage_charge"], calc["prepaid_fee"], calc["night_surcharge"], 1 if calc["is_night"] else 0,
                    calc["total_fare"], calc["total_fare"], 1 if calc["exceeds_max_distance"] else 0,
                    calc["excess_distance_km"], calc["over_distance_fine"],
                    payload.razorpay_payment_id, now, ticket_code, match_score,
                    "Paid via Razorpay Test Mode (Turbo)", now, now,
                ),
            )
            tid = int(cur.lastrowid)
            row = conn.execute(
                """
                SELECT t.*, pu.full_name AS passenger_name, du.full_name AS driver_name,
                       d.driver_code, d.qr_token AS driver_qr_token,
                       v.vehicle_reg_number, v.vehicle_type
                FROM trips t
                JOIN users pu ON pu.id = t.passenger_id
                LEFT JOIN drivers d ON d.id = t.driver_id
                LEFT JOIN users du ON du.id = d.user_id
                LEFT JOIN vehicles v ON v.id = t.vehicle_id
                WHERE t.id = ?
                """,
                (tid,),
            ).fetchone()
            trip = dict(row)
            log_audit(conn, actor=user, action="razorpay_trip_paid", entity_type="trip", entity_id=tid, details={"order_id": payload.razorpay_order_id, "payment_id": payload.razorpay_payment_id, "amount": calc["total_fare"]})

        await ws_manager.broadcast("booking_created", {"trip_id": tid, "trip_ref": trip_ref, "ticket_code": ticket_code, "payment_status": "paid", "payment_method": "razorpay_test"})
        qr = trip.get("driver_qr_token")
        return {
            "verified": True,
            "purpose": "trip",
            "trip": trip,
            "ticket": {
                "ticket_code": ticket_code,
                "trip_id": tid,
                "trip_ref": trip_ref,
                "status": "requested",
                "payment_status": "paid",
                "payment_method": "razorpay_test",
                "payment_ref": payload.razorpay_payment_id,
                "paid_at": now,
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
                "driver_name": trip.get("driver_name"),
                "driver_code": trip.get("driver_code"),
                "vehicle_reg_number": trip.get("vehicle_reg_number"),
                "vehicle_type": trip.get("vehicle_type"),
                "driver_qr_token": qr,
                "qr_image_url": f"/api/qr/{qr}.png" if qr else None,
                "verify_url": f"/verify/{qr}" if qr else "/verify",
                "receipt_pdf_url": f"/api/trips/{tid}/receipt.pdf",
            },
        }

    if purpose == "challan":
        if payload.challan_id is None:
            raise HTTPException(status_code=400, detail="challan_id is required.")
        with db_session() as conn:
            chl = conn.execute("SELECT * FROM challans WHERE id = ?", (payload.challan_id,)).fetchone()
            if not chl:
                raise HTTPException(status_code=404, detail="Challan not found.")
            sec = conn.execute("SELECT is_compoundable FROM mv_act_sections WHERE code = ?", (chl["mv_section"],)).fetchone()
            if sec and not bool(sec["is_compoundable"]):
                raise HTTPException(status_code=400, detail="Non-compoundable offence cannot be paid online.")
            conn.execute(
                """
                UPDATE challans
                SET status = 'paid_compounded', payment_status = 'paid',
                    payment_method = 'razorpay_test', payment_ref = ?, paid_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (payload.razorpay_payment_id, now, now, payload.challan_id),
            )
            _log_evidence_event(conn, challan_id=payload.challan_id, action="compounded_paid_razorpay_test", actor=user, details={"order_id": payload.razorpay_order_id, "payment_id": payload.razorpay_payment_id})
            log_audit(conn, actor=user, action="razorpay_challan_paid", entity_type="challan", entity_id=chl["challan_number"], details={"payment_id": payload.razorpay_payment_id, "amount": chl["statutory_fine_amount"]})
            updated = _enrich_challan(conn, conn.execute("SELECT * FROM challans WHERE id = ?", (payload.challan_id,)).fetchone(), public_mask=True)
        await ws_manager.broadcast("challan_updated", {"challan_id": payload.challan_id, "challan_number": updated["challan_number"], "status": "paid_compounded"})
        return {"verified": True, "purpose": "challan", "challan": updated, "payment_ref": payload.razorpay_payment_id}

    raise HTTPException(status_code=400, detail="purpose must be 'trip' or 'challan'.")


# ---------------------------------------------------------------------------
# Supabase Health Check & Safe Snapshot Sync (Admin Only)
# ---------------------------------------------------------------------------

@router.post("/api/admin/supabase/health")
async def supabase_health_check(user: dict[str, Any] = Depends(require_roles("admin"))):
    sb_url = config.get_supabase_url()
    api_key = config.get_supabase_service_role_key() or config.get_supabase_anon_key()
    if not sb_url or not api_key:
        return {
            "configured": False,
            "ok": False,
            "status_code": None,
            "message": "Supabase credentials not configured in backend/.env. Running on local SQLite WAL.",
        }
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{sb_url}/rest/v1/",
                headers={"apikey": api_key, "Authorization": f"Bearer {api_key}"},
            )
            ok = 200 <= resp.status_code < 400
            return {
                "configured": True,
                "ok": ok,
                "status_code": resp.status_code,
                "message": "Supabase REST endpoint reachable." if ok else f"Supabase responded with HTTP {resp.status_code}.",
            }
    except Exception as exc:
        return {
            "configured": True,
            "ok": False,
            "status_code": None,
            "message": f"Supabase connection error: {type(exc).__name__}.",
        }


@router.post("/api/admin/supabase/sync-snapshot")
async def supabase_sync_snapshot(user: dict[str, Any] = Depends(require_roles("admin"))):
    sb_url = config.get_supabase_url()
    service_key = config.get_supabase_service_role_key()
    bucket = config.get_supabase_backup_bucket()
    if not sb_url or not service_key:
        return {
            "configured": False,
            "ok": False,
            "message": "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env to sync backup snapshots.",
        }

    ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    with db_session() as conn:
        # Public-safe aggregate & reference snapshot ONLY — zero passwords or citizen PII!
        snapshot = {
            "generated_at": utc_now_iso(),
            "app": config.APP_NAME,
            "version": config.APP_VERSION,
            "auto_stands": [dict(r) for r in conn.execute("SELECT id, code, name, area, lat, lng, capacity, is_prepaid, operating_hours FROM auto_stands").fetchall()],
            "fare_rules": [dict(r) for r in conn.execute("SELECT version, label, minimum_fare, base_distance_km, per_km_rate, night_surcharge_pct, waiting_per_min, luggage_fee, prepaid_fee, is_active, effective_from FROM fare_rules").fetchall()],
            "mv_act_sections": [dict(r) for r in conn.execute("SELECT * FROM mv_act_sections").fetchall()],
            "legal_clearance_items": [dict(r) for r in conn.execute("SELECT * FROM legal_clearance_items").fetchall()],
            "aggregate_kpis": {
                "total_drivers": conn.execute("SELECT COUNT(*) FROM drivers").fetchone()[0],
                "total_vehicles": conn.execute("SELECT COUNT(*) FROM vehicles").fetchone()[0],
                "total_trips": conn.execute("SELECT COUNT(*) FROM trips").fetchone()[0],
                "total_grievances": conn.execute("SELECT COUNT(*) FROM grievances").fetchone()[0],
                "total_challans": conn.execute("SELECT COUNT(*) FROM challans").fetchone()[0],
            },
        }
        body_bytes = json.dumps(snapshot, indent=2, default=str).encode("utf-8")
        object_path = f"snapshots/nammaauto_{ts}.json"
        upload_url = f"{sb_url}/storage/v1/object/{bucket}/{object_path}"

    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(
                upload_url,
                headers={
                    "apikey": service_key,
                    "Authorization": f"Bearer {service_key}",
                    "Content-Type": "application/json",
                    "x-upsert": "true",
                },
                content=body_bytes,
            )
            ok = resp.status_code in (200, 201)
            with db_session() as conn:
                log_audit(
                    conn,
                    actor=user,
                    action="supabase_snapshot_synced",
                    entity_type="integration",
                    entity_id=object_path,
                    details={"bucket": bucket, "ok": ok, "status_code": resp.status_code, "bytes": len(body_bytes)},
                )
            return {
                "configured": True,
                "ok": ok,
                "bucket": bucket,
                "object_path": object_path,
                "bytes": len(body_bytes),
                "status_code": resp.status_code,
                "message": "Public-safe JSON snapshot uploaded to Supabase Storage." if ok else f"Storage upload failed (HTTP {resp.status_code}).",
            }
    except Exception as exc:
        return {
            "configured": True,
            "ok": False,
            "bucket": bucket,
            "message": f"Supabase upload error: {type(exc).__name__}.",
        }


# ---------------------------------------------------------------------------
# Localhost-Only Admin Key Configuration (saves to gitignored backend/.env)
# ---------------------------------------------------------------------------

ALLOWED_ENV_KEYS = {
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_BACKUP_BUCKET",
    "SUPABASE_EVIDENCE_BUCKET",
    "DATABASE_URL",
}


class LocalConfigureKeysRequest(BaseModel):
    keys: dict[str, str] = {}


@router.post("/api/admin/integrations/configure")
def configure_local_integrations(
    payload: LocalConfigureKeysRequest,
    request: Request,
    user: dict[str, Any] = Depends(require_roles("admin")),
):
    """
    Safely writes allowlisted integration keys into gitignored `backend/.env` and hot-reloads
    them in memory with NO restart required. Strictly restricted to authenticated Admin
    requests originating from localhost (127.0.0.1 / ::1). NEVER returns secret values.
    """
    client_host = request.client.host if request.client else ""
    forwarded_headers = (
        request.headers.get("x-forwarded-for")
        or request.headers.get("x-real-ip")
        or request.headers.get("cf-connecting-ip")
        or request.headers.get("forwarded")
    )
    if forwarded_headers or client_host not in ("127.0.0.1", "::1", "localhost", "testclient"):
        raise HTTPException(
            status_code=403,
            detail="Saving API keys from the UI is restricted to direct localhost (127.0.0.1) only.",
        )

    updates: dict[str, str] = {}
    for raw_k, raw_v in (payload.keys or {}).items():
        key = str(raw_k).strip()
        if key not in ALLOWED_ENV_KEYS:
            continue
        val = str(raw_v or "").strip()
        if not val:
            continue  # Leave existing value untouched when field is blank
        if any(ch in val for ch in ("\n", "\r", "\x00")):
            raise HTTPException(status_code=400, detail=f"Invalid characters in {key}.")
        updates[key] = val

    if not updates:
        return {"ok": True, "updated_keys": [], "status": integrations_status()}

    env_path = config.BACKEND_DIR / ".env"
    existing_lines: list[str] = []
    if env_path.exists():
        existing_lines = env_path.read_text(encoding="utf-8").splitlines()

    seen: set[str] = set()
    new_lines: list[str] = []
    for line in existing_lines:
        stripped = line.strip()
        if stripped and not stripped.startswith("#") and "=" in stripped:
            k = stripped.split("=", 1)[0].strip()
            if k in updates:
                new_lines.append(f"{k}={updates[k]}")
                seen.add(k)
                continue
        new_lines.append(line)

    for k, v in updates.items():
        if k not in seen:
            new_lines.append(f"{k}={v}")

    env_path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
    try:
        os.chmod(env_path, 0o600)
    except OSError:
        pass

    # Hot-reload into process memory immediately (no server restart needed)
    for k, v in updates.items():
        os.environ[k] = v

    with db_session() as conn:
        log_audit(
            conn,
            actor=user,
            action="integrations_configured_local",
            entity_type="integration",
            entity_id="backend/.env",
            details={"updated_keys": sorted(updates.keys()), "count": len(updates)},
        )

    return {
        "ok": True,
        "updated_keys": sorted(updates.keys()),
        "message": f"Saved {len(updates)} key(s) securely to backend/.env and activated live!",
        "status": integrations_status(),
    }
