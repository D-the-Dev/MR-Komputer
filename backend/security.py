import os
import threading
import time
from collections import deque
from typing import Deque, Dict
from fastapi import HTTPException, Request, status

# Lock global agar proses berat Admin (seed & sync harga pasar) tidak tumpang-tindih
admin_heavy_task_lock = threading.Lock()


def is_rate_limit_enabled() -> bool:
    return os.getenv("RATE_LIMIT_ENABLED", "true").strip().lower() != "false"


def get_client_ip(request: Request) -> str:
    """
    Mengambil alamat IP klien secara aman (mendukung reverse proxy seperti Vercel/Render/Railway/Nginx).
    Memakai entri pertama pada X-Forwarded-For jika valid, dengan panjang dibatasi agar kebal header spoofing ekstrem.
    """
    xff = request.headers.get("x-forwarded-for") or request.headers.get("X-Forwarded-For")
    if xff:
        first_ip = xff.split(",")[0].strip()
        if first_ip:
            return first_ip[:64]

    x_real = request.headers.get("x-real-ip") or request.headers.get("X-Real-IP")
    if x_real:
        cleaned = x_real.strip()
        if cleaned:
            return cleaned[:64]

    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return "unknown"


class SlidingWindowRateLimiter:
    """
    Rate limiter in-memory berbasis sliding-window per IP (thread-safe & zero external dependency).
    Dilengkapi pembersihan otomatis agar penggunaan RAM tetap terkendali pada ribuan IP unik.
    """

    def __init__(self, max_requests: int, window_seconds: int, scope: str):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.scope = scope
        self._lock = threading.Lock()
        self._buckets: Dict[str, Deque[float]] = {}
        self._ops_since_gc = 0

    def check(self, request: Request) -> None:
        if not is_rate_limit_enabled():
            return

        client_ip = get_client_ip(request)
        now = time.monotonic()
        cutoff = now - self.window_seconds

        with self._lock:
            self._ops_since_gc += 1
            if self._ops_since_gc >= 500 or len(self._buckets) > 5000:
                self._prune_stale(cutoff)
                self._ops_since_gc = 0

            bucket = self._buckets.get(client_ip)
            if bucket is None:
                bucket = deque()
                self._buckets[client_ip] = bucket

            while bucket and bucket[0] <= cutoff:
                bucket.popleft()

            if len(bucket) >= self.max_requests:
                retry_after = max(1, int(self.window_seconds - (now - bucket[0])) + 1)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Terlalu banyak permintaan dari IP Anda. Silakan coba beberapa saat lagi.",
                    headers={"Retry-After": str(retry_after)}
                )

            bucket.append(now)

    def _prune_stale(self, cutoff: float) -> None:
        stale_keys = [
            ip for ip, dq in self._buckets.items()
            if not dq or dq[-1] <= cutoff
        ]
        for key in stale_keys:
            self._buckets.pop(key, None)

    def clear(self) -> None:
        with self._lock:
            self._buckets.clear()
            self._ops_since_gc = 0


_login_limiter = SlidingWindowRateLimiter(max_requests=8, window_seconds=60, scope="admin_login")
_request_form_limiter = SlidingWindowRateLimiter(max_requests=5, window_seconds=600, scope="component_request")
_recommend_limiter = SlidingWindowRateLimiter(max_requests=40, window_seconds=60, scope="recommend")
_public_read_limiter = SlidingWindowRateLimiter(max_requests=180, window_seconds=60, scope="public_read")


async def rate_limit_login(request: Request) -> None:
    _login_limiter.check(request)


async def rate_limit_component_request(request: Request) -> None:
    _request_form_limiter.check(request)


async def rate_limit_recommend(request: Request) -> None:
    _recommend_limiter.check(request)


async def rate_limit_public_read(request: Request) -> None:
    _public_read_limiter.check(request)


def reset_all_rate_limiters() -> None:
    for limiter in (_login_limiter, _request_form_limiter, _recommend_limiter, _public_read_limiter):
        limiter.clear()
