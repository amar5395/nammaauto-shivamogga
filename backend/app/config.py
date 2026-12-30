from __future__ import annotations

import os
import secrets
from pathlib import Path

APP_NAME = "NammaAuto Shivamogga"
APP_VERSION = "1.0.0"

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
FRONTEND_DIST_DIR = PROJECT_ROOT / "frontend" / "dist"
ENV_FILE = BACKEND_DIR / ".env"


def _load_dotenv_stdlib(path: Path) -> None:
    """Minimal stdlib .env loader; never overrides existing environment variables."""
    if not path.exists() or not path.is_file():
        return
    try:
        for raw_line in path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            if not key:
                continue
            if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
                val = val[1:-1]
            os.environ.setdefault(key, val)
    except OSError:
        pass


_load_dotenv_stdlib(ENV_FILE)


# Dynamic getters for optional external integrations (never stale during tests)
def get_gemini_api_key() -> str:
    return os.environ.get("GEMINI_API_KEY", "").strip()


def get_gemini_model() -> str:
    return os.environ.get("GEMINI_MODEL", "gemini-3.1-flash-lite").strip() or "gemini-3.1-flash-lite"


def get_razorpay_key_id() -> str:
    return os.environ.get("RAZORPAY_KEY_ID", "").strip()


def get_razorpay_key_secret() -> str:
    return os.environ.get("RAZORPAY_KEY_SECRET", "").strip()


def get_supabase_url() -> str:
    return os.environ.get("SUPABASE_URL", "").strip().rstrip("/")


def get_supabase_anon_key() -> str:
    return os.environ.get("SUPABASE_ANON_KEY", "").strip()


def get_supabase_service_role_key() -> str:
    return os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()


def get_supabase_backup_bucket() -> str:
    return os.environ.get("SUPABASE_BACKUP_BUCKET", "nammaauto-backups").strip() or "nammaauto-backups"


def get_supabase_evidence_bucket() -> str:
    return os.environ.get("SUPABASE_EVIDENCE_BUCKET", "nammaauto-evidence").strip() or "nammaauto-evidence"


def get_database_url() -> str:
    return os.environ.get("DATABASE_URL", "").strip()


GEMINI_API_KEY = get_gemini_api_key()
GEMINI_MODEL = get_gemini_model()
RAZORPAY_KEY_ID = get_razorpay_key_id()
RAZORPAY_KEY_SECRET = get_razorpay_key_secret()
SUPABASE_URL = get_supabase_url()
SUPABASE_ANON_KEY = get_supabase_anon_key()
SUPABASE_SERVICE_ROLE_KEY = get_supabase_service_role_key()
SUPABASE_BACKUP_BUCKET = get_supabase_backup_bucket()
SUPABASE_EVIDENCE_BUCKET = get_supabase_evidence_bucket()
DATABASE_URL = get_database_url()

DATA_DIR = Path(os.environ.get("NAMMAAUTO_DATA_DIR", str(BACKEND_DIR / "data")))
DB_PATH = Path(os.environ.get("NAMMAAUTO_DB_PATH", str(DATA_DIR / "nammaauto.db")))

UPLOADS_DIR = Path(os.environ.get("NAMMAAUTO_UPLOADS_DIR", str(BACKEND_DIR / "uploads")))
DOCS_UPLOAD_DIR = UPLOADS_DIR / "documents"
AVATARS_DIR = UPLOADS_DIR / "avatars"
CHALLANS_UPLOAD_DIR = UPLOADS_DIR / "challans"

SECRET_FILE = DATA_DIR / ".jwt_secret"

ALLOWED_UPLOAD_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".pdf"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB

TOKEN_COOKIE_NAME = "nammaauto_token"
TOKEN_EXPIRE_HOURS = int(os.environ.get("NAMMAAUTO_TOKEN_HOURS", "24"))

PUBLIC_BASE_URL = os.environ.get("NAMMAAUTO_PUBLIC_URL", "http://127.0.0.1:8000").rstrip("/")

DEFAULT_ROAD_FACTOR = 1.28
DEFAULT_AVG_SPEED_KMPH = 24.0
DEFAULT_REPEAT_COMPLAINT_THRESHOLD = 2
DEFAULT_PERMIT_WARNING_DAYS = 30
DEFAULT_MAX_AUTO_DISTANCE_KM = 10.0
DEFAULT_OVER_DISTANCE_FINE_AMOUNT = 500.0
DEFAULT_PICKUP_FREE_DISTANCE_M = 100.0
DEFAULT_PICKUP_FEE_STEP_M = 250.0
DEFAULT_PICKUP_FEE_PER_STEP = 5.0
DEFAULT_PICKUP_FEE_MAX = 75.0

CORS_ORIGINS = [
    o.strip()
    for o in os.environ.get(
        "NAMMAAUTO_CORS_ORIGINS",
        "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:8000,http://localhost:8000,http://127.0.0.1:4173,http://localhost:4173",
    ).split(",")
    if o.strip()
]


def ensure_directories() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    DOCS_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    AVATARS_DIR.mkdir(parents=True, exist_ok=True)
    CHALLANS_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def get_jwt_secret() -> str:
    env_secret = os.environ.get("NAMMAAUTO_JWT_SECRET")
    if env_secret and len(env_secret) >= 16:
        return env_secret
    ensure_directories()
    if SECRET_FILE.exists():
        stored = SECRET_FILE.read_text(encoding="utf-8").strip()
        if len(stored) >= 32:
            return stored
    generated = secrets.token_urlsafe(48)
    SECRET_FILE.write_text(generated, encoding="utf-8")
    try:
        os.chmod(SECRET_FILE, 0o600)
    except OSError:
        pass
    return generated
