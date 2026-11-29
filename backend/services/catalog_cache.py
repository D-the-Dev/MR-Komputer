from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime
import json
import threading
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy.orm import Session

from database import SessionLocal
from models import (
    CPU, Motherboard, VideoCard, Memory, PowerSupply,
    Case, CPUCooler, Storage, WirelessCard, CaseFan,
    QuickTemplate, SystemSetting
)
from schemas import QuickTemplateResponse
from seed_data import is_non_desktop_ram


def is_real_retail_price(price: Optional[float]) -> bool:
    """Mengembalikan True hanya untuk harga ritel asli (bukan harga tebakan berpenanda sen .37)."""
    if price is None or price <= 0:
        return False
    return round((price - int(price)) * 100) != 37


@dataclass(frozen=True)
class CPUItem:
    id: int
    name: str
    price: Optional[float]
    core_count: Optional[int]
    core_clock: Optional[float]
    boost_clock: Optional[float]
    microarchitecture: Optional[str]
    tdp: Optional[int]
    graphics: Optional[str]
    socket: Optional[str]


@dataclass(frozen=True)
class MotherboardItem:
    id: int
    name: str
    price: Optional[float]
    socket: Optional[str]
    form_factor: Optional[str]
    max_memory: Optional[int]
    memory_slots: Optional[int]
    color: Optional[str]
    has_wifi: bool
    ddr_type: Optional[str]


@dataclass(frozen=True)
class VideoCardItem:
    id: int
    name: str
    price: Optional[float]
    chipset: Optional[str]
    memory: Optional[int]
    core_clock: Optional[int]
    boost_clock: Optional[int]
    color: Optional[str]
    length: Optional[float]
    tdp: Optional[int]


@dataclass(frozen=True)
class MemoryItem:
    id: int
    name: str
    price: Optional[float]
    speed_type: Optional[str]
    speed_mhz: Optional[int]
    modules_count: Optional[int]
    module_size_gb: Optional[int]
    total_gb: Optional[int]
    price_per_gb: Optional[float]
    color: Optional[str]
    first_word_latency: Optional[float]
    cas_latency: Optional[int]


@dataclass(frozen=True)
class PowerSupplyItem:
    id: int
    name: str
    price: Optional[float]
    type: Optional[str]
    efficiency: Optional[str]
    wattage: Optional[int]
    modular: Optional[str]
    color: Optional[str]


@dataclass(frozen=True)
class CaseItem:
    id: int
    name: str
    price: Optional[float]
    type: Optional[str]
    color: Optional[str]
    psu: Optional[str]
    side_panel: Optional[str]
    external_volume: Optional[float]
    internal_35_bays: Optional[int]
    max_gpu_length: Optional[float]


@dataclass(frozen=True)
class CPUCoolerItem:
    id: int
    name: str
    price: Optional[float]
    rpm: Optional[str]
    noise_level: Optional[str]
    color: Optional[str]
    size: Optional[int]
    cooler_type: Optional[str]
    tdp_rating: Optional[int]


@dataclass(frozen=True)
class StorageItem:
    id: int
    name: str
    price: Optional[float]
    capacity: Optional[int]
    price_per_gb: Optional[float]
    type: Optional[str]
    cache: Optional[int]
    form_factor: Optional[str]
    interface: Optional[str]


@dataclass(frozen=True)
class WirelessCardItem:
    id: int
    name: str
    price: Optional[float]
    protocol: Optional[str]
    interface: Optional[str]
    color: Optional[str]


@dataclass(frozen=True)
class CaseFanItem:
    id: int
    name: str
    price: Optional[float]
    size: Optional[int]
    color: Optional[str]
    rpm: Optional[str]
    airflow: Optional[str]
    noise_level: Optional[str]
    pwm: Optional[bool]


CANONICAL_TYPES = {
    "cpu": "cpu",
    "cpus": "cpu",
    "motherboard": "motherboard",
    "motherboards": "motherboard",
    "mobo": "motherboard",
    "video-card": "video_card",
    "video_card": "video_card",
    "gpu": "video_card",
    "gpus": "video_card",
    "vga": "video_card",
    "memory": "memory",
    "ram": "memory",
    "memories": "memory",
    "power-supply": "power_supply",
    "power_supply": "power_supply",
    "psu": "power_supply",
    "psus": "power_supply",
    "case": "case",
    "cases": "case",
    "casing": "case",
    "chassis": "case",
    "cpu-cooler": "cpu_cooler",
    "cpu_cooler": "cpu_cooler",
    "cooler": "cpu_cooler",
    "coolers": "cpu_cooler",
    "storage": "storage",
    "storages": "storage",
    "internal-hard-drive": "storage",
    "hard-drive": "storage",
    "ssd": "storage",
    "wireless-card": "wireless_card",
    "wireless_card": "wireless_card",
    "wireless-network-card": "wireless_card",
    "wireless": "wireless_card",
    "wifi": "wireless_card",
    "case-fan": "case_fan",
    "case_fan": "case_fan",
    "fan": "case_fan",
    "fans": "case_fan",
}

CATEGORY_MODELS = {
    "cpu": (CPU, CPUItem),
    "motherboard": (Motherboard, MotherboardItem),
    "video_card": (VideoCard, VideoCardItem),
    "memory": (Memory, MemoryItem),
    "power_supply": (PowerSupply, PowerSupplyItem),
    "case": (Case, CaseItem),
    "cpu_cooler": (CPUCooler, CPUCoolerItem),
    "storage": (Storage, StorageItem),
    "wireless_card": (WirelessCard, WirelessCardItem),
    "case_fan": (CaseFan, CaseFanItem),
}

SEARCH_CATEGORIES = [
    ("cpu", "cpu"),
    ("motherboard", "motherboard"),
    ("video-card", "video_card"),
    ("memory", "memory"),
    ("power-supply", "power_supply"),
    ("case", "case"),
    ("cpu-cooler", "cpu_cooler"),
    ("storage", "storage"),
    ("wireless-card", "wireless_card"),
    ("case-fan", "case_fan"),
]


def _item_to_dict(item: Any) -> Dict[str, Any]:
    return {k: v for k, v in item.__dict__.items() if not k.startswith("_")}


def compute_popularity_score(cat: str, item: Any) -> int:
    """Meniru skor relevansi build_popularity_order SQL secara persis di Python."""
    name = (getattr(item, "name", "") or "").lower()
    price = getattr(item, "price", 0.0) or 0.0

    if cat == "cpu":
        sock = (getattr(item, "socket", "") or "").upper()
        base = 20
        if "ryzen 5 7500f" in name:
            base = 100
        elif "ryzen 5 5600" in name:
            base = 99
        elif "core i5-12400" in name:
            base = 98
        elif "ryzen 5 7600" in name:
            base = 97
        elif "core i3-12100" in name:
            base = 96
        elif "ryzen 7 7800x3d" in name:
            base = 95
        elif "ryzen 7 9800x3d" in name:
            base = 94
        elif "core i5-13400" in name:
            base = 93
        elif "core i5-14400" in name:
            base = 92
        elif "ryzen 7 5700x" in name:
            base = 91
        elif "ryzen 5 8600g" in name:
            base = 90
        elif sock in ("AM5", "LGA1700", "AM4"):
            base = 75
        return base + (15 if 60 <= price <= 480 else 0)

    if cat == "video_card":
        chipset = (getattr(item, "chipset", "") or "").lower()
        base = 15
        if "rtx 4060" in chipset:
            base = 100
        elif "rx 6600" in chipset:
            base = 99
        elif "rtx 3060" in chipset:
            base = 98
        elif "rx 7600" in chipset:
            base = 97
        elif "rtx 5070" in chipset:
            base = 96
        elif "rtx 4070" in chipset:
            base = 95
        elif "rx 9070 xt" in chipset:
            base = 94
        elif "rx 7700 xt" in chipset:
            base = 93
        elif "rx 7800 xt" in chipset:
            base = 92
        elif "rtx 5060" in chipset:
            base = 91
        elif "rtx 3050" in chipset:
            base = 89
        elif "gtx 1650" in chipset:
            base = 88
        elif "rx 580" in chipset:
            base = 87
        elif "arc b580" in chipset:
            base = 86
        elif "rtx 50" in chipset:
            base = 84
        elif "rx 90" in chipset:
            base = 83
        elif "rtx 40" in chipset:
            base = 82
        elif "rx 7" in chipset:
            base = 80
        elif "rtx 30" in chipset:
            base = 75
        elif "rx 6" in chipset:
            base = 74
        return base + (15 if 85 <= price <= 850 else 0)

    if cat == "motherboard":
        sock = (getattr(item, "socket", "") or "").upper()
        base = 20
        if "b550" in name:
            base = 98
        elif "b650" in name:
            base = 97
        elif "b760" in name:
            base = 96
        elif "b660" in name:
            base = 94
        elif "a520" in name:
            base = 91
        elif "h610" in name:
            base = 90
        elif "b850" in name:
            base = 89
        elif "x670" in name:
            base = 88
        elif "z790" in name:
            base = 87
        elif sock in ("AM5", "LGA1700", "AM4"):
            base = 70
        return base + (15 if 48 <= price <= 280 else 0)

    if cat == "memory":
        gb = getattr(item, "total_gb", 0) or 0
        stype = (getattr(item, "speed_type", "") or "").upper()
        base = 85 if gb in (16, 32) else (65 if gb == 64 else 25)
        ddr_b = 20 if stype in ("DDR5", "DDR4") else 0
        return base + ddr_b + (15 if 22 <= price <= 165 else 0)

    if cat == "power_supply":
        eff = (getattr(item, "efficiency", "") or "").lower()
        watt = getattr(item, "wattage", 0) or 0
        base = 10
        if "msi mag a" in name:
            base = 95
        elif "corsair rm" in name:
            base = 94
        elif "corsair cx" in name:
            base = 92
        elif "gold" in eff:
            base = 90
        elif "bronze" in eff:
            base = 86
        elif "platinum" in eff:
            base = 80
        watt_b = 20 if 500 <= watt <= 850 else 5
        return base + watt_b + (15 if 38 <= price <= 155 else 0)

    if cat == "storage":
        iface = (getattr(item, "interface", "") or "").lower()
        stype = (getattr(item, "type", "") or "").upper()
        cap = getattr(item, "capacity", 0) or 0
        if "nvme" in iface:
            base = 90
        elif "pcie" in iface:
            base = 85
        elif stype == "SSD":
            base = 70
        else:
            base = 15
        cap_b = 20 if 500 <= cap <= 2048 else 5
        return base + cap_b + (15 if 25 <= price <= 180 else 0)

    if cat == "cpu_cooler":
        base = 20
        if "ak400" in name:
            base = 98
        elif "peerless assassin" in name:
            base = 97
        elif "ag400" in name:
            base = 96
        elif "phantom spirit" in name:
            base = 95
        elif "ak620" in name:
            base = 94
        elif "se-214" in name:
            base = 93
        elif "se-224" in name:
            base = 92
        elif "liquid freezer iii" in name:
            base = 90
        return base + (15 if 14 <= price <= 110 else 0)

    if cat == "case":
        base = 20
        if "montech" in name:
            base = 96
        elif "deepcool ch" in name:
            base = 95
        elif "deepcool macube" in name:
            base = 94
        elif "q300l" in name:
            base = 93
        elif "nzxt h5" in name:
            base = 92
        elif "lancool" in name:
            base = 91
        elif "phanteks xt" in name:
            base = 90
        elif "corsair 4000d" in name:
            base = 89
        return base + (15 if 30 <= price <= 120 else 0)

    return -int(getattr(item, "id", 0) or 0)


@dataclass(frozen=True)
class CatalogSnapshot:
    version: int
    priced_by_cat: Dict[str, Tuple[Any, ...]]
    real_by_cat: Dict[str, Tuple[Any, ...]]
    by_id: Dict[str, Dict[int, Any]]
    by_name_lower: Dict[str, Dict[str, Tuple[Any, ...]]]
    dedup_popular_by_cat: Dict[str, Tuple[Any, ...]]
    dicts_by_cat_id: Dict[str, Dict[int, Dict[str, Any]]]
    builder_options: Dict[str, List[Dict[str, Any]]]
    builder_options_json: bytes
    templates: Tuple[QuickTemplateResponse, ...]
    templates_by_id: Dict[int, QuickTemplateResponse]
    settings: Dict[str, Any]
    counts: Dict[str, int]


class _BoundedLRU:
    """Thread-safe bounded LRU cache berukuran tetap untuk paginasi & hasil SPK."""

    def __init__(self, maxsize: int = 512):
        self.maxsize = maxsize
        self._lock = threading.Lock()
        self._store: OrderedDict = OrderedDict()

    def get(self, key: Any) -> Any:
        with self._lock:
            if key not in self._store:
                return None
            self._store.move_to_end(key)
            return self._store[key]

    def set(self, key: Any, value: Any) -> None:
        with self._lock:
            if key in self._store:
                self._store.move_to_end(key)
            self._store[key] = value
            while len(self._store) > self.maxsize:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


class CatalogCache:
    """
    In-Memory Catalog & SPK Engine Snapshot (thread-safe).
    Memuat ~11.5K komponen ritel aktif ke memori satu kali sehingga ribuan request
    /api/components dan /api/recommend diproses dalam hitungan sub-milidetik tanpa beban SQL berulang.
    """

    _lock = threading.RLock()
    _snapshot: Optional[CatalogSnapshot] = None
    _version: int = 0
    _query_cache = _BoundedLRU(maxsize=512)
    _recommend_cache = _BoundedLRU(maxsize=512)

    @classmethod
    def peek_snapshot(cls) -> Optional[CatalogSnapshot]:
        return cls._snapshot

    @classmethod
    def get_snapshot(cls, db: Optional[Session] = None) -> CatalogSnapshot:
        snap = cls._snapshot
        if snap is not None:
            return snap

        with cls._lock:
            if cls._snapshot is not None:
                return cls._snapshot

            owns_session = db is None
            session = db or SessionLocal()
            try:
                cls._version += 1
                snap = cls._build_snapshot(session, cls._version)
                cls._snapshot = snap
                cls._query_cache.clear()
                cls._recommend_cache.clear()
                return snap
            finally:
                if owns_session:
                    session.close()

    @classmethod
    def invalidate(cls) -> None:
        with cls._lock:
            cls._snapshot = None
            cls._query_cache.clear()
            cls._recommend_cache.clear()

    @classmethod
    def get_query_cached(cls, key: Tuple[Any, ...]) -> Any:
        return cls._query_cache.get(key)

    @classmethod
    def set_query_cached(cls, key: Tuple[Any, ...], val: Any) -> None:
        cls._query_cache.set(key, val)

    @classmethod
    def get_recommend_cached(cls, key: Tuple[Any, ...]) -> Any:
        return cls._recommend_cache.get(key)

    @classmethod
    def set_recommend_cached(cls, key: Tuple[Any, ...], val: Any) -> None:
        cls._recommend_cache.set(key, val)

    @classmethod
    def _build_snapshot(cls, db: Session, version: int) -> CatalogSnapshot:
        priced_by_cat: Dict[str, Tuple[Any, ...]] = {}
        real_by_cat: Dict[str, Tuple[Any, ...]] = {}
        by_id: Dict[str, Dict[int, Any]] = {}
        by_name_lower: Dict[str, Dict[str, Tuple[Any, ...]]] = {}
        dedup_popular_by_cat: Dict[str, Tuple[Any, ...]] = {}
        dicts_by_cat_id: Dict[str, Dict[int, Dict[str, Any]]] = {}
        total_counts: Dict[str, int] = {}

        for cat_key, (model_cls, item_cls) in CATEGORY_MODELS.items():
            total_counts[cat_key] = db.query(model_cls).count()
            rows = db.query(model_cls).filter(
                model_cls.price.isnot(None),
                model_cls.price > 0
            ).all()

            field_names = tuple(item_cls.__dataclass_fields__.keys())
            priced_items: List[Any] = []
            real_items: List[Any] = []
            id_map: Dict[int, Any] = {}
            dict_map: Dict[int, Dict[str, Any]] = {}
            name_buckets: Dict[str, List[Any]] = {}

            for r in rows:
                kwargs = {f: getattr(r, f) for f in field_names}
                if cat_key == "motherboard":
                    kwargs["has_wifi"] = bool(kwargs.get("has_wifi", False))
                item = item_cls(**kwargs)
                priced_items.append(item)
                id_map[item.id] = item
                dict_map[item.id] = _item_to_dict(item)

                norm_name = (item.name or "").strip().lower()
                name_buckets.setdefault(norm_name, []).append(item)

                if is_real_retail_price(item.price):
                    if cat_key == "memory" and is_non_desktop_ram(item.name):
                        continue
                    real_items.append(item)

            for norm_name, bucket in name_buckets.items():
                bucket.sort(key=lambda x: (0 if is_real_retail_price(x.price) else 1, x.id))
                name_buckets[norm_name] = tuple(bucket)  # type: ignore

            # Deduplikasi per produk mengikuti aturan /api/components/{type}
            dedup_seen: Dict[Any, Any] = {}
            for item in real_items:
                if cat_key == "video_card":
                    dkey = (
                        (item.name or "").strip().lower(),
                        (item.chipset or "").strip().lower(),
                    )
                elif cat_key == "memory":
                    dkey = (
                        (item.name or "").strip().lower(),
                        item.total_gb or 0,
                        item.speed_mhz or 0,
                    )
                else:
                    dkey = (item.name or "").strip().lower()

                existing = dedup_seen.get(dkey)
                if existing is None or item.id < existing.id:
                    dedup_seen[dkey] = item

            dedup_list = list(dedup_seen.values())
            dedup_list.sort(
                key=lambda x: (
                    -compute_popularity_score(cat_key, x),
                    x.price or 0.0,
                    (x.name or "").lower(),
                )
            )

            priced_by_cat[cat_key] = tuple(priced_items)
            real_by_cat[cat_key] = tuple(real_items)
            by_id[cat_key] = id_map
            dicts_by_cat_id[cat_key] = dict_map
            by_name_lower[cat_key] = name_buckets  # type: ignore
            dedup_popular_by_cat[cat_key] = tuple(dedup_list)

        # Builder options batch (1 request menggantikan 7 call paralel halaman Builder.jsx)
        ssd_items = [
            dicts_by_cat_id["storage"][it.id]
            for it in dedup_popular_by_cat["storage"]
            if (
                "SSD" in (it.type or "").upper()
                or "NVME" in (it.interface or "").upper()
                or "NVME" in (it.name or "").upper()
                or "M.2" in (it.form_factor or "").upper()
            )
        ][:100]

        certified_psus = [
            dicts_by_cat_id["power_supply"][it.id]
            for it in dedup_popular_by_cat["power_supply"]
            if any(
                tag in (it.efficiency or "").lower()
                for tag in ("bronze", "gold", "platinum", "titanium", "80+")
            )
        ][:100]

        builder_options = {
            "cpu": [dicts_by_cat_id["cpu"][it.id] for it in dedup_popular_by_cat["cpu"][:100]],
            "vga": [dicts_by_cat_id["video_card"][it.id] for it in dedup_popular_by_cat["video_card"][:100]],
            "motherboard": [dicts_by_cat_id["motherboard"][it.id] for it in dedup_popular_by_cat["motherboard"][:100]],
            "ram": [dicts_by_cat_id["memory"][it.id] for it in dedup_popular_by_cat["memory"][:100]],
            "storage": ssd_items,
            "psu": certified_psus,
            "casing": [dicts_by_cat_id["case"][it.id] for it in dedup_popular_by_cat["case"][:100]],
        }

        # Templates snapshot
        tpl_rows = db.query(QuickTemplate).all()
        tpl_list: List[QuickTemplateResponse] = []
        tpl_map: Dict[int, QuickTemplateResponse] = {}
        for t in tpl_rows:
            detail = None
            try:
                detail = json.loads(t.components_json) if t.components_json else None
            except Exception:
                detail = None
            resp = QuickTemplateResponse(
                id=t.id,
                name=t.name,
                purpose=t.purpose,
                power_tier=t.power_tier,
                components_json=t.components_json,
                components_detail=detail if isinstance(detail, list) else None,
                total_price=t.total_price,
                total_tdp=t.total_tdp,
                description=t.description,
            )
            tpl_list.append(resp)
            tpl_map[t.id] = resp

        # Settings snapshot (usd_to_idr)
        setting = db.query(SystemSetting).filter(SystemSetting.key == "usd_to_idr").first()
        if not setting:
            now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            setting = SystemSetting(key="usd_to_idr", value="17000.00", updated_at=now_str)
            db.add(setting)
            db.commit()
            db.refresh(setting)
        try:
            rate_val = round(float(setting.value), 2)
            if rate_val < 1000.0 or rate_val > 100000.0:
                rate_val = 17000.00
        except Exception:
            rate_val = 17000.00

        settings_dict = {
            "usd_to_idr": rate_val,
            "updated_at": setting.updated_at or "2026-10-15",
        }

        counts = {
            "cpus": total_counts.get("cpu", 0),
            "motherboards": total_counts.get("motherboard", 0),
            "video_cards": total_counts.get("video_card", 0),
            "templates": len(tpl_list),
        }

        return CatalogSnapshot(
            version=version,
            priced_by_cat=priced_by_cat,
            real_by_cat=real_by_cat,
            by_id=by_id,
            by_name_lower=by_name_lower,
            dedup_popular_by_cat=dedup_popular_by_cat,
            dicts_by_cat_id=dicts_by_cat_id,
            builder_options=builder_options,
            builder_options_json=json.dumps(builder_options, separators=(",", ":")).encode("utf-8"),
            templates=tuple(tpl_list),
            templates_by_id=tpl_map,
            settings=settings_dict,
            counts=counts,
        )
