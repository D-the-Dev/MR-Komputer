import anyio
import re
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from database import get_db, SessionLocal
from models import (
    CPU, Motherboard, VideoCard, Memory, PowerSupply,
    Case, CPUCooler, Storage, WirelessCard, CaseFan, ComponentRequest
)
from schemas import PaginatedResponse, ComponentRequestCreate, ComponentRequestResponse
from security import rate_limit_public_read, rate_limit_component_request
from services.catalog_cache import CatalogCache, CANONICAL_TYPES, SEARCH_CATEGORIES

router = APIRouter(prefix="/api/components", tags=["Components"])


async def _get_snap_async():
    snap = CatalogCache.peek_snapshot()
    if snap is None:
        snap = await anyio.to_thread.run_sync(CatalogCache.get_snapshot)
    return snap

ALLOWED_REQUEST_CATEGORIES = {
    "cpu", "vga", "motherboard", "ram", "storage", "psu", "casing", "cooler", "wireless"
}

DANGEROUS_SQL_XSS_REGEX = re.compile(
    r"(\b(SELECT|INSERT|UPDATE|DELETE|DROP|UNION|ALTER|EXEC|DECLARE|TRUNCATE)\b|--|/\*|\*/|;|\bOR\s+1\s*=\s*1|javascript:|onerror\s*=|onload\s*=)",
    re.IGNORECASE
)


def sanitize_user_text(val: Optional[str], max_len: int = 120, field_label: str = "Input") -> Optional[str]:
    """
    Poin 6 Revisi 4: Sanitasi ketat input teks pengguna dari potensi celah
    XSS (HTML/Script Tag Injection) dan pola berbahaya SQL Injection.
    """
    if val is None:
        return None
    raw = str(val).strip()
    if not raw:
        return None

    # Tolak jika terdeteksi tag <script> atau pola SQL Injection berbahaya
    if re.search(r"<\s*script", raw, re.IGNORECASE) or DANGEROUS_SQL_XSS_REGEX.search(raw):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{field_label} mengandung karakter atau pola perintah berbahaya yang ditolak oleh sistem keamanan."
        )

    # Bersihkan seluruh tag HTML jika ada
    cleaned = re.sub(r"<[^>]*>", "", raw).strip()

    if len(cleaned) > max_len:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{field_label} terlalu panjang (maksimal {max_len} karakter)."
        )

    return cleaned

# Model mapping dictionary
COMPONENT_MODELS = {
    "cpu": CPU,
    "cpus": CPU,
    "motherboard": Motherboard,
    "motherboards": Motherboard,
    "mobo": Motherboard,
    "video-card": VideoCard,
    "video_card": VideoCard,
    "gpu": VideoCard,
    "gpus": VideoCard,
    "vga": VideoCard,
    "memory": Memory,
    "ram": Memory,
    "memories": Memory,
    "power-supply": PowerSupply,
    "power_supply": PowerSupply,
    "psu": PowerSupply,
    "psus": PowerSupply,
    "case": Case,
    "cases": Case,
    "casing": Case,
    "chassis": Case,
    "cpu-cooler": CPUCooler,
    "cpu_cooler": CPUCooler,
    "cooler": CPUCooler,
    "coolers": CPUCooler,
    "storage": Storage,
    "storages": Storage,
    "internal-hard-drive": Storage,
    "hard-drive": Storage,
    "ssd": Storage,
    "wireless-card": WirelessCard,
    "wireless_card": WirelessCard,
    "wireless-network-card": WirelessCard,
    "wireless": WirelessCard,
    "wifi": WirelessCard,
    "case-fan": CaseFan,
    "case_fan": CaseFan,
    "fan": CaseFan,
    "fans": CaseFan
}


def get_model_or_404(comp_type: str):
    key = comp_type.lower().strip()
    if key not in COMPONENT_MODELS:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Tipe komponen '{comp_type}' tidak ditemukan. Tipe yang didukung: cpu, motherboard, video-card, memory, power-supply, case, cpu-cooler, storage, wireless-card, case-fan"
        )
    return COMPONENT_MODELS[key]


@router.get("/builder-options", dependencies=[Depends(rate_limit_public_read)])
async def get_builder_options():
    """
    Batch endpoint 1-request untuk memuat seluruh opsi dropdown Wizard Builder (cpu, vga, motherboard, ram, storage, psu, casing).
    Mengembalikan bytes JSON siap-kirim langsung dari In-Memory CatalogCache dalam < 1 ms tanpa serialisasi ulang.
    """
    snap = await _get_snap_async()
    return Response(
        content=snap.builder_options_json,
        media_type="application/json",
        headers={"Cache-Control": "public, max-age=30"}
    )


@router.get("/search", dependencies=[Depends(rate_limit_public_read)])
async def search_components(
    response: Response,
    q: str = Query(..., min_length=2, description="Kata kunci pencarian"),
    limit: int = Query(20, ge=1, le=100),
):
    """Pencarian global di seluruh tabel komponen PC (bebas harga 0 & bebas duplikat nama) melalui CatalogCache."""
    response.headers["Cache-Control"] = "public, max-age=30"
    snap = await _get_snap_async()
    q_low = q.strip().lower()
    results = []

    for type_name, cat_key in SEARCH_CATEGORIES:
        items = snap.dedup_popular_by_cat.get(cat_key, ())
        type_added = 0
        for item in items:
            name_match = q_low in (item.name or "").lower()
            chip_match = q_low in (getattr(item, "chipset", None) or "").lower() if cat_key == "video_card" else False
            if not (name_match or chip_match):
                continue
            results.append({
                "component_type": type_name,
                "id": item.id,
                "name": item.name,
                "price": item.price,
                "details": snap.dicts_by_cat_id[cat_key][item.id],
            })
            type_added += 1
            if type_added >= 5 or len(results) >= limit:
                break
        if len(results) >= limit:
            break

    sliced = results[:limit]
    return {
        "query": q,
        "count": len(sliced),
        "results": sliced
    }


@router.post(
    "/request",
    response_model=ComponentRequestResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit_component_request)]
)
def create_component_request(
    payload: ComponentRequestCreate,
    db: Session = Depends(get_db)
):
    """
    Poin 11 Revisi 3 & Poin 6 Revisi 4: Endpoint publik bagi pengguna untuk mengajukan permintaan (feedback)
    penambahan komponen PC baru yang belum ada di dalam basis data kepada Admin, dilengkapi
    proteksi sanitasi Anti-SQL Injection, Anti-XSS, dan pembatasan antrean pending.
    """
    from datetime import datetime

    pending_count = db.query(ComponentRequest).filter(ComponentRequest.status == "pending").count()
    if pending_count >= 500:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Antrean permintaan komponen sedang penuh. Silakan coba lagi setelah Admin meninjau antrean yang ada."
        )

    cat = (payload.category or "cpu").strip().lower()
    if cat not in ALLOWED_REQUEST_CATEGORIES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Kategori '{cat}' tidak valid. Pilih salah satu dari: {', '.join(sorted(ALLOWED_REQUEST_CATEGORIES))}"
        )

    comp_name = sanitize_user_text(payload.component_name, max_len=120, field_label="Nama komponen")
    if not comp_name or len(comp_name) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nama komponen wajib diisi (minimal 2 karakter)."
        )

    clean_brand = sanitize_user_text(payload.brand, max_len=60, field_label="Merek / Brand")
    clean_notes = sanitize_user_text(payload.notes, max_len=400, field_label="Catatan spesifikasi")

    est_price = payload.estimated_price_idr
    if est_price is not None and (est_price < 0 or est_price > 500_000_000):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Perkiraan harga tidak wajar."
        )

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    new_req = ComponentRequest(
        category=cat,
        component_name=comp_name,
        brand=clean_brand,
        estimated_price_idr=est_price,
        notes=clean_notes,
        status="pending",
        created_at=now_str
    )
    db.add(new_req)
    db.commit()
    db.refresh(new_req)
    return new_req


@router.get("/{type}", response_model=PaginatedResponse, dependencies=[Depends(rate_limit_public_read)])
async def list_components(
    type: str,
    response: Response,
    page: int = Query(1, ge=1, description="Nomor halaman"),
    page_size: int = Query(20, ge=1, le=250, description="Jumlah item per halaman"),
    search: Optional[str] = Query(None, description="Cari berdasarkan nama"),
    min_price: Optional[float] = Query(None, ge=0),
    max_price: Optional[float] = Query(None, ge=0),
    socket: Optional[str] = Query(None, description="Filter socket untuk CPU/Motherboard"),
    ddr_type: Optional[str] = Query(None, description="Filter tipe DDR untuk RAM/Motherboard"),
    form_factor: Optional[str] = Query(None, description="Filter form factor Motherboard/Case/Storage"),
    chipset: Optional[str] = Query(None, description="Filter chipset VGA"),
    sort_by: Optional[str] = Query(None, description="popularity, price_asc, price_desc, name_asc, name_desc"),
):
    """
    Ambil daftar komponen dengan paginasi, pencarian, dan filter spesifikasi via CatalogCache.
    """
    get_model_or_404(type)
    response.headers["Cache-Control"] = "public, max-age=30"

    cat_key = CANONICAL_TYPES[type.lower().strip()]
    snap = await _get_snap_async()
    cache_key = (
        snap.version,
        cat_key,
        page,
        page_size,
        (search or "").strip().lower(),
        min_price,
        max_price,
        (socket or "").strip().lower(),
        (ddr_type or "").strip().lower(),
        (form_factor or "").strip().lower(),
        (chipset or "").strip().lower(),
        sort_by or "popularity",
    )
    cached_page = CatalogCache.get_query_cached(cache_key)
    if cached_page is not None:
        return cached_page

    items = snap.dedup_popular_by_cat.get(cat_key, ())

    if search or min_price is not None or max_price is not None or socket or ddr_type or form_factor or chipset:
        s_term = (search or "").strip().lower()
        sock_term = (socket or "").strip().lower()
        ddr_term = (ddr_type or "").strip().lower()
        ff_term = (form_factor or "").strip().lower()
        chip_term = (chipset or "").strip().lower()
        filtered = []
        for item in items:
            if s_term:
                in_name = s_term in (item.name or "").lower()
                in_chip = hasattr(item, "chipset") and s_term in (getattr(item, "chipset", None) or "").lower()
                if not (in_name or in_chip):
                    continue
            p_val = item.price or 0.0
            if min_price is not None and p_val < min_price:
                continue
            if max_price is not None and p_val > max_price:
                continue
            if sock_term and hasattr(item, "socket"):
                if sock_term not in (getattr(item, "socket", None) or "").lower():
                    continue
            if ddr_term:
                if hasattr(item, "ddr_type"):
                    if ddr_term not in (getattr(item, "ddr_type", None) or "").lower():
                        continue
                elif hasattr(item, "speed_type"):
                    if ddr_term not in (getattr(item, "speed_type", None) or "").lower():
                        continue
            if ff_term:
                if hasattr(item, "form_factor"):
                    if ff_term not in (getattr(item, "form_factor", None) or "").lower():
                        continue
                elif hasattr(item, "type") and cat_key == "case":
                    if ff_term not in (getattr(item, "type", None) or "").lower():
                        continue
            if chip_term and hasattr(item, "chipset"):
                if chip_term not in (getattr(item, "chipset", None) or "").lower():
                    continue
            filtered.append(item)
        items = filtered

    if sort_by == "price_asc":
        items = sorted(items, key=lambda x: (x.price or 0.0, (x.name or "").lower()))
    elif sort_by == "price_desc":
        items = sorted(items, key=lambda x: (-(x.price or 0.0), (x.name or "").lower()))
    elif sort_by == "name_asc":
        items = sorted(items, key=lambda x: (x.name or "").lower())
    elif sort_by == "name_desc":
        items = sorted(items, key=lambda x: (x.name or "").lower(), reverse=True)

    total = len(items)
    offset = (page - 1) * page_size
    page_items = items[offset:offset + page_size]
    total_pages = (total + page_size - 1) // page_size if page_size > 0 else 1

    dict_map = snap.dicts_by_cat_id[cat_key]
    items_dicts = [dict_map[item.id] for item in page_items]

    result = PaginatedResponse(
        items=items_dicts,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages
    )
    CatalogCache.set_query_cached(cache_key, result)
    return result


@router.get("/{type}/{id}", dependencies=[Depends(rate_limit_public_read)])
async def get_component_detail(
    type: str,
    id: int,
    response: Response,
):
    """Ambil rincian spesifikasi lengkap satu komponen berdasarkan ID."""
    model = get_model_or_404(type)
    response.headers["Cache-Control"] = "public, max-age=30"

    cat_key = CANONICAL_TYPES[type.lower().strip()]
    snap = await _get_snap_async()
    cached_dict = snap.dicts_by_cat_id.get(cat_key, {}).get(id)
    if cached_dict is not None:
        return cached_dict

    def _fetch_fallback():
        local_db = SessionLocal()
        try:
            item = local_db.query(model).filter(model.id == id).first()
            return {k: v for k, v in item.__dict__.items() if not k.startswith("_")} if item else None
        finally:
            local_db.close()

    item_dict = await anyio.to_thread.run_sync(_fetch_fallback)
    if item_dict is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Komponen {type} dengan ID {id} tidak ditemukan"
        )
    return item_dict
