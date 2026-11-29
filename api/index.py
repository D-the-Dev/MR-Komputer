import sys
import traceback
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

try:
    from main import app  # noqa: F401
except Exception as exc:
    from fastapi import FastAPI
    from fastapi.responses import JSONResponse

    _err_type = type(exc).__name__
    _err_msg = str(exc)[:300]
    traceback.print_exc(file=sys.stderr)

    app = FastAPI(title="MR-Komputer Diagnostic Fallback")

    @app.api_route("/{full_path:path}", methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"])
    async def startup_diagnostic(full_path: str):
        return JSONResponse(
            status_code=500,
            content={
                "status": "startup_error",
                "error_type": _err_type,
                "detail": _err_msg,
            },
        )
