"""
Database Hardening, Diagnostics & Verified Atomic Online Backup Router — NammaAuto Shivamogga.
All endpoints strictly require `admin` role RBAC.
"""
from __future__ import annotations

import hashlib
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from app import config
from app.db import db_session, log_audit
from app.security import require_roles

router = APIRouter()

BACKUPS_DIR = config.DATA_DIR / "backups"
MAX_LOCAL_BACKUPS = 10


def _ensure_backups_dir() -> Path:
    BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
    return BACKUPS_DIR


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _verify_sqlite_file(path: Path) -> tuple[bool, str]:
    conn = sqlite3.connect(str(path), timeout=10.0)
    try:
        res = conn.execute("PRAGMA integrity_check;").fetchone()
        msg = str(res[0]) if res else "unknown"
        return (msg.lower() == "ok"), msg
    finally:
        conn.close()


def _list_backup_files() -> list[dict[str, Any]]:
    bdir = _ensure_backups_dir()
    files = sorted(bdir.glob("nammaauto_backup_*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    items: list[dict[str, Any]] = []
    for p in files:
        st = p.stat()
        items.append(
            {
                "filename": p.name,
                "size_bytes": st.st_size,
                "size_kb": round(st.st_size / 1024.0, 1),
                "created_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
                "sha256": _sha256_file(p),
            }
        )
    return items


@router.get("/api/admin/db/health")
def get_db_health(user: dict[str, Any] = Depends(require_roles("admin"))):
    with db_session() as conn:
        integrity_row = conn.execute("PRAGMA integrity_check;").fetchone()
        integrity_msg = str(integrity_row[0]) if integrity_row else "unknown"
        integrity_ok = integrity_msg.lower() == "ok"

        fk_violations = conn.execute("PRAGMA foreign_key_check;").fetchall()
        journal_mode = str(conn.execute("PRAGMA journal_mode;").fetchone()[0])
        sync_mode = int(conn.execute("PRAGMA synchronous;").fetchone()[0])
        busy_timeout = int(conn.execute("PRAGMA busy_timeout;").fetchone()[0])

        triggers = [
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name;"
            ).fetchall()
        ]
        indexes = [
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
            ).fetchall()
        ]
        table_names = [
            r[0]
            for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
            ).fetchall()
        ]
        table_counts = {}
        total_rows = 0
        for tbl in table_names:
            cnt = int(conn.execute(f'SELECT COUNT(*) FROM "{tbl}"').fetchone()[0])
            table_counts[tbl] = cnt
            total_rows += cnt

    db_size_bytes = config.DB_PATH.stat().st_size if config.DB_PATH.exists() else 0
    wal_path = Path(str(config.DB_PATH) + "-wal")
    wal_size_bytes = wal_path.stat().st_size if wal_path.exists() else 0
    backups = _list_backup_files()

    return {
        "engine": "SQLite 3",
        "sqlite_version": sqlite3.sqlite_version,
        "journal_mode": journal_mode,
        "synchronous": sync_mode,
        "busy_timeout_ms": busy_timeout,
        "integrity_ok": integrity_ok,
        "integrity_message": integrity_msg,
        "foreign_key_violations": len(fk_violations),
        "immutability_triggers": triggers,
        "immutability_triggers_count": len(triggers),
        "indexes_count": len(indexes),
        "tables_count": len(table_names),
        "total_rows": total_rows,
        "table_counts": table_counts,
        "db_size_kb": round(db_size_bytes / 1024.0, 1),
        "wal_size_kb": round(wal_size_bytes / 1024.0, 1),
        "backups_count": len(backups),
        "latest_backup": backups[0] if backups else None,
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/api/admin/db/backups")
def list_db_backups(user: dict[str, Any] = Depends(require_roles("admin"))):
    items = _list_backup_files()
    return {"count": len(items), "max_retained": MAX_LOCAL_BACKUPS, "backups": items}


@router.post("/api/admin/db/backup")
def create_db_backup(user: dict[str, Any] = Depends(require_roles("admin"))):
    bdir = _ensure_backups_dir()
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    fname = f"nammaauto_backup_{ts}.db"
    target = bdir / fname

    # Atomic SQLite online backup API (safe even while WAL mode is actively serving writes)
    with db_session() as src:
        dst = sqlite3.connect(str(target), timeout=15.0)
        try:
            src.backup(dst)
        finally:
            dst.close()

    integrity_ok, integrity_msg = _verify_sqlite_file(target)
    sha = _sha256_file(target)
    size_bytes = target.stat().st_size

    # Retain latest MAX_LOCAL_BACKUPS files
    existing = sorted(bdir.glob("nammaauto_backup_*.db"), key=lambda p: p.stat().st_mtime, reverse=True)
    pruned = 0
    for old in existing[MAX_LOCAL_BACKUPS:]:
        try:
            old.unlink()
            pruned += 1
        except OSError:
            pass

    with db_session() as conn:
        log_audit(
            conn,
            actor=user,
            action="database_backup_created",
            entity_type="database",
            entity_id=fname,
            details={
                "size_bytes": size_bytes,
                "sha256": sha[:16] + "...",
                "integrity_ok": integrity_ok,
                "pruned_old": pruned,
            },
        )

    return {
        "ok": integrity_ok,
        "filename": fname,
        "size_bytes": size_bytes,
        "size_kb": round(size_bytes / 1024.0, 1),
        "sha256": sha,
        "integrity_ok": integrity_ok,
        "integrity_message": integrity_msg,
        "pruned_old": pruned,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/api/admin/db/backups/{filename}/download")
def download_db_backup(filename: str, user: dict[str, Any] = Depends(require_roles("admin"))):
    if "/" in filename or "\\" in filename or ".." in filename or not filename.startswith("nammaauto_backup_") or not filename.endswith(".db"):
        raise HTTPException(status_code=400, detail="Invalid backup filename.")
    bdir = _ensure_backups_dir().resolve()
    target = (bdir / filename).resolve()
    try:
        target.relative_to(bdir)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid backup path.")
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Backup file not found.")
    return FileResponse(
        path=str(target),
        media_type="application/octet-stream",
        filename=filename,
    )
