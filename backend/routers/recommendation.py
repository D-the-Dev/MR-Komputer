import anyio
import json
import logging
from fastapi import APIRouter, Depends, HTTPException, status

from schemas import (
    RecommendationRequest, RecommendationResponse,
    DiagnosisRequest, DiagnosisResponse
)
from services.catalog_cache import CatalogCache
from services.recommendation_engine import RecommendationEngine
from security import rate_limit_recommend

logger = logging.getLogger("mr_komputer.recommendation")

router = APIRouter(prefix="/api", tags=["Recommendation & Diagnosis"])


@router.post("/recommend", response_model=RecommendationResponse, dependencies=[Depends(rate_limit_recommend)])
async def get_pc_recommendation(request: RecommendationRequest):
    """
    Endpoint utama Sistem Pendukung Keputusan (DSS) MR-Komputer.
    Membaca langsung dari In-Memory CatalogCache & LRU RecommendationCache tanpa overhead sesi SQL per request.
    """
    try:
        snap = CatalogCache.peek_snapshot()
        if snap is not None:
            cache_key = (
                snap.version,
                json.dumps(request.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))
            )
            cached_resp = CatalogCache.get_recommend_cached(cache_key)
            if cached_resp is not None:
                return cached_resp.model_copy(deep=True)
        return await anyio.to_thread.run_sync(RecommendationEngine.generate_recommendation, request, None)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Gagal mengkalkulasi rekomendasi SPK")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Terjadi kesalahan internal saat mengkalkulasi rekomendasi rakitan. Silakan coba lagi."
        )


@router.post("/diagnose", response_model=DiagnosisResponse, dependencies=[Depends(rate_limit_recommend)])
async def diagnose_custom_build(request: DiagnosisRequest):
    """
    Endpoint diagnosis kompatibilitas dan kelistrikan untuk komponen pilihan sendiri.
    """
    try:
        return await anyio.to_thread.run_sync(RecommendationEngine.diagnose_build, request, None)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Gagal memeriksa diagnosis sistem")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Terjadi kesalahan internal saat memeriksa diagnosis sistem."
        )
