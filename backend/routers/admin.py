import json
import math
import os
import re
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status, Request
from sqlalchemy.orm import Session
from sqlalchemy import asc, desc

from database import get_db
from models import (
    Admin, QuickTemplate, CPU, Motherboard, VideoCard,
    Memory, PowerSupply, Case, CPUCooler, Storage, WirelessCard, CaseFan,
    ComponentRequest, SystemSetting
)
from schemas import (
    Token, AdminResponse,
    QuickTemplateCreate, QuickTemplateResponse, PaginatedResponse,
    ComponentRequestResponse, ComponentRequestStatusUpdate,
    ExchangeRateUpdate, SystemSettingsResponse
)
from auth.auth_handler import (
    verify_password, create_access_token, get_current_admin, get_password_hash,
    is_supabase_auth_enabled
)
from routers.components import COMPONENT_MODELS, get_model_or_404
from security import rate_limit_login, admin_heavy_task_lock
from services.catalog_cache import CatalogCache

router = APIRouter(prefix="/api/admin", tags=["Admin Management"])

_NON_NEGATIVE_FIELDS = (
    "price", "tdp", "wattage", "capacity", "core_count", "memory",
    "total_gb", "tdp_rating", "core_clock", "boost_clock", "speed_mhz",
    "modules_count", "module_size_gb", "memory_slots", "max_memory",
    "length", "size"
)


def _extract_number(val: Any) -> Optional[float]:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        num = float(val)
        return None if (math.isnan(num) or math.isinf(num)) else num
    match = re.search(r"(-?\d+(?:\.\d+)?)", str(val))
    if not match:
        return None
    num = float(match.group(1))
    return None if (math.isnan(num) or math.isinf(num)) else num


def _validate_admin_component_payload(raw_data: Dict[str, Any], mapped_data: Dict[str, Any], is_create: bool) -> None:
    """Validasi field wajib dan tolak nilai numerik negatif atau non-finit dari Admin UI."""
    if is_create or "name" in raw_data:
        name_val = str(mapped_data.get("name") or "").strip()
        if len(name_val) < 2:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Nama komponen wajib diisi (minimal 2 karakter)."
            )

    for field in _NON_NEGATIVE_FIELDS:
        if field in mapped_data and mapped_data[field] is not None:
            val = mapped_data[field]
            if isinstance(val, (int, float)):
                if math.isnan(float(val)) or math.isinf(float(val)) or float(val) < 0:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Nilai '{field}' tidak boleh negatif atau tidak valid."
                    )
        if field in raw_data and raw_data[field] is not None:
            raw_num = _extract_number(raw_data[field])
            if raw_num is not None and raw_num < 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Nilai '{field}' tidak boleh negatif."
                )


def map_admin_component_payload(comp_type: str, raw_data: Dict[str, Any]) -> Dict[str, Any]:
    """
    Poin 29 & Poin 13 Revisi 3: Memetakan seluruh payload form spesifikasi lengkap dari
    AdminDashboard.jsx ke kolom SQLAlchemy yang sesuai di models.py untuk semua 9 kategori.
    """
    data = dict(raw_data or {})
    t = comp_type.lower().strip()

    # Pastikan nama menyertakan brand jika brand diinput terpisah namun belum ada di nama
    name = str(data.get("name") or "").strip()
    brand = str(data.get("brand") or "").strip()
    if brand and name and brand.lower() not in name.lower():
        data["name"] = f"{brand} {name}"

    if "price" in data and data.get("price") is not None:
        p_num = _extract_number(data.get("price"))
        if p_num is not None:
            data["price"] = round(float(p_num), 2)

    if t == "cpu":
        if "cores" in data and ("core_count" not in data or data.get("core_count") is None):
            num = _extract_number(data.get("cores"))
            if num is not None:
                data["core_count"] = int(num)
        elif "core_count" in data:
            num = _extract_number(data.get("core_count"))
            data["core_count"] = int(num) if num is not None else None

        if "base_clock" in data and ("core_clock" not in data or data.get("core_clock") is None):
            num = _extract_number(data.get("base_clock"))
            if num is not None:
                data["core_clock"] = float(num)
        elif "core_clock" in data:
            num = _extract_number(data.get("core_clock"))
            data["core_clock"] = float(num) if num is not None else None

        if "boost_clock" in data:
            num = _extract_number(data.get("boost_clock"))
            data["boost_clock"] = float(num) if num is not None else None

        if "tdp" in data:
            num = _extract_number(data.get("tdp"))
            data["tdp"] = int(num) if num is not None else None

        if "graphics" in data:
            g_val = str(data.get("graphics") or "").strip()
            if g_val.lower() in ["", "none", "tidak ada", "tanpa igpu", "no", "false"]:
                data["graphics"] = None
            else:
                data["graphics"] = g_val

    elif t in ["vga", "gpu", "video_card", "video-card"]:
        if "vram" in data and ("memory" not in data or data.get("memory") is None):
            num = _extract_number(data.get("vram"))
            if num is not None:
                data["memory"] = int(num)
        elif "memory" in data:
            num = _extract_number(data.get("memory"))
            data["memory"] = int(num) if num is not None else None

        if "length_mm" in data and ("length" not in data or data.get("length") is None):
            num = _extract_number(data.get("length_mm"))
            if num is not None:
                data["length"] = float(num)
        elif "length" in data:
            num = _extract_number(data.get("length"))
            data["length"] = float(num) if num is not None else None

        if "core_clock" in data:
            num = _extract_number(data.get("core_clock"))
            data["core_clock"] = int(num) if num is not None else None
        if "boost_clock" in data:
            num = _extract_number(data.get("boost_clock"))
            data["boost_clock"] = int(num) if num is not None else None
        if "tdp" in data:
            num = _extract_number(data.get("tdp"))
            data["tdp"] = int(num) if num is not None else None

        if not data.get("chipset") and data.get("name"):
            data["chipset"] = data["name"]

    elif t in ["ram", "memory"]:
        if "modules_count" in data:
            num = _extract_number(data.get("modules_count"))
            data["modules_count"] = int(num) if num is not None else None
        if "module_size_gb" in data:
            num = _extract_number(data.get("module_size_gb"))
            data["module_size_gb"] = int(num) if num is not None else None

        if data.get("modules_count") and data.get("module_size_gb") and not data.get("total_gb"):
            data["total_gb"] = int(data["modules_count"]) * int(data["module_size_gb"])
        elif "capacity" in data and ("total_gb" not in data or data.get("total_gb") is None):
            num = _extract_number(data.get("capacity"))
            if num is not None:
                data["total_gb"] = int(num)
        elif "total_gb" in data:
            num = _extract_number(data.get("total_gb"))
            data["total_gb"] = int(num) if num is not None else None

        if "type" in data and not data.get("speed_type"):
            val_t = str(data["type"]).upper()
            if "DDR" in val_t:
                data["speed_type"] = val_t
        if not data.get("speed_type"):
            data["speed_type"] = "DDR5" if "DDR5" in str(data.get("name", "")).upper() else "DDR4"

        if "speed" in data and ("speed_mhz" not in data or data.get("speed_mhz") is None):
            num = _extract_number(data.get("speed"))
            if num is not None:
                data["speed_mhz"] = int(num)
        elif "speed_mhz" in data:
            num = _extract_number(data.get("speed_mhz"))
            data["speed_mhz"] = int(num) if num is not None else None

        if "cas_latency" in data:
            num = _extract_number(data.get("cas_latency"))
            data["cas_latency"] = int(num) if num is not None else None

        if data.get("price") and data.get("total_gb") and data["total_gb"] > 0:
            data["price_per_gb"] = round(float(data["price"]) / float(data["total_gb"]), 2)

    elif t == "motherboard":
        if "ram_type" in data and not data.get("ddr_type"):
            data["ddr_type"] = data["ram_type"]
        if "ram_slots" in data and ("memory_slots" not in data or data.get("memory_slots") is None):
            num = _extract_number(data.get("ram_slots"))
            if num is not None:
                data["memory_slots"] = int(num)
        elif "memory_slots" in data:
            num = _extract_number(data.get("memory_slots"))
            data["memory_slots"] = int(num) if num is not None else None

        if "max_ram" in data and ("max_memory" not in data or data.get("max_memory") is None):
            num = _extract_number(data.get("max_ram"))
            if num is not None:
                data["max_memory"] = int(num)
        elif "max_memory" in data:
            num = _extract_number(data.get("max_memory"))
            data["max_memory"] = int(num) if num is not None else None

        if "has_wifi" in data:
            val_w = data["has_wifi"]
            if isinstance(val_w, str):
                data["has_wifi"] = val_w.strip().lower() in ["true", "1", "ya", "yes"]
            else:
                data["has_wifi"] = bool(val_w)
        elif "wifi" in data:
            data["has_wifi"] = bool(data["wifi"])

    elif t in ["psu", "power_supply", "power-supply"]:
        if "wattage" in data:
            num = _extract_number(data.get("wattage"))
            data["wattage"] = int(num) if num is not None else None
        if not data.get("type"):
            data["type"] = "ATX"

    elif t in ["storage", "ssd", "hdd"]:
        if "capacity" in data:
            cap_str = str(data["capacity"]).upper()
            num = _extract_number(cap_str)
            if num is not None:
                if "TB" in cap_str and num < 100:
                    data["capacity"] = int(num * 1000)
                else:
                    data["capacity"] = int(num)
        if "cache" in data:
            num = _extract_number(data.get("cache"))
            data["cache"] = int(num) if num is not None else None
        if not data.get("type"):
            data["type"] = "HDD" if "HDD" in str(data.get("name", "")).upper() else "SSD"
        elif "SSD" in str(data.get("type", "")).upper():
            if "NVME" in str(data.get("type", "")).upper() and not data.get("interface"):
                data["interface"] = "M.2 PCIe 4.0 X4"
            data["type"] = "SSD"
        if data.get("price") and data.get("capacity") and data["capacity"] > 0:
            data["price_per_gb"] = round(float(data["price"]) / float(data["capacity"]), 3)

    elif t in ["cooler", "cpu_cooler", "cpu-cooler"]:
        if "tdp" in data and ("tdp_rating" not in data or not data.get("tdp_rating")):
            num = _extract_number(data.get("tdp"))
            if num is not None and num > 0:
                data["tdp_rating"] = int(num)
        elif "tdp_rating" in data:
            num = _extract_number(data.get("tdp_rating"))
            data["tdp_rating"] = int(num) if num is not None else None
        if "size" in data:
            num = _extract_number(data.get("size"))
            data["size"] = int(num) if num is not None else None
        if not data.get("cooler_type"):
            data["cooler_type"] = "liquid" if "liquid" in str(data.get("type", "")).lower() else "air"

    elif t in ["casing", "case", "chassis"]:
        if "form_factor" in data and not data.get("type"):
            ff = str(data["form_factor"])
            data["type"] = ff if "tower" in ff.lower() or "desktop" in ff.lower() else f"{ff} Mid Tower"
        if "max_gpu_length" in data:
            num = _extract_number(data.get("max_gpu_length"))
            data["max_gpu_length"] = float(num) if num is not None else 330.0
        elif not data.get("max_gpu_length"):
            data["max_gpu_length"] = 330.0
        if "internal_35_bays" in data:
            num = _extract_number(data.get("internal_35_bays"))
            data["internal_35_bays"] = int(num) if num is not None else None

    elif t in ["wireless", "wireless_card", "wifi"]:
        if "standard" in data and not data.get("protocol"):
            data["protocol"] = data["standard"]
        if not data.get("protocol"):
            data["protocol"] = "Wi-Fi 6"
        if not data.get("interface"):
            data["interface"] = "PCIe x1"

    return data


# ==========================================
# Authentication
# ==========================================

@router.post("/login", response_model=Token, dependencies=[Depends(rate_limit_login)])
async def admin_login(
    request: Request,
    db: Session = Depends(get_db)
):
    """
    Login endpoint for Admin.
    Mendukung Content-Type: application/json maupun application/x-www-form-urlencoded.
    Dinonaktifkan otomatis ketika Supabase Auth aktif kecuali ALLOW_LOCAL_ADMIN_LOGIN=true.
    """
    if is_supabase_auth_enabled() and os.getenv("ALLOW_LOCAL_ADMIN_LOGIN", "false").strip().lower() != "true":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Login lokal dinonaktifkan. Gunakan akun Admin Supabase."
        )

    username = None
    password = None

    content_type = request.headers.get("content-type", "")
    if "application/json" in content_type:
        body = await request.json()
        username = body.get("username") or body.get("email")
        password = body.get("password")
    else:
        form_data = await request.form()
        username = form_data.get("username") or form_data.get("email")
        password = form_data.get("password")

    if not username or not password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username dan password wajib diisi"
        )

    admin = db.query(Admin).filter(Admin.username == username).first()
    if not admin or not verify_password(password, admin.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Username atau password admin salah",
            headers={"WWW-Authenticate": "Bearer"},
        )

    access_token = create_access_token(data={"sub": admin.username})
    return {"access_token": access_token, "token_type": "bearer"}


@router.get("/me", response_model=AdminResponse)
def get_admin_profile(current_admin: Admin = Depends(get_current_admin)):
    """Mengambil profil admin yang sedang login."""
    return current_admin


# ==========================================
# Component Management (CRUD)
# ==========================================

@router.get("/components/{type}", response_model=PaginatedResponse)
def admin_list_components(
    type: str,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: Optional[str] = Query(None),
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Daftar komponen untuk dashboard admin dengan filter pencarian."""
    model = get_model_or_404(type)
    query = db.query(model)
    if search:
        query = query.filter(model.name.ilike(f"%{search}%"))

    total = query.count()
    items = query.order_by(model.price.is_(None), asc(model.id)).offset((page - 1) * page_size).limit(page_size).all()
    total_pages = (total + page_size - 1) // page_size if page_size > 0 else 1

    items_dicts = [
        {k: v for k, v in item.__dict__.items() if not k.startswith("_")}
        for item in items
    ]

    return PaginatedResponse(
        items=items_dicts,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages
    )


@router.post("/components/{type}", status_code=status.HTTP_201_CREATED)
def admin_create_component(
    type: str,
    data: Dict[str, Any],
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Menambah komponen baru ke basis data."""
    model = get_model_or_404(type)
    mapped_data = map_admin_component_payload(type, data)
    _validate_admin_component_payload(data, mapped_data, is_create=True)
    mapped_data.pop("id", None)

    valid_cols = {c.name for c in model.__table__.columns}
    filtered_data = {k: v for k, v in mapped_data.items() if k in valid_cols}

    new_comp = model(**filtered_data)
    db.add(new_comp)
    db.commit()
    db.refresh(new_comp)
    CatalogCache.invalidate()
    return {k: v for k, v in new_comp.__dict__.items() if not k.startswith("_")}


@router.put("/components/{type}/{id}")
def admin_update_component(
    type: str,
    id: int,
    data: Dict[str, Any],
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Memperbarui informasi atau harga komponen yang sudah ada."""
    model = get_model_or_404(type)
    item = db.query(model).filter(model.id == id).first()
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Komponen {type} dengan ID {id} tidak ditemukan"
        )

    mapped_data = map_admin_component_payload(type, data)
    _validate_admin_component_payload(data, mapped_data, is_create=False)
    valid_cols = {c.name for c in model.__table__.columns if c.name != "id"}
    for key, value in mapped_data.items():
        if key in valid_cols:
            setattr(item, key, value)

    db.commit()
    db.refresh(item)
    CatalogCache.invalidate()
    return {k: v for k, v in item.__dict__.items() if not k.startswith("_")}


@router.delete("/components/{type}/{id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_component(
    type: str,
    id: int,
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Menghapus komponen dari basis data."""
    model = get_model_or_404(type)
    item = db.query(model).filter(model.id == id).first()
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Komponen {type} dengan ID {id} tidak ditemukan"
        )
    db.delete(item)
    db.commit()
    CatalogCache.invalidate()
    return None


# ==========================================
# Quick Template Management (CRUD)
# ==========================================

@router.get("/templates", response_model=List[QuickTemplateResponse])
def admin_list_templates(
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Melihat seluruh template rakitan cepat."""
    templates = db.query(QuickTemplate).all()
    results = []
    for t in templates:
        detail = None
        try:
            detail = json.loads(t.components_json) if t.components_json else None
        except Exception:
            detail = None

        results.append(QuickTemplateResponse(
            id=t.id,
            name=t.name,
            purpose=t.purpose,
            power_tier=t.power_tier,
            components_json=t.components_json,
            components_detail=detail if isinstance(detail, list) else None,
            total_price=t.total_price,
            total_tdp=t.total_tdp,
            description=t.description
        ))
    return results


@router.post("/templates", response_model=QuickTemplateResponse, status_code=status.HTTP_201_CREATED)
def admin_create_template(
    template_in: QuickTemplateCreate,
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Membuat template rakitan baru."""
    new_template = QuickTemplate(
        name=template_in.name,
        purpose=template_in.purpose,
        power_tier=template_in.power_tier,
        components_json=template_in.components_json,
        total_price=template_in.total_price,
        total_tdp=template_in.total_tdp,
        description=template_in.description
    )
    db.add(new_template)
    db.commit()
    db.refresh(new_template)
    CatalogCache.invalidate()

    detail = None
    try:
        detail = json.loads(new_template.components_json) if new_template.components_json else None
    except Exception:
        detail = None

    return QuickTemplateResponse(
        id=new_template.id,
        name=new_template.name,
        purpose=new_template.purpose,
        power_tier=new_template.power_tier,
        components_json=new_template.components_json,
        components_detail=detail if isinstance(detail, list) else None,
        total_price=new_template.total_price,
        total_tdp=new_template.total_tdp,
        description=new_template.description
    )


@router.put("/templates/{id}", response_model=QuickTemplateResponse)
def admin_update_template(
    id: int,
    template_in: QuickTemplateCreate,
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Memperbarui template rakitan."""
    tpl = db.query(QuickTemplate).filter(QuickTemplate.id == id).first()
    if not tpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Template dengan ID {id} tidak ditemukan"
        )

    tpl.name = template_in.name
    tpl.purpose = template_in.purpose
    tpl.power_tier = template_in.power_tier
    tpl.components_json = template_in.components_json
    tpl.total_price = template_in.total_price
    tpl.total_tdp = template_in.total_tdp
    tpl.description = template_in.description

    db.commit()
    db.refresh(tpl)
    CatalogCache.invalidate()

    detail = None
    try:
        detail = json.loads(tpl.components_json) if tpl.components_json else None
    except Exception:
        detail = None

    return QuickTemplateResponse(
        id=tpl.id,
        name=tpl.name,
        purpose=tpl.purpose,
        power_tier=tpl.power_tier,
        components_json=tpl.components_json,
        components_detail=detail if isinstance(detail, list) else None,
        total_price=tpl.total_price,
        total_tdp=tpl.total_tdp,
        description=tpl.description
    )


@router.delete("/templates/{id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_template(
    id: int,
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Menghapus template rakitan."""
    tpl = db.query(QuickTemplate).filter(QuickTemplate.id == id).first()
    if not tpl:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Komponen template dengan ID {id} tidak ditemukan"
        )
    db.delete(tpl)
    db.commit()
    CatalogCache.invalidate()
    return None


@router.post("/seed")
def admin_trigger_seed(
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Memicu pemuatan ulang dataset CSV ke dalam database secara thread-safe."""
    if not admin_heavy_task_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Proses seed atau sinkronisasi database sedang berjalan. Harap tunggu selesai."
        )
    try:
        from seed_data import seed_database
        stats = seed_database(force=True)
        CatalogCache.invalidate()
        return {"message": "Data berhasil dimuat ulang", "stats": stats}
    finally:
        admin_heavy_task_lock.release()


# ==========================================
# Poin 11 Revisi 3: Permintaan Komponen dari User (Feedback)
# ==========================================

@router.get("/component-requests", response_model=List[ComponentRequestResponse])
def admin_list_component_requests(
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Mengambil seluruh daftar permintaan penambahan komponen dari pengguna."""
    return db.query(ComponentRequest).order_by(
        ComponentRequest.status != "pending",
        desc(ComponentRequest.id)
    ).all()


@router.put("/component-requests/{id}", response_model=ComponentRequestResponse)
def admin_update_component_request_status(
    id: int,
    payload: ComponentRequestStatusUpdate,
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Memperbarui status permintaan komponen ('pending', 'added', 'rejected')."""
    req_item = db.query(ComponentRequest).filter(ComponentRequest.id == id).first()
    if not req_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Permintaan komponen dengan ID {id} tidak ditemukan"
        )
    new_status = (payload.status or "pending").strip().lower()
    if new_status not in ["pending", "added", "rejected"]:
        new_status = "pending"
    req_item.status = new_status
    db.commit()
    db.refresh(req_item)
    return req_item


@router.delete("/component-requests/{id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_component_request(
    id: int,
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """Menghapus permintaan komponen dari daftar."""
    req_item = db.query(ComponentRequest).filter(ComponentRequest.id == id).first()
    if not req_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Permintaan komponen dengan ID {id} tidak ditemukan"
        )
    db.delete(req_item)
    db.commit()
    return None


# ==========================================
# Poin 14 Revisi 3: Pengaturan Kurs USD -> IDR Dinamis
# ==========================================

@router.put("/settings/exchange-rate", response_model=SystemSettingsResponse)
def admin_update_exchange_rate(
    payload: ExchangeRateUpdate,
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """
    Memperbarui nilai konversi kurs 1 USD ke IDR (mendukung hingga 2 angka di belakang koma,
    divalidasi antara Rp 1.000,00 hingga Rp 100.000,00).
    """
    from datetime import datetime

    rate_val = round(float(payload.usd_to_idr), 2)
    if rate_val < 1000.0 or rate_val > 100000.0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nilai kurs harus berada di rentang Rp 1.000,00 hingga Rp 100.000,00"
        )

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    setting = db.query(SystemSetting).filter(SystemSetting.key == "usd_to_idr").first()
    if not setting:
        setting = SystemSetting(key="usd_to_idr", value=f"{rate_val:.2f}", updated_at=now_str)
        db.add(setting)
    else:
        setting.value = f"{rate_val:.2f}"
        setting.updated_at = now_str

    db.commit()
    db.refresh(setting)
    CatalogCache.invalidate()
    return SystemSettingsResponse(usd_to_idr=rate_val, updated_at=setting.updated_at)


@router.post("/sync-market-prices")
def admin_sync_market_prices(
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """
    Menyelaraskan ulang harga seluruh komponen PC dengan acuan pasar Indonesia
    berdasarkan nilai kurs usd_to_idr aktif (Kombinasi Metode 2 + Metode 1).
    """
    if not admin_heavy_task_lock.acquire(blocking=False):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Proses sinkronisasi harga atau seed database sedang berjalan. Harap tunggu selesai."
        )
    try:
        from services.market_price_sync import sync_indonesian_market_prices

        stats = sync_indonesian_market_prices(db, force=True)
        CatalogCache.invalidate()
        return {
            "message": (
                f"Sinkronisasi harga pasar Indonesia selesai ({stats.get('total_updated', 0)} komponen diperbarui "
                f"pada kurs Rp {stats.get('usd_to_idr', 17000):,.0f}/USD)."
            ),
            "stats": stats
        }
    finally:
        admin_heavy_task_lock.release()
