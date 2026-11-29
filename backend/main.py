import anyio
import logging
import os
import sys
from pathlib import Path
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy import text

# Pastikan direktori backend masuk ke sys.path untuk import lokal yang konsisten
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from database import init_db, SessionLocal, DB_BACKEND, DB_INIT_ERROR
from models import CPU
from seed_data import seed_database, migrate_and_clean_existing_db
from services.catalog_cache import CatalogCache
from routers import components, recommendation, templates, admin

logger = logging.getLogger("mr_komputer.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Lifecycle event handler:
    1. Membuat skema tabel SQLite/PostgreSQL saat aplikasi mulai berjalan.
    2. Memeriksa apakah database kosong; jika kosong, lakukan seeding otomatis dari dataset CSV.
    3. Menjalankan migrasi/pembersihan otomatis (RAM SODIMM & soket CPU lawas) tanpa menghapus data Admin.
    4. Memuat In-Memory CatalogCache Snapshot agar request pertama langsung responsif.
    """
    is_serverless = bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"))
    if is_serverless:
        print("[Lifecycle] Mode Serverless terdeteksi — melewati DDL/seeding berat saat cold start.")
        yield
        return

    print("[Lifecycle] Inisialisasi basis data...")
    init_db()

    # Cek apakah data komponen sudah ada
    db = SessionLocal()
    try:
        count = db.query(CPU).count()
        if count == 0:
            print("[Lifecycle] Basis data kosong. Memulai proses seeding data awal...")
            seed_database(force=False)
        else:
            print(f"[Lifecycle] Basis data siap ({count} CPU terdaftar).")
            migrate_and_clean_existing_db()
        CatalogCache.invalidate()
        snap = CatalogCache.get_snapshot(db)
        print(f"[Lifecycle] CatalogCache siap (v{snap.version}, {snap.counts.get('cpus', 0)} CPU).")
    except Exception as e:
        print(f"[Lifecycle Warning] Gagal memeriksa status database: {e}")
    finally:
        db.close()

    yield
    print("[Lifecycle] Mematikan aplikasi MR-Komputer Backend.")


app = FastAPI(
    title="MR-Komputer API - Decision Support System Rakit PC",
    description=(
        "Sistem Pendukung Keputusan (DSS) Rekomendasi Rakit Komputer berbasis FastAPI dan SQLite. "
        "Mengintegrasikan perhitungan batas daya listrik rumah tangga (Power Ceiling), "
        "validasi kompatibilitas perangkat keras, serta optimasi alokasi anggaran."
    ),
    version="1.0.0",
    lifespan=lifespan
)

# -----------------------------------------------------------------------------
# Pure ASGI Security Headers (Zero BaseHTTPMiddleware stream buffering) & GZip + CORS
# -----------------------------------------------------------------------------
_SECURITY_HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"strict-origin-when-cross-origin"),
    (b"permissions-policy", b"camera=(), microphone=(), geolocation=()"),
]


class SecurityHeadersMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_wrapper(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                existing = {k.lower() for k, _ in headers}
                for hk, hv in _SECURITY_HEADERS:
                    if hk not in existing:
                        headers.append((hk, hv))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_wrapper)


app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)

_raw_origins = os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173"
).strip()
_parsed_origins = [
    o.strip().strip('"').strip("'").rstrip("/")
    for o in _raw_origins.split(",")
    if o.strip().strip('"').strip("'").rstrip("/")
]
_is_wildcard_cors = "*" in _parsed_origins

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if _is_wildcard_cors else _parsed_origins,
    allow_credentials=not _is_wildcard_cors,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With"],
)

# -----------------------------------------------------------------------------
# Registrasi Router API
# -----------------------------------------------------------------------------
app.include_router(components.router)
app.include_router(recommendation.router)
app.include_router(templates.router)
app.include_router(admin.router)


# -----------------------------------------------------------------------------
# Root & Health Check Endpoints
# -----------------------------------------------------------------------------
@app.get("/", tags=["General"])
async def root():
    return {
        "app": "MR-Komputer API (Mending Rakit Komputer)",
        "status": "online",
        "version": "1.0.0",
        "docs_url": "/docs",
        "message": "Sistem Pendukung Keputusan Rakit PC siap digunakan."
    }


@app.get("/api/health", tags=["General"])
async def health_check():
    db_status = "connected"
    err_info = None
    component_counts = {}
    try:
        snap = CatalogCache.peek_snapshot()
        if snap is None:
            snap = await anyio.to_thread.run_sync(CatalogCache.get_snapshot)
        component_counts = dict(snap.counts)
    except Exception as exc:
        logger.exception("Health check gagal memeriksa database/cache")
        db_status = "error"
        err_info = f"{type(exc).__name__}: {str(exc)[:180]}"

    resp = {
        "status": "healthy" if db_status == "connected" else "degraded",
        "database": db_status,
        "engine": DB_BACKEND,
        "counts": component_counts
    }
    if DB_INIT_ERROR:
        db_status = "error"
        resp["db_init_error"] = DB_INIT_ERROR
    if err_info:
        resp["error"] = err_info
    return resp


@app.get("/api/keepalive", tags=["General"])
async def keepalive_ping(request: Request):
    """
    Endpoint ringan khusus Vercel Cron harian untuk menjaga aktivitas database Supabase
    tanpa memuat CatalogCache 48.716 baris. Menjalankan 1 kueri baca super ringan (< 50 byte).
    """
    cron_secret = os.getenv("CRON_SECRET", "").strip()
    if cron_secret:
        auth_header = request.headers.get("authorization", "").strip()
        if auth_header != f"Bearer {cron_secret}":
            raise HTTPException(status_code=401, detail="Unauthorized cron request")

    def _ping_db():
        db = SessionLocal()
        try:
            row = db.execute(text("SELECT key FROM system_settings LIMIT 1")).fetchone()
            return row[0] if row else "ok"
        except Exception:
            db.rollback()
            db.execute(text("SELECT 1")).scalar()
            return "select_1"
        finally:
            db.close()

    try:
        probe = await anyio.to_thread.run_sync(_ping_db)
        return {
            "status": "alive",
            "database": "connected",
            "engine": DB_BACKEND,
            "probe": str(probe),
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }
    except Exception as exc:
        logger.exception("Keepalive ping gagal menghubungi database")
        raise HTTPException(
            status_code=503,
            detail=f"Database keepalive gagal: {type(exc).__name__}",
        )


@app.get("/api/settings", tags=["General"])
async def get_system_settings():
    """
    Poin 14 Revisi 3: Mengambil pengaturan nilai kurs USD ke IDR aktif
    dari In-Memory CatalogCache (fallback aman 17000.00).
    """
    snap = CatalogCache.peek_snapshot()
    if snap is None:
        snap = await anyio.to_thread.run_sync(CatalogCache.get_snapshot)
    return dict(snap.settings)
