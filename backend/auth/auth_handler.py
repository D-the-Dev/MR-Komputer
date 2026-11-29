import os
import json
import urllib.request
import urllib.error
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
import bcrypt
from sqlalchemy import func
from sqlalchemy.orm import Session

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

from database import get_db
from models import Admin

# Configuration
SECRET_KEY = os.getenv("SECRET_KEY", "mr-komputer-super-secret-key-change-in-prod-2025")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24  # 24 hours

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/admin/login")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify that a plain text password matches the hashed password."""
    return bcrypt.checkpw(
        plain_password.encode("utf-8"),
        hashed_password.encode("utf-8")
    )


def get_password_hash(password: str) -> str:
    """Generate bcrypt hash for a given password."""
    salt = bcrypt.gensalt()
    hashed = bcrypt.hashpw(password.encode("utf-8"), salt)
    return hashed.decode("utf-8")


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Create a signed JWT token with an expiration time."""
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt


def is_supabase_auth_enabled() -> bool:
    """Mengembalikan True jika SUPABASE_URL dan (SUPABASE_ANON_KEY atau SUPABASE_JWT_SECRET) aktif."""
    supabase_url = (os.getenv("SUPABASE_URL") or "").strip()
    supabase_anon_key = (os.getenv("SUPABASE_ANON_KEY") or "").strip()
    supabase_jwt_secret = (os.getenv("SUPABASE_JWT_SECRET") or "").strip()
    return bool(supabase_url and (supabase_anon_key or supabase_jwt_secret))


def _verify_supabase_jwt_local(token: str) -> Optional[Dict[str, Any]]:
    """Verifikasi tanda tangan JWT Supabase Auth secara lokal menggunakan SUPABASE_JWT_SECRET (HS256)."""
    jwt_secret = (os.getenv("SUPABASE_JWT_SECRET") or "").strip()
    if not jwt_secret:
        return None
    try:
        payload = jwt.decode(
            token,
            jwt_secret,
            algorithms=[ALGORITHM],
            options={"verify_aud": False},
        )
        sub = payload.get("sub")
        role = str(payload.get("role") or "").lower().strip()
        email = payload.get("email")
        app_metadata = payload.get("app_metadata")
        # Tolak token anon / tidak memiliki sub terautentikasi
        if sub and (role == "authenticated" or email):
            return {
                "sub": str(sub),
                "email": str(email).strip() if email else None,
                "role": role or "authenticated",
                "app_metadata": app_metadata if isinstance(app_metadata, dict) else {},
                "provider": "supabase_jwt",
            }
    except JWTError:
        return None
    return None


def _verify_supabase_token_remote(token: str) -> Optional[Dict[str, Any]]:
    """Verifikasi token Supabase Auth melalui endpoint GET {SUPABASE_URL}/auth/v1/user."""
    supabase_url = (os.getenv("SUPABASE_URL") or "").strip().rstrip("/")
    supabase_anon_key = (os.getenv("SUPABASE_ANON_KEY") or "").strip()
    if not supabase_url or not supabase_anon_key:
        return None

    req = urllib.request.Request(
        f"{supabase_url}/auth/v1/user",
        method="GET",
        headers={
            "Authorization": f"Bearer {token}",
            "apikey": supabase_anon_key,
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            if resp.status != 200:
                return None
            data = json.loads(resp.read().decode("utf-8"))
            user_id = data.get("id")
            email = data.get("email")
            role = str(data.get("role") or data.get("aud") or "").lower().strip()
            app_metadata = data.get("app_metadata")
            if user_id and (email or role == "authenticated"):
                return {
                    "sub": str(user_id),
                    "email": str(email).strip() if email else None,
                    "role": role or "authenticated",
                    "app_metadata": app_metadata if isinstance(app_metadata, dict) else {},
                    "provider": "supabase_api",
                }
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, ValueError, OSError):
        return None
    return None


def _resolve_supabase_admin(supabase_user: Dict[str, Any], db: Session) -> Admin:
    """
    Otorisasi ketat akun Supabase menjadi Administrator:
      1. Email ada pada env ADMIN_ALLOWED_EMAILS (case-insensitive), ATAU
      2. Klaim app_metadata.role == 'admin' pada JWT/profil Supabase, ATAU
      3. Terdaftar pada tabel admins (Admin.username).
    Menolak akun biasa dengan 403 Forbidden.
    """
    raw_email = supabase_user.get("email")
    email_norm = str(raw_email).strip().lower() if raw_email else ""
    sub = str(supabase_user.get("sub") or "").strip()

    allowed_emails_raw = os.getenv("ADMIN_ALLOWED_EMAILS") or ""
    allowed_emails = {e.strip().lower() for e in allowed_emails_raw.split(",") if e.strip()}
    is_env_allowed = bool(email_norm and email_norm in allowed_emails)

    app_metadata = supabase_user.get("app_metadata") or {}
    app_role = str(app_metadata.get("role") or "").strip().lower() if isinstance(app_metadata, dict) else ""
    is_app_role_admin = (app_role == "admin")

    matched_admin = None
    if email_norm:
        matched_admin = db.query(Admin).filter(func.lower(Admin.username) == email_norm).first()
    if not matched_admin and sub:
        matched_admin = db.query(Admin).filter(Admin.username == sub).first()

    if not (is_env_allowed or is_app_role_admin or matched_admin is not None):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akses ditolak: Akun Supabase Anda tidak memiliki hak akses Administrator."
        )

    if matched_admin:
        return matched_admin
    return Admin(id=0, username=(raw_email or sub or "supabase_admin"), password_hash="")


def get_current_admin(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db)
) -> Admin:
    """
    Validasi token autentikasi Admin mendukung:
      1. Token JWT Supabase Auth (lokal via SUPABASE_JWT_SECRET maupun via /auth/v1/user) dengan otorisasi role admin.
      2. Token JWT internal lokal (/api/admin/login) hanya jika Supabase Auth nonaktif atau ALLOW_LOCAL_ADMIN_LOGIN=true.
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Autentikasi gagal: Akun tidak terdaftar atau token tidak valid",
        headers={"WWW-Authenticate": "Bearer"},
    )

    allow_local = os.getenv("ALLOW_LOCAL_ADMIN_LOGIN", "false").strip().lower() == "true"

    # 1. Coba validasi JWT Supabase secara lokal
    supabase_user = _verify_supabase_jwt_local(token)
    if supabase_user:
        return _resolve_supabase_admin(supabase_user, db)

    # 2. Validasi JWT internal lokal hanya bila diizinkan
    if not is_supabase_auth_enabled() or allow_local:
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            username: Optional[str] = payload.get("sub")
            if username:
                admin = db.query(Admin).filter(Admin.username == username).first()
                if admin is not None:
                    return admin
        except JWTError:
            pass

    # 3. Fallback verifikasi jarak jauh melalui Supabase Auth API GET /auth/v1/user
    supabase_remote_user = _verify_supabase_token_remote(token)
    if supabase_remote_user:
        return _resolve_supabase_admin(supabase_remote_user, db)

    raise credentials_exception
