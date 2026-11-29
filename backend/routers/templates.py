import anyio
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Response, status

from schemas import QuickTemplateResponse
from security import rate_limit_public_read
from services.catalog_cache import CatalogCache

router = APIRouter(prefix="/api/templates", tags=["Quick Templates"])


async def _get_snap_async():
    snap = CatalogCache.peek_snapshot()
    if snap is None:
        snap = await anyio.to_thread.run_sync(CatalogCache.get_snapshot)
    return snap


@router.get("", response_model=List[QuickTemplateResponse], dependencies=[Depends(rate_limit_public_read)])
async def get_all_templates(response: Response):
    """Mengambil daftar template rakitan PC cepat siap pakai (cached)."""
    response.headers["Cache-Control"] = "public, max-age=30"
    snap = await _get_snap_async()
    return list(snap.templates)


@router.get("/{id}", response_model=QuickTemplateResponse, dependencies=[Depends(rate_limit_public_read)])
async def get_template_by_id(id: int, response: Response):
    """Mengambil rincian template rakitan PC berdasarkan ID (cached)."""
    response.headers["Cache-Control"] = "public, max-age=30"
    snap = await _get_snap_async()
    tpl = snap.templates_by_id.get(id)
    if not tpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Template dengan ID {id} tidak ditemukan"
        )
    return tpl
