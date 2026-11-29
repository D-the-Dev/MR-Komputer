import os
import re
import ssl
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import declarative_base, sessionmaker
from sqlalchemy.pool import QueuePool

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

# Set database path to backend directory (fallback default SQLite)
BACKEND_DIR = Path(__file__).resolve().parent
IS_SERVERLESS = bool(os.getenv("VERCEL") or os.getenv("AWS_LAMBDA_FUNCTION_NAME"))
DB_PATH = Path("/tmp/mr_komputer.db") if IS_SERVERLESS else (BACKEND_DIR / "mr_komputer.db")

_raw_env_db = os.getenv("DATABASE_URL", "").strip()
if _raw_env_db.upper().startswith("DATABASE_URL="):
    _raw_env_db = _raw_env_db.split("=", 1)[1].strip()
RAW_DATABASE_URL = _raw_env_db.strip('"').strip("'").strip()
DB_INIT_ERROR = None


def _safe_env_int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip().strip('"').strip("'").strip()
    if not raw:
        return default
    try:
        return max(1, int(raw))
    except ValueError:
        return default


def _sanitize_postgres_dsn(raw_url: str, scheme: str = "postgresql") -> str:
    """
    Normalisasi DSN PostgreSQL:
    - Hapus kurung siku template Supabase user:[PASSWORD]@host bila tidak sengaja tersisa
    - Hapus query parameter non-driver (pgbouncer, connection_limit, pool_timeout, schema)
    """
    cleaned = re.sub(r"^(?:postgres|postgresql)(?:\+[a-z0-9_]+)?://", f"{scheme}://", raw_url, count=1, flags=re.IGNORECASE)
    cleaned = re.sub(r":\[([^@\]]+)\]@", r":\1@", cleaned, count=1)
    parts = urlsplit(cleaned)
    blocked_params = {"pgbouncer", "connection_limit", "pool_timeout", "schema"}
    filtered_q = [
        (k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if k.lower() not in blocked_params
    ]
    return urlunsplit((scheme, parts.netloc, parts.path, urlencode(filtered_q), parts.fragment))


def _build_postgres_engine(raw_url: str, pool_size: int, max_overflow: int):
    """Pilih driver PostgreSQL paling kompatibel yang tersedia di sistem (psycopg v3 -> psycopg2 -> pg8000)."""
    is_remote = "localhost" not in raw_url and "127.0.0.1" not in raw_url
    errors = []

    # 1. Prioritas Utama: psycopg v3 (Direkomendasikan Vercel Serverless & mendukung PgBouncer via prepare_threshold=None)
    try:
        import psycopg  # noqa: F401
        dsn = _sanitize_postgres_dsn(raw_url, scheme="postgresql+psycopg")
        c_args = {"prepare_threshold": None}
        if is_remote:
            if "sslmode=" not in dsn:
                c_args["sslmode"] = "require"
            if "gssencmode=" not in dsn:
                c_args["gssencmode"] = "disable"
        return create_engine(
            dsn,
            poolclass=QueuePool,
            pool_size=pool_size,
            max_overflow=max_overflow,
            pool_timeout=15,
            pool_recycle=1800,
            pool_pre_ping=True,
            connect_args=c_args,
        ), "postgresql+psycopg"
    except Exception as e1:
        errors.append(f"psycopg3={type(e1).__name__}:{e1}")

    # 2. Fallback: psycopg2-binary
    try:
        import psycopg2  # noqa: F401
        dsn = _sanitize_postgres_dsn(raw_url, scheme="postgresql+psycopg2")
        c_args = {}
        if is_remote:
            if "sslmode=" not in dsn:
                c_args["sslmode"] = "require"
            if "gssencmode=" not in dsn:
                c_args["gssencmode"] = "disable"
        return create_engine(
            dsn,
            poolclass=QueuePool,
            pool_size=pool_size,
            max_overflow=max_overflow,
            pool_timeout=15,
            pool_recycle=1800,
            pool_pre_ping=True,
            connect_args=c_args,
        ), "postgresql+psycopg2"
    except Exception as e2:
        errors.append(f"psycopg2={type(e2).__name__}:{e2}")

    # 3. Fallback Murni Python (Zero C-Extension): pg8000
    try:
        import pg8000  # noqa: F401
        dsn = _sanitize_postgres_dsn(raw_url, scheme="postgresql+pg8000")
        # Hapus sslmode/gssencmode dari query string karena pg8000 memakai objek ssl_context
        parts = urlsplit(dsn)
        q_clean = [(k, v) for k, v in parse_qsl(parts.query) if k.lower() not in {"sslmode", "gssencmode"}]
        dsn = urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(q_clean), parts.fragment))
        c_args = {}
        if is_remote:
            ssl_ctx = ssl.create_default_context()
            ssl_ctx.check_hostname = False
            ssl_ctx.verify_mode = ssl.CERT_NONE
            c_args["ssl_context"] = ssl_ctx
        return create_engine(
            dsn,
            poolclass=QueuePool,
            pool_size=pool_size,
            max_overflow=max_overflow,
            pool_timeout=15,
            pool_recycle=1800,
            pool_pre_ping=True,
            connect_args=c_args,
        ), "postgresql+pg8000"
    except Exception as e3:
        errors.append(f"pg8000={type(e3).__name__}:{e3}")

    raise RuntimeError(" | ".join(errors))


_IS_POOLER_URL = ":6543" in RAW_DATABASE_URL or "pooler.supabase.com" in RAW_DATABASE_URL
_DEFAULT_POOL_SIZE = 2 if (IS_SERVERLESS or _IS_POOLER_URL) else 15
_DEFAULT_MAX_OVERFLOW = 3 if (IS_SERVERLESS or _IS_POOLER_URL) else 25

DB_POOL_SIZE = _safe_env_int("DB_POOL_SIZE", _DEFAULT_POOL_SIZE)
DB_MAX_OVERFLOW = _safe_env_int("DB_MAX_OVERFLOW", _DEFAULT_MAX_OVERFLOW)

if re.match(r"^(?:postgres|postgresql)(?:\+[a-z0-9_]+)?://", RAW_DATABASE_URL, flags=re.IGNORECASE):
    try:
        engine, DB_BACKEND = _build_postgres_engine(RAW_DATABASE_URL, DB_POOL_SIZE, DB_MAX_OVERFLOW)
    except Exception as exc:
        DB_INIT_ERROR = f"{type(exc).__name__}: {str(exc)[:240]}"
        DB_BACKEND = "error"
        engine = create_engine(f"sqlite:///{DB_PATH}", connect_args={"check_same_thread": False})
else:
    DB_BACKEND = "sqlite"
    SQLALCHEMY_DATABASE_URL = RAW_DATABASE_URL if RAW_DATABASE_URL.startswith("sqlite:") else f"sqlite:///{DB_PATH}"
    engine = create_engine(
        SQLALCHEMY_DATABASE_URL,
        poolclass=QueuePool,
        pool_size=max(20, DB_POOL_SIZE),
        max_overflow=max(40, DB_MAX_OVERFLOW),
        pool_timeout=15,
        connect_args={"check_same_thread": False, "timeout": 15},
    )

    @event.listens_for(engine, "connect")
    def _configure_sqlite_pragmas(dbapi_conn, _connection_record):
        cursor = dbapi_conn.cursor()
        try:
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA synchronous=NORMAL;")
            cursor.execute("PRAGMA busy_timeout=5000;")
            cursor.execute("PRAGMA cache_size=-32000;")
            cursor.execute("PRAGMA temp_store=MEMORY;")
        finally:
            cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def _ensure_indexes():
    """Tambahkan index harga & komposit pada database yang sudah ada (idempoten)."""
    index_ddl = [
        "CREATE INDEX IF NOT EXISTS ix_cpus_price ON cpus (price)",
        "CREATE INDEX IF NOT EXISTS ix_cpus_socket_price ON cpus (socket, price)",
        "CREATE INDEX IF NOT EXISTS ix_motherboards_price ON motherboards (price)",
        "CREATE INDEX IF NOT EXISTS ix_mobos_sock_ddr_price ON motherboards (socket, ddr_type, price)",
        "CREATE INDEX IF NOT EXISTS ix_video_cards_price ON video_cards (price)",
        "CREATE INDEX IF NOT EXISTS ix_gpus_tdp_len_price ON video_cards (tdp, length, price)",
        "CREATE INDEX IF NOT EXISTS ix_memories_price ON memories (price)",
        "CREATE INDEX IF NOT EXISTS ix_mems_ddr_gb_price ON memories (speed_type, total_gb, price)",
        "CREATE INDEX IF NOT EXISTS ix_power_supplies_price ON power_supplies (price)",
        "CREATE INDEX IF NOT EXISTS ix_psus_watt_price ON power_supplies (wattage, price)",
        "CREATE INDEX IF NOT EXISTS ix_cases_price ON cases (price)",
        "CREATE INDEX IF NOT EXISTS ix_cases_gpu_price ON cases (max_gpu_length, price)",
        "CREATE INDEX IF NOT EXISTS ix_cpu_coolers_price ON cpu_coolers (price)",
        "CREATE INDEX IF NOT EXISTS ix_coolers_type_tdp_price ON cpu_coolers (cooler_type, tdp_rating, price)",
        "CREATE INDEX IF NOT EXISTS ix_storages_price ON storages (price)",
        "CREATE INDEX IF NOT EXISTS ix_storages_type_cap_price ON storages (type, capacity, price)",
        "CREATE INDEX IF NOT EXISTS ix_wireless_cards_price ON wireless_cards (price)",
        "CREATE INDEX IF NOT EXISTS ix_case_fans_price ON case_fans (price)",
    ]
    with engine.begin() as conn:
        for stmt in index_ddl:
            try:
                conn.execute(text(stmt))
            except Exception:
                pass


def get_db():
    """Dependency for providing database sessions to FastAPI routes."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db():
    """Create all tables and performance indexes defined in models."""
    import models  # noqa: F401
    Base.metadata.create_all(bind=engine)
    _ensure_indexes()
