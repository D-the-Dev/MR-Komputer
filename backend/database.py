import os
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


def _sanitize_postgres_dsn(raw_url: str) -> str:
    """Normalisasi DSN PostgreSQL & hapus query parameter non-libpq (mis. pgbouncer=true)."""
    normalized = raw_url.replace("postgres://", "postgresql://", 1)
    parts = urlsplit(normalized)
    blocked_params = {"pgbouncer", "connection_limit", "pool_timeout", "schema"}
    filtered_q = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k.lower() not in blocked_params]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(filtered_q), parts.fragment))


_IS_POOLER_URL = ":6543" in RAW_DATABASE_URL or "pooler.supabase.com" in RAW_DATABASE_URL
_DEFAULT_POOL_SIZE = 2 if (IS_SERVERLESS or _IS_POOLER_URL) else 15
_DEFAULT_MAX_OVERFLOW = 3 if (IS_SERVERLESS or _IS_POOLER_URL) else 25

DB_POOL_SIZE = _safe_env_int("DB_POOL_SIZE", _DEFAULT_POOL_SIZE)
DB_MAX_OVERFLOW = _safe_env_int("DB_MAX_OVERFLOW", _DEFAULT_MAX_OVERFLOW)

if RAW_DATABASE_URL.startswith("postgres://") or RAW_DATABASE_URL.startswith("postgresql://"):
    DB_BACKEND = "postgresql"
    SQLALCHEMY_DATABASE_URL = _sanitize_postgres_dsn(RAW_DATABASE_URL)
    connect_args = {}
    is_remote_pg = "localhost" not in SQLALCHEMY_DATABASE_URL and "127.0.0.1" not in SQLALCHEMY_DATABASE_URL
    if is_remote_pg:
        if "sslmode=" not in SQLALCHEMY_DATABASE_URL:
            connect_args["sslmode"] = "require"
        if "gssencmode=" not in SQLALCHEMY_DATABASE_URL:
            connect_args["gssencmode"] = "disable"
    try:
        engine = create_engine(
            SQLALCHEMY_DATABASE_URL,
            poolclass=QueuePool,
            pool_size=DB_POOL_SIZE,
            max_overflow=DB_MAX_OVERFLOW,
            pool_timeout=15,
            pool_recycle=1800,
            pool_pre_ping=True,
            connect_args=connect_args,
        )
    except Exception as exc:
        DB_INIT_ERROR = f"{type(exc).__name__}: {str(exc)[:160]}"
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
