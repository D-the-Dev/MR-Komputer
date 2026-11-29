import re
import math
import zlib
from datetime import datetime
from typing import Dict, Any, Optional, Tuple, List, Sequence
from sqlalchemy.orm import Session

from models import (
    CPU, Motherboard, VideoCard, Memory, PowerSupply,
    Case, CPUCooler, Storage, WirelessCard, CaseFan, SystemSetting
)
from seed_data import is_estimated_price, is_non_desktop_ram

MARKET_SYNC_VERSION = "v1_id_market"
LEGACY_DDR3_SOCKETS = {"LGA1155", "LGA1150", "LGA1156", "LGA775", "FM2+", "FM2", "AM3+", "AM3", "LGA1366"}
LEGACY_DDR4_SOCKETS = {"LGA1151", "LGA1200"}


def get_active_usd_to_idr(db: Session) -> float:
    """Mengambil nilai kurs USD -> IDR aktif dari tabel system_settings (fallback 17000.0)."""
    setting = db.query(SystemSetting).filter(SystemSetting.key == "usd_to_idr").first()
    if setting:
        try:
            val = round(float(setting.value), 2)
            if 1000.0 <= val <= 100000.0:
                return val
        except (ValueError, TypeError):
            pass
    return 17000.0


def avoid_est_marker(usd_val: float) -> float:
    """
    Memastikan harga ritel/kalibrasi USD yang valid tidak berakhir di sen .37
    (penanda komponen tanpa harga asli di dataset CSV).
    """
    rounded = round(max(1.0, float(usd_val)), 2)
    cents = int(round((rounded - int(rounded)) * 100))
    if cents == 37:
        rounded = round(rounded + 0.01, 2)
    return rounded


def idr_to_safe_usd(idr_val: float, rate: float) -> float:
    """Mengonversi nominal Rupiah pasar Indonesia menjadi USD aman bebas penanda .37."""
    safe_rate = rate if rate >= 1000.0 else 17000.0
    return avoid_est_marker(float(idr_val) / safe_rate)


def deterministic_jitter(name: str, span_pct: float = 0.025) -> float:
    """Menghasilkan variasi deterministik kecil [0.0 .. span_pct] berbasis nama produk."""
    digest = zlib.crc32((name or "").encode("utf-8"))
    ratio = (digest % 1000) / 1000.0
    return ratio * span_pct


def _get_sub_tier_multiplier(name: str) -> float:
    """Pengali strata sub-merek realistis untuk varian AIB GPU, Motherboard, RAM, dan PSU."""
    low = (name or "").lower()
    if any(k in low for k in [
        "rog strix", "suprim", "aorus master", "aorus xtreme", "crosshair",
        "maximus", "godlike", "taichi", "dominator", "trident z5 royal", "matrix"
    ]):
        return 1.16
    if any(k in low for k in [
        "tuf ", "gaming x", "gaming trio", "steel legend", "nitro+",
        "hellhound", "red devil", "aero", "tomahawk", "aorus elite", "aorus pro", "proart"
    ]):
        return 1.08
    if any(k in low for k in [
        "gaming oc", "eagle", "amp ", "jetstream", "twin edge oc",
        "phantom gaming", "pro rs", "gaming plus", "trident z", "fury beast rgb"
    ]):
        return 1.03
    if any(k in low for k in ["solo", "verto", "nb duo", "pegasus", "challenger"]):
        return 0.98
    return 1.00


def _calibrate_band_idr(
    cur_usd: float,
    min_idr: float,
    anchor_idr: float,
    max_idr: float,
    rate: float,
    name: str,
    allow_within_band_passthrough: bool = True
) -> Optional[float]:
    """
    Memetakan harga komponen non-.37 yang berada di luar rentang wajar pasar Indonesia
    [min_idr, max_idr] secara halus sambil menjaga variasi urutan kelas merek.
    """
    cur_idr = float(cur_usd) * rate
    jitter = deterministic_jitter(name, 0.03) - 0.015  # -1.5% .. +1.5%

    if cur_idr > max_idr:
        excess_ratio = min(1.0, math.log1p((cur_idr - max_idr) / max(anchor_idr, 100_000.0)) / 2.2)
        target_idr = anchor_idr + (max_idr - anchor_idr) * (0.20 + 0.78 * excess_ratio)
        target_idr = max(min_idr, min(max_idr, target_idr * (1.0 + jitter)))
        return idr_to_safe_usd(target_idr, rate)

    if cur_idr < min_idr:
        target_idr = min_idr * (1.0 + max(0.0, jitter + 0.015))
        return idr_to_safe_usd(target_idr, rate)

    if not allow_within_band_passthrough:
        target_idr = anchor_idr * _get_sub_tier_multiplier(name) * (1.0 + jitter)
        target_idr = max(min_idr, min(max_idr, target_idr))
        return idr_to_safe_usd(target_idr, rate)

    # Jika sudah di dalam rentang wajar, pastikan saja tidak bernilai .37
    safe_cur = avoid_est_marker(cur_usd)
    return safe_cur if safe_cur != round(cur_usd, 2) else None


# -----------------------------------------------------------------------------
# Helper Deteksi Komponen Populer Pasar Indonesia (Digunakan oleh Optimizer)
# -----------------------------------------------------------------------------

_POPULAR_ID_KEYWORDS: Dict[str, Tuple[str, ...]] = {
    "cpu": (
        "ryzen 5 7500f", "ryzen 5 7600", "ryzen 5 5600", "ryzen 5 5500",
        "ryzen 7 7800x3d", "ryzen 7 9800x3d", "ryzen 7 5700x", "ryzen 5 8600g",
        "ryzen 5 8400f", "ryzen 5 9600x", "core i3-12100", "core i5-12400",
        "core i5-13400", "core i5-14400", "core i5-14600", "core i7-14700",
        "core ultra 5 245", "core ultra 7 265", "athlon 3000g", "ryzen 3 3200g"
    ),
    "gpu": (
        "asus", "msi", "gigabyte", "zotac", "sapphire", "asrock",
        "powercolor", "inno3d", "galax", "colorful", "palit", "pny", "xfx"
    ),
    "motherboard": (
        "asus", "msi", "gigabyte", "asrock",
        "h610", "b760", "b660", "a520", "b450", "b550", "a620", "b650", "b850"
    ),
    "ram": (
        "corsair", "kingston", "fury", "g.skill", "ripjaws", "trident",
        "teamgroup", "t-force", "t-create", "adata", "xpg", "crucial", "kleVV"
    ),
    "storage": (
        "kingston nv", "crucial p3", "samsung 980", "samsung 990",
        "sn580", "sn770", "sn850x", "mp44l", "mp33", "adata", "seagate barracuda", "a400", "mx500"
    ),
    "psu": (
        "msi mag a", "corsair cx", "corsair rm", "fsp", "be quiet!", "seasonic",
        "cooler master mwe", "deepcool p", "super flower", "xpg pylon"
    ),
    "cooler": (
        "deepcool ak", "deepcool ag", "id-cooling", "thermalright", "arctic liquid",
        "cooler master hyper", "noctua", "be quiet! pure rock"
    ),
    "case": (
        "montech", "deepcool", "cooler master", "nzxt", "lian li",
        "corsair 4000d", "phanteks", "fractal design", "tecware"
    ),
}


def is_popular_id_market_component(comp_type: str, name: Optional[str]) -> bool:
    """Cek cepat apakah komponen tergolong merek/model yang umum tersedia di toko komputer Indonesia."""
    if not name:
        return False
    low = name.lower()
    ctype = (comp_type or "").lower().strip()
    keys = _POPULAR_ID_KEYWORDS.get(ctype, ())
    return any(k.lower() in low for k in keys)


# -----------------------------------------------------------------------------
# Tabel Kurasi Metode 1: CPU Populer Indonesia (Pattern Regex Akurat, Rupiah)
# Tuple: (regex_pattern, idr_price, max_activate_from_est)
# Urutkan dari varian lebih spesifik (X3D / X / GT / KF / SUPER) sebelum base model.
# -----------------------------------------------------------------------------

CURATED_CPU_RULES: List[Tuple[str, float, int]] = [
    # AMD AM5 (Zen 4 / Zen 5)
    (r"\bryzen\s+9\s+9950x3d\b", 11_850_000, 1),
    (r"\bryzen\s+9\s+9950x\b", 10_450_000, 1),
    (r"\bryzen\s+9\s+9900x3d\b", 9_650_000, 1),
    (r"\bryzen\s+9\s+9900x\b", 7_350_000, 1),
    (r"\bryzen\s+7\s+9800x3d\b", 7_850_000, 1),
    (r"\bryzen\s+7\s+9700x\b", 5_450_000, 1),
    (r"\bryzen\s+5\s+9600x\b", 3_950_000, 1),
    (r"\bryzen\s+5\s+9600\b", 3_550_000, 1),
    (r"\bryzen\s+9\s+7950x3d\b", 9_850_000, 1),
    (r"\bryzen\s+9\s+7950x\b", 8_650_000, 1),
    (r"\bryzen\s+9\s+7900x3d\b", 7_450_000, 1),
    (r"\bryzen\s+9\s+7900x\b", 6_350_000, 1),
    (r"\bryzen\s+9\s+7900\b", 5_950_000, 1),
    (r"\bryzen\s+7\s+7800x3d\b", 6_650_000, 1),
    (r"\bryzen\s+7\s+7700x\b", 4_850_000, 1),
    (r"\bryzen\s+7\s+7700\b", 4_450_000, 1),
    (r"\bryzen\s+5\s+7600x3d\b", 5_250_000, 1),
    (r"\bryzen\s+5\s+7600x\b", 3_290_000, 1),
    (r"\bryzen\s+5\s+7600\b", 3_090_000, 1),
    (r"\bryzen\s+5\s+7500f\b", 2_390_000, 1),  # Wajib aktif dari .37 (CPU favorit AM5 ID)
    (r"\bryzen\s+7\s+8700g\b", 4_650_000, 1),
    (r"\bryzen\s+7\s+8700f\b", 3_850_000, 1),
    (r"\bryzen\s+5\s+8600g\b", 3_250_000, 1),
    (r"\bryzen\s+5\s+8500g\b", 2_550_000, 1),
    (r"\bryzen\s+5\s+8400f\b", 2_150_000, 1),

    # AMD AM4
    (r"\bryzen\s+9\s+5950x\b", 5_850_000, 0),
    (r"\bryzen\s+9\s+5900x\b", 4_450_000, 0),
    (r"\bryzen\s+7\s+5800x3d\b", 4_850_000, 0),
    (r"\bryzen\s+7\s+5800xt?\b", 3_050_000, 0),
    (r"\bryzen\s+7\s+5700x3d\b", 3_690_000, 1),
    (r"\bryzen\s+7\s+5700x\b", 2_590_000, 0),
    (r"\bryzen\s+7\s+5700g\b", 2_790_000, 0),
    (r"\bryzen\s+7\s+5700\b", 2_350_000, 0),
    (r"\bryzen\s+5\s+5600gt\b", 2_050_000, 1),
    (r"\bryzen\s+5\s+5600g\b", 1_990_000, 0),
    (r"\bryzen\s+5\s+5600xt?\b", 2_190_000, 0),
    (r"\bryzen\s+5\s+5600x\b", 2_190_000, 0),
    (r"\bryzen\s+5\s+5600\b", 1_890_000, 0),
    (r"\bryzen\s+5\s+5500\b", 1_450_000, 0),
    (r"\bryzen\s+5\s+4600g\b", 1_590_000, 1),
    (r"\bryzen\s+5\s+4500\b", 1_180_000, 0),
    (r"\bryzen\s+5\s+3600x?\b", 1_350_000, 0),
    (r"\bryzen\s+3\s+4300g\b", 1_350_000, 0),
    (r"\bryzen\s+3\s+4100\b", 1_050_000, 0),
    (r"\bryzen\s+3\s+3200g\b", 1_090_000, 0),
    (r"\bathlon\s+3000g\b", 760_000, 1),

    # Intel Core Ultra Series 2 (LGA1851)
    (r"\bcore\s+ultra\s+9\s+285k\b", 10_250_000, 0),
    (r"\bcore\s+ultra\s+7\s+265kf\b", 6_450_000, 0),
    (r"\bcore\s+ultra\s+7\s+265k\b", 6_850_000, 0),
    (r"\bcore\s+ultra\s+5\s+245kf\b", 4_750_000, 0),
    (r"\bcore\s+ultra\s+5\s+245k\b", 5_050_000, 0),
    (r"\bcore\s+ultra\s+5\s+225f\b", 3_850_000, 1),
    (r"\bcore\s+ultra\s+5\s+225\b", 4_150_000, 1),

    # Intel Core Gen 12/13/14 (LGA1700)
    (r"\bcore\s+i9-14900kf\b", 7_850_000, 0),
    (r"\bcore\s+i9-14900k\b", 8_350_000, 0),
    (r"\bcore\s+i9-13900kf\b", 7_150_000, 0),
    (r"\bcore\s+i9-13900k\b", 7_550_000, 0),
    (r"\bcore\s+i7-14700kf\b", 5_750_000, 0),
    (r"\bcore\s+i7-14700k\b", 6_150_000, 0),
    (r"\bcore\s+i7-14700f\b", 5_350_000, 0),
    (r"\bcore\s+i7-14700\b", 5_650_000, 0),
    (r"\bcore\s+i7-13700kf\b", 5_250_000, 0),
    (r"\bcore\s+i7-13700k\b", 5_650_000, 0),
    (r"\bcore\s+i7-13700f\b", 4_950_000, 0),
    (r"\bcore\s+i7-12700kf\b", 4_050_000, 0),
    (r"\bcore\s+i7-12700k\b", 4_450_000, 0),
    (r"\bcore\s+i7-12700f\b", 3_850_000, 0),
    (r"\bcore\s+i5-14600kf\b", 3_950_000, 0),
    (r"\bcore\s+i5-14600k\b", 4_350_000, 0),
    (r"\bcore\s+i5-14500\b", 3_890_000, 0),
    (r"\bcore\s+i5-14400f\b", 2_690_000, 0),
    (r"\bcore\s+i5-14400\b", 3_350_000, 0),
    (r"\bcore\s+i5-13600kf\b", 3_850_000, 0),
    (r"\bcore\s+i5-13600k\b", 4_250_000, 0),
    (r"\bcore\s+i5-13500\b", 3_650_000, 0),
    (r"\bcore\s+i5-13400f\b", 2_590_000, 0),
    (r"\bcore\s+i5-13400\b", 3_150_000, 0),
    (r"\bcore\s+i5-12600kf\b", 2_750_000, 0),
    (r"\bcore\s+i5-12600k\b", 3_050_000, 0),
    (r"\bcore\s+i5-12400f\b", 1_950_000, 0),
    (r"\bcore\s+i5-12400\b", 2_490_000, 0),
    (r"\bcore\s+i3-14100f\b", 1_590_000, 0),
    (r"\bcore\s+i3-14100\b", 2_150_000, 0),
    (r"\bcore\s+i3-13100f\b", 1_450_000, 0),
    (r"\bcore\s+i3-12100f\b", 1_180_000, 0),
    (r"\bcore\s+i3-12100\b", 1_790_000, 0),

    # Intel Gen 10/11 Populer Budget (LGA1200)
    (r"\bcore\s+i5-11400f\b", 1_690_000, 0),
    (r"\bcore\s+i5-10400f\b", 1_550_000, 0),
    (r"\bcore\s+i3-1010[05]f\b", 980_000, 0),
    (r"\bcore\s+i3-1010[05]\b", 1_390_000, 0),
]

COMPILED_CPU_RULES = [(re.compile(pat, re.IGNORECASE), idr, cap) for pat, idr, cap in CURATED_CPU_RULES]


# -----------------------------------------------------------------------------
# Tabel Kalibrasi GPU Pasar Indonesia (Urut dari paling spesifik)
# Tuple: (chipset_keywords, min_idr, anchor_idr, max_idr, max_activate_popular_est)
# -----------------------------------------------------------------------------

GPU_ID_BANDS: List[Tuple[Sequence[str], float, float, float, int]] = [
    (["5090"], 39_500_000, 44_500_000, 56_000_000, 0),
    (["4090"], 29_500_000, 34_500_000, 44_000_000, 0),
    (["5080"], 19_500_000, 21_900_000, 27_500_000, 0),
    (["4080 super"], 17_200_000, 18_900_000, 23_500_000, 0),
    (["4080"], 16_200_000, 17_900_000, 22_000_000, 0),
    (["7900 xtx", "7900xtx"], 15_500_000, 17_200_000, 20_500_000, 0),
    (["5070 ti", "5070ti"], 14_800_000, 16_200_000, 19_800_000, 0),
    (["4070 ti super"], 13_200_000, 14_400_000, 17_500_000, 0),
    (["4070 ti", "4070ti"], 11_900_000, 13_100_000, 15_800_000, 0),
    (["9070 xt", "9070xt"], 12_200_000, 13_500_000, 16_200_000, 0),
    (["7900 xt", "7900xt"], 11_800_000, 12_900_000, 15_500_000, 0),
    (["9070"], 10_200_000, 11_400_000, 13_500_000, 0),
    (["5070"], 10_200_000, 11_300_000, 13_800_000, 0),
    (["4070 super"], 9_600_000, 10_500_000, 12_500_000, 0),
    (["7900 gre"], 9_200_000, 9_950_000, 11_800_000, 0),
    (["4070"], 8_600_000, 9_400_000, 11_200_000, 0),
    (["7800 xt", "7800xt"], 7_950_000, 8_750_000, 10_400_000, 0),
    (["3080 ti", "3080ti"], 8_500_000, 9_500_000, 12_000_000, 0),
    (["3080"], 7_200_000, 8_200_000, 10_200_000, 0),
    (["5060 ti", "5060ti"], 7_150_000, 7_950_000, 9_650_000, 0),
    (["4060 ti", "4060ti"], 6_350_000, 7_050_000, 8_750_000, 2),
    (["9060 xt", "9060xt"], 5_850_000, 6_450_000, 7_750_000, 0),
    (["7700 xt", "7700xt"], 6_650_000, 7_350_000, 8_650_000, 0),
    (["6800 xt", "6800xt"], 6_450_000, 7_250_000, 8_650_000, 0),
    (["6800"], 5_650_000, 6_350_000, 7_550_000, 0),
    (["5060"], 5_750_000, 6_450_000, 7_650_000, 2),
    (["3070 ti", "3070ti"], 5_650_000, 6_450_000, 7_750_000, 0),
    (["3070"], 4_950_000, 5_650_000, 6_950_000, 0),
    (["6750 xt", "6750xt"], 5_350_000, 5_950_000, 7_150_000, 0),
    (["6700 xt", "6700xt"], 4_850_000, 5_450_000, 6_550_000, 0),
    (["3060 ti", "3060ti"], 4_750_000, 5_350_000, 6_450_000, 0),
    (["4060"], 4_850_000, 5_350_000, 6_350_000, 4),
    (["7600 xt", "7600xt"], 5_050_000, 5_550_000, 6_450_000, 0),
    (["5050"], 4_400_000, 4_850_000, 5_650_000, 0),
    (["arc b580", "b580"], 4_250_000, 4_590_000, 5_250_000, 1),
    (["arc b570", "b570"], 3_650_000, 3_950_000, 4_550_000, 0),
    (["2080 ti", "2080 super", "2080"], 4_500_000, 5_400_000, 7_200_000, 0),
    (["2070 super", "2070"], 3_450_000, 3_950_000, 4_850_000, 0),
    (["7600"], 4_150_000, 4_490_000, 5_150_000, 3),
    (["3060"], 4_150_000, 4_650_000, 5_450_000, 3),
    (["6650 xt", "6650xt"], 3_750_000, 4_150_000, 4_850_000, 0),
    (["6600 xt", "6600xt"], 3_450_000, 3_850_000, 4_450_000, 0),
    (["5700 xt", "5700xt", "rx 5700"], 2_550_000, 2_950_000, 3_750_000, 0),
    (["arc a770", "a770"], 4_050_000, 4_550_000, 5_350_000, 0),
    (["arc a750", "a750"], 3_250_000, 3_650_000, 4_250_000, 0),
    (["2060 super"], 3_250_000, 3_650_000, 4_350_000, 0),
    (["2060"], 2_850_000, 3_250_000, 3_850_000, 0),
    (["6600"], 3_150_000, 3_390_000, 3_890_000, 4),
    (["5600 xt", "5600xt"], 2_250_000, 2_650_000, 3_250_000, 0),
    (["arc a580", "a580"], 2_850_000, 3_250_000, 3_750_000, 1),
    (["3050"], 2_650_000, 3_090_000, 3_750_000, 3),
    (["1660 super", "1660 ti"], 2_650_000, 2_990_000, 3_550_000, 0),
    (["1660"], 2_350_000, 2_650_000, 3_150_000, 0),
    (["5500 xt", "5500xt"], 1_950_000, 2_250_000, 2_750_000, 0),
    (["6500 xt", "6500xt"], 2_150_000, 2_450_000, 2_890_000, 0),
    (["1650 super"], 2_300_000, 2_550_000, 2_950_000, 2),
    (["1650"], 2_100_000, 2_350_000, 2_750_000, 3),
    (["rx 580", "rx580"], 1_450_000, 1_750_000, 2_250_000, 3),
    (["rx 570", "rx570"], 1_250_000, 1_490_000, 1_890_000, 0),
    (["rx 6400", "6400"], 1_850_000, 2_150_000, 2_550_000, 0),
    (["arc a380", "a380"], 1_750_000, 1_990_000, 2_350_000, 0),
    (["arc a310", "a310"], 1_450_000, 1_650_000, 1_990_000, 0),
    (["1050 ti"], 1_650_000, 1_950_000, 2_350_000, 0),
    (["1050"], 1_350_000, 1_590_000, 1_950_000, 0),
    (["rx 550", "rx550"], 950_000, 1_190_000, 1_450_000, 0),
    (["gt 1030", "1030"], 1_100_000, 1_290_000, 1_590_000, 0),
    (["gt 730", "gt 710", "gt 610", "gt 210"], 450_000, 690_000, 950_000, 0),
]

COMPILED_GPU_BAND_PATTERNS: List[List[re.Pattern]] = [
    [re.compile(rf"(?<![a-z0-9]){re.escape(k)}(?![a-z0-9])", re.IGNORECASE) for k in row[0]]
    for row in GPU_ID_BANDS
]

POPULAR_GPU_AIB_KEYS = (
    "asus", "msi", "gigabyte", "zotac", "sapphire", "asrock",
    "powercolor", "inno3d", "galax", "colorful", "palit", "xfx"
)


# -----------------------------------------------------------------------------
# Tabel Kurasi Motherboard Populer Indonesia (Exact / Seri Spesifik)
# -----------------------------------------------------------------------------

CURATED_MOBO_RULES: List[Tuple[str, float, int]] = [
    (r"\bmsi\s+pro\s+h610m-[eg]\b", 1_180_000, 1),
    (r"\basus\s+prime\s+h610m-[kea]\b", 1_290_000, 1),
    (r"\basrock\s+h610m-hdv\b", 1_150_000, 1),
    (r"\basrock\s+a520m-hdv\b", 920_000, 0),
    (r"\bmsi\s+a520m-a\s+pro\b", 960_000, 0),
    (r"\bgigabyte\s+a520m\s+k\b", 950_000, 0),
    (r"\basrock\s+b450m-hdv\b", 1_090_000, 0),
    (r"\basrock\s+b450m\s+steel\s+legend\b", 1_490_000, 0),
    (r"\basrock\s+b550m-hdv\b", 1_390_000, 0),
    (r"\basrock\s+b550m\s+pro4\b", 1_650_000, 1),
    (r"\bmsi\s+b550m\s+pro-vdh\s+wifi\b", 1_790_000, 1),
    (r"\basus\s+prime\s+b550m-a\s+wifi\b", 1_850_000, 0),
    (r"\bmsi\s+pro\s+b760m-p\b", 1_790_000, 0),
    (r"\basus\s+b760m-ayw\s+wifi\b", 1_990_000, 0),
    (r"\bgigabyte\s+b760m\s+ds3h\b", 1_950_000, 0),
    (r"\basrock\s+b760m\s+pro\s+rs\b", 2_190_000, 1),
    (r"\bgigabyte\s+a620m\s+s2h\b", 1_590_000, 0),
    (r"\basrock\s+a620m-hdv/m\.2\b", 1_650_000, 0),
    (r"\basrock\s+b650m-h/m\.2\+", 1_850_000, 0),
    (r"\basrock\s+b650m-hdv/m\.2\b", 2_090_000, 0),
    (r"\basrock\s+b650m\s+pro\s+rs\s+wifi\b", 2_490_000, 0),
    (r"\basrock\s+b650m\s+pro\s+rs\b", 2_250_000, 0),
    (r"\bmsi\s+b650\s+gaming\s+plus\s+wifi\b", 2_890_000, 0),
    (r"\basus\s+prime\s+b650m-a\b", 2_450_000, 0),
]
COMPILED_MOBO_RULES = [(re.compile(pat, re.IGNORECASE), idr, cap) for pat, idr, cap in CURATED_MOBO_RULES]


# -----------------------------------------------------------------------------
# Tabel Kurasi PSU, Cooler, Case, Storage Populer Indonesia
# -----------------------------------------------------------------------------

CURATED_PSU_RULES: List[Tuple[str, float, int]] = [
    (r"\bmsi\s+mag\s+a550bnl?\b", 750_000, 1),
    (r"\bmsi\s+mag\s+a650bnl?\b", 920_000, 1),
    (r"\bmsi\s+mag\s+a750gl\b", 1_590_000, 0),
    (r"\bmsi\s+mag\s+a850gl\b", 1_850_000, 0),
    (r"\bmsi\s+mag\s+a1000gl\b", 2_590_000, 0),
    (r"\bcorsair\s+cx550m?\b", 790_000, 1),
    (r"\bcorsair\s+cx650m?\b", 980_000, 0),
    (r"\bcorsair\s+rm750e\b", 1_750_000, 1),
    (r"\bcorsair\s+rm850e\b", 2_050_000, 0),
    (r"\bcorsair\s+rm1000e\b", 2_690_000, 0),
    (r"\bfsp\s+group\s+hv\s+pro\b", 850_000, 1),
    (r"\bbe\s+quiet!\s+system\s+power\s+10\b.*650", 960_000, 1),
    (r"\bbe\s+quiet!\s+system\s+power\s+10\b", 790_000, 0),
]
COMPILED_PSU_RULES = [(re.compile(pat, re.IGNORECASE), idr, cap) for pat, idr, cap in CURATED_PSU_RULES]

CURATED_COOLER_RULES: List[Tuple[str, float, int, Optional[int]]] = [
    (r"\bdeepcool\s+ak400\s+digital\b", 590_000, 1, 180),
    (r"\bdeepcool\s+ak400\s+zero\s+dark\b", 520_000, 1, 180),
    (r"\bdeepcool\s+ak400\b", 420_000, 1, 180),
    (r"\bdeepcool\s+gammaxx\s+ag400\s+argb\b", 390_000, 1, 180),
    (r"\bdeepcool\s+ag400\b", 330_000, 1, 180),
    (r"\bdeepcool\s+ak620\s+digital\b", 1_050_000, 1, 220),
    (r"\bdeepcool\s+ak620\b", 850_000, 1, 220),
    (r"\bid-cooling\s+se-214-xt\b", 275_000, 1, 180),
    (r"\bid-cooling\s+se-224-xts\b", 340_000, 1, 180),
    (r"\bthermalright\s+assassin\s+x\b", 285_000, 0, 180),
    (r"\bthermalright\s+peerless\s+assassin\s+120\s+se\b", 590_000, 0, 220),
    (r"\bthermalright\s+phantom\s+spirit\s+120\s+se\b", 640_000, 0, 220),
    (r"\barctic\s+liquid\s+freezer\s+iii.*360\b", 1_650_000, 0, 280),
    (r"\barctic\s+liquid\s+freezer\s+iii.*240\b", 1_350_000, 0, 200),
]
COMPILED_COOLER_RULES = [
    (re.compile(pat, re.IGNORECASE), idr, cap, tdp_fix)
    for pat, idr, cap, tdp_fix in CURATED_COOLER_RULES
]

CURATED_CASE_RULES: List[Tuple[str, float, int]] = [
    (r"\bdeepcool\s+macube\s+110\b", 590_000, 1),
    (r"\bdeepcool\s+ch370\b", 790_000, 1),
    (r"\bcooler\s+master\s+masterbox\s+q300l\b", 650_000, 0),
    (r"\bmontech\s+x3\s+mesh\b", 790_000, 0),
    (r"\bmontech\s+air\s+100\s+argb\b", 850_000, 0),
    (r"\bmontech\s+xr\b", 990_000, 0),
    (r"\bmontech\s+air\s+903\s+max\b", 1_090_000, 0),
    (r"\bphanteks\s+xt\s+pro\s+ultra\b", 1_150_000, 0),
    (r"\bphanteks\s+xt\s+pro\b", 920_000, 0),
    (r"\blian\s+li\s+lancool\s+207\b", 1_290_000, 0),
    (r"\bnzxt\s+h5\s+flow\b", 1_290_000, 0),
    (r"\bcorsair\s+4000d\s+airflow\b", 1_390_000, 0),
    (r"\bnzxt\s+h9\s+flow\b", 2_250_000, 0),
]
COMPILED_CASE_RULES = [(re.compile(pat, re.IGNORECASE), idr, cap) for pat, idr, cap in CURATED_CASE_RULES]


# -----------------------------------------------------------------------------
# Sinkronisasi Per Kategori
# -----------------------------------------------------------------------------

def _sync_cpus(db: Session, rate: float) -> Dict[str, int]:
    curated_updated = 0
    activated = 0
    calibrated = 0

    rule_activated_counts = [0] * len(COMPILED_CPU_RULES)
    seen_curated_names = set()

    cpus = db.query(CPU).all()
    for cpu in cpus:
        if cpu.price is None or cpu.price <= 0:
            continue
        name = (cpu.name or "").strip()
        is_est = is_estimated_price(cpu.price)
        sock = (cpu.socket or "").upper().strip()
        cores = cpu.core_count or 4

        matched_rule = False
        for idx, (rgx, idr_price, max_act) in enumerate(COMPILED_CPU_RULES):
            if rgx.search(name):
                matched_rule = True
                jittered_idr = idr_price * (1.0 + deterministic_jitter(name, 0.02))
                new_usd = idr_to_safe_usd(jittered_idr, rate)
                name_key = name.lower()
                if not is_est:
                    if abs(cpu.price - new_usd) > 0.02:
                        cpu.price = new_usd
                        curated_updated += 1
                elif rule_activated_counts[idx] < max_act and name_key not in seen_curated_names:
                    cpu.price = new_usd
                    rule_activated_counts[idx] += 1
                    seen_curated_names.add(name_key)
                    activated += 1
                break

        if matched_rule or is_est:
            continue

        # Metode 2: Kalibrasi rentang wajar untuk CPU non-.37 lainnya
        if sock in LEGACY_DDR3_SOCKETS:
            if cores <= 2:
                min_idr, anchor_idr, max_idr = 130_000, 220_000, 340_000
            elif cores <= 4 and not ("i7-" in name.lower() or "xeon" in name.lower()):
                min_idr, anchor_idr, max_idr = 260_000, 390_000, 540_000
            else:
                min_idr, anchor_idr, max_idr = 480_000, 720_000, 980_000
        elif sock in LEGACY_DDR4_SOCKETS:
            if cores <= 2:
                min_idr, anchor_idr, max_idr = 250_000, 420_000, 580_000
            elif cores <= 4:
                min_idr, anchor_idr, max_idr = 550_000, 890_000, 1_350_000
            elif cores <= 6:
                min_idr, anchor_idr, max_idr = 1_100_000, 1_550_000, 2_100_000
            else:
                min_idr, anchor_idr, max_idr = 1_650_000, 2_250_000, 3_100_000
        elif any(h in sock for h in ["TR4", "TRX4", "WRX", "2066", "3647", "4677"]):
            min_idr, anchor_idr, max_idr = 4_500_000, 14_000_000, 48_000_000
        else:
            # AM4, AM5, LGA1700, LGA1851
            if cores <= 4:
                min_idr, anchor_idr, max_idr = 700_000, 1_250_000, 2_150_000
            elif cores <= 6:
                min_idr, anchor_idr, max_idr = 1_150_000, 2_150_000, 4_250_000
            elif cores <= 8:
                min_idr, anchor_idr, max_idr = 2_250_000, 3_950_000, 7_950_000
            elif cores <= 16:
                min_idr, anchor_idr, max_idr = 3_150_000, 5_650_000, 10_500_000
            else:
                min_idr, anchor_idr, max_idr = 5_200_000, 8_200_000, 12_800_000

        new_usd = _calibrate_band_idr(cpu.price, min_idr, anchor_idr, max_idr, rate, name)
        if new_usd is not None and abs(new_usd - cpu.price) > 0.02:
            cpu.price = new_usd
            calibrated += 1

    return {"curated": curated_updated, "activated": activated, "calibrated": calibrated, "meta": 0}


def _sync_gpus(db: Session, rate: float) -> Dict[str, int]:
    curated_updated = 0
    activated = 0
    calibrated = 0

    band_activated_counts = [0] * len(GPU_ID_BANDS)
    seen_activated_names = set()

    gpus = db.query(VideoCard).all()
    for gpu in gpus:
        if gpu.price is None or gpu.price <= 0:
            continue
        name = (gpu.name or "").strip()
        chipset = (gpu.chipset or "").strip()
        text = f"{chipset} {name}".lower()
        is_est = is_estimated_price(gpu.price)
        vram = gpu.memory or 4

        matched_band_idx: Optional[int] = None
        for idx, patterns in enumerate(COMPILED_GPU_BAND_PATTERNS):
            if any(p.search(text) for p in patterns):
                matched_band_idx = idx
                break

        if matched_band_idx is not None:
            keywords, min_idr, anchor_idr, max_idr, max_act = GPU_ID_BANDS[matched_band_idx]

            # Diferensiasi khusus kapasitas VRAM yang berpengaruh besar pada harga pasar
            vram_mult = 1.0
            if "4060 ti" in text and vram >= 16:
                vram_mult = 1.15
            elif "5060 ti" in text and vram >= 16:
                vram_mult = 1.14
            elif "9060 xt" in text and vram >= 16:
                vram_mult = 1.15
            elif "3060" in text and vram <= 8 and "ti" not in text:
                vram_mult = 0.90
            elif "3050" in text and vram >= 8:
                vram_mult = 1.08
            elif "3050" in text and vram <= 6:
                vram_mult = 0.90
            elif "rx 580" in text and vram <= 4:
                vram_mult = 0.85

            eff_min = min_idr * vram_mult
            eff_anchor = anchor_idr * vram_mult
            eff_max = max_idr * vram_mult

            if not is_est:
                # Metode 1+2: Koreksi varian ritel non-.37 agar tetap berada di pita harga pasar ID sesuai strata merek
                sub_mult = _get_sub_tier_multiplier(name)
                cur_idr = gpu.price * rate
                if cur_idr > eff_max or cur_idr < eff_min:
                    new_usd = _calibrate_band_idr(
                        gpu.price, eff_min, eff_anchor * sub_mult, eff_max, rate, name,
                        allow_within_band_passthrough=False
                    )
                    if new_usd is not None and abs(new_usd - gpu.price) > 0.02:
                        gpu.price = new_usd
                        calibrated += 1
                else:
                    # Jika sudah dalam rentang namun masih terlalu mahal dibanding tier merek nyata (> +12% dari anchor*mult)
                    target_idr = min(eff_max, max(eff_min, eff_anchor * sub_mult * (1.0 + deterministic_jitter(name, 0.03))))
                    if cur_idr > target_idr * 1.15 or cur_idr < target_idr * 0.85:
                        gpu.price = idr_to_safe_usd(target_idr, rate)
                        curated_updated += 1
            else:
                # Re-plan guard: hanya aktifkan .37 GPU populer jika spek length & memory lengkap
                has_complete_specs = (gpu.length is not None and gpu.length > 0 and gpu.memory is not None and gpu.memory > 0)
                is_popular_aib = any(b in name.lower() for b in POPULAR_GPU_AIB_KEYS)
                name_key = name.lower()
                if (
                    has_complete_specs
                    and is_popular_aib
                    and band_activated_counts[matched_band_idx] < max_act
                    and name_key not in seen_activated_names
                ):
                    target_idr = min(eff_max, max(eff_min, eff_anchor * _get_sub_tier_multiplier(name)))
                    gpu.price = idr_to_safe_usd(target_idr, rate)
                    band_activated_counts[matched_band_idx] += 1
                    seen_activated_names.add(name_key)
                    activated += 1
            continue

        if is_est:
            continue

        # Metode 2 Fallback untuk GPU Workstation / generasi lain non-.37
        is_workstation = any(w in text for w in ["quadro", "rtx a", "ada", "pro w", "radeon pro", "tesla"])
        if is_workstation:
            if vram >= 20:
                min_idr, anchor_idr, max_idr = 12_000_000, 26_000_000, 48_000_000
            elif vram >= 12:
                min_idr, anchor_idr, max_idr = 6_500_000, 12_500_000, 24_000_000
            elif vram >= 8:
                min_idr, anchor_idr, max_idr = 3_200_000, 5_800_000, 11_000_000
            else:
                min_idr, anchor_idr, max_idr = 1_400_000, 2_600_000, 5_200_000
        else:
            if vram >= 16:
                min_idr, anchor_idr, max_idr = 6_500_000, 11_500_000, 19_500_000
            elif vram >= 10:
                min_idr, anchor_idr, max_idr = 4_200_000, 7_200_000, 12_500_000
            elif vram >= 8:
                min_idr, anchor_idr, max_idr = 2_400_000, 4_200_000, 6_800_000
            elif vram >= 6:
                min_idr, anchor_idr, max_idr = 1_900_000, 2_900_000, 4_300_000
            elif vram >= 4:
                min_idr, anchor_idr, max_idr = 1_100_000, 1_850_000, 2_750_000
            else:
                min_idr, anchor_idr, max_idr = 450_000, 850_000, 1_450_000

        new_usd = _calibrate_band_idr(gpu.price, min_idr, anchor_idr, max_idr, rate, name)
        if new_usd is not None and abs(new_usd - gpu.price) > 0.02:
            gpu.price = new_usd
            calibrated += 1

    return {"curated": curated_updated, "activated": activated, "calibrated": calibrated, "meta": 0}


def _sync_motherboards(db: Session, rate: float) -> Dict[str, int]:
    curated_updated = 0
    activated = 0
    calibrated = 0
    rule_act_counts = [0] * len(COMPILED_MOBO_RULES)
    seen_curated_names = set()

    mobo_bands: List[Tuple[Sequence[str], float, float, float]] = [
        (["trx40", "wrx80", "wrx90"], 5_500_000, 8_500_000, 14_500_000),
        (["x870e", "z890", "x670e"], 4_200_000, 5_650_000, 9_800_000),
        (["x870", "x670"], 3_450_000, 4_450_000, 7_800_000),
        (["z790"], 3_150_000, 4_150_000, 7_200_000),
        (["z690", "z590", "z490"], 2_450_000, 3_250_000, 5_400_000),
        (["b860"], 2_250_000, 2_850_000, 4_250_000),
        (["b850", "b840"], 2_050_000, 2_650_000, 4_350_000),
        (["b650e"], 2_350_000, 3_100_000, 4_650_000),
        (["b650"], 1_850_000, 2_450_000, 3_950_000),
        (["a620"], 1_450_000, 1_750_000, 2_350_000),
        (["b760"], 1_650_000, 2_050_000, 3_350_000),
        (["b660"], 1_550_000, 1_850_000, 2_750_000),
        (["x570"], 2_150_000, 2_850_000, 4_600_000),
        (["b550"], 1_350_000, 1_750_000, 2_750_000),
        (["b450"], 1_050_000, 1_290_000, 1_850_000),
        (["a520"], 850_000, 990_000, 1_350_000),
        (["a320"], 780_000, 920_000, 1_250_000),
        (["h610"], 1_050_000, 1_250_000, 1_650_000),
        (["h510", "h410", "h310"], 850_000, 1_050_000, 1_450_000),
        (["b560", "b460", "b365"], 1_250_000, 1_550_000, 2_250_000),
    ]

    mobos = db.query(Motherboard).all()
    for mobo in mobos:
        if mobo.price is None or mobo.price <= 0:
            continue
        name = (mobo.name or "").strip()
        name_low = name.lower()
        sock = (mobo.socket or "").upper().strip()
        is_est = is_estimated_price(mobo.price)

        matched_rule = False
        for idx, (rgx, idr_price, max_act) in enumerate(COMPILED_MOBO_RULES):
            if rgx.search(name):
                matched_rule = True
                new_usd = idr_to_safe_usd(idr_price * (1.0 + deterministic_jitter(name, 0.02)), rate)
                n_key = name_low
                if not is_est:
                    if abs(mobo.price - new_usd) > 0.02:
                        mobo.price = new_usd
                        curated_updated += 1
                elif (
                    rule_act_counts[idx] < max_act
                    and n_key not in seen_curated_names
                    and mobo.socket and mobo.form_factor and mobo.ddr_type
                ):
                    mobo.price = new_usd
                    rule_act_counts[idx] += 1
                    seen_curated_names.add(n_key)
                    activated += 1
                break

        if matched_rule or is_est:
            continue

        if sock in LEGACY_DDR3_SOCKETS:
            if any(k in name_low for k in ["z77", "z87", "z97", "z68", "990fx", "crosshair", "maximus", "sabertooth"]):
                min_idr, anchor_idr, max_idr = 560_000, 720_000, 920_000
            elif any(k in name_low for k in ["b75", "b85", "h77", "h87", "h97", "a88", "a78", "970"]):
                min_idr, anchor_idr, max_idr = 440_000, 590_000, 760_000
            else:
                min_idr, anchor_idr, max_idr = 350_000, 460_000, 610_000
        else:
            wifi_add = 250_000 if mobo.has_wifi else 0
            atx_add = 150_000 if (mobo.form_factor or "").lower().strip() == "atx" else 0
            found_band = None
            for keys, b_min, b_anc, b_max in mobo_bands:
                if any(k in name_low for k in keys):
                    found_band = (b_min + wifi_add, b_anc + wifi_add + atx_add, b_max + wifi_add + atx_add * 2)
                    break
            if found_band:
                min_idr, anchor_idr, max_idr = found_band
            elif sock in ("AM5", "LGA1851"):
                min_idr, anchor_idr, max_idr = 1_650_000 + wifi_add, 2_450_000 + wifi_add, 4_500_000 + wifi_add
            else:
                min_idr, anchor_idr, max_idr = 850_000 + wifi_add, 1_450_000 + wifi_add, 2_650_000 + wifi_add

        new_usd = _calibrate_band_idr(mobo.price, min_idr, anchor_idr, max_idr, rate, name)
        if new_usd is not None and abs(new_usd - mobo.price) > 0.02:
            mobo.price = new_usd
            calibrated += 1

    return {"curated": curated_updated, "activated": activated, "calibrated": calibrated, "meta": 0}


def _sync_memories(db: Session, rate: float) -> Dict[str, int]:
    curated_updated = 0
    calibrated = 0

    mems = db.query(Memory).all()
    for mem in mems:
        if mem.price is None or mem.price <= 0 or is_estimated_price(mem.price):
            continue
        if is_non_desktop_ram(mem.name):
            continue

        name = (mem.name or "").strip()
        name_low = name.lower()
        stype = (mem.speed_type or "DDR4").upper().strip()
        gb = mem.total_gb or 16
        mhz = mem.speed_mhz or (3200 if stype == "DDR4" else (5600 if stype == "DDR5" else 1600))
        has_rgb = 1.08 if ("rgb" in name_low or "trident z" in name_low or "dominator" in name_low) else 1.0

        if stype == "DDR3":
            if gb <= 4:
                min_idr, anchor_idr, max_idr = 110_000, 155_000, min(200_000, 11.40 * rate)
            elif gb <= 8:
                min_idr, anchor_idr, max_idr = 170_000, 225_000, min(285_000, 15.90 * rate)
            elif gb <= 16:
                min_idr, anchor_idr, max_idr = 300_000, 395_000, min(495_000, 27.90 * rate)
            else:
                min_idr, anchor_idr, max_idr = 560_000, 720_000, min(860_000, 47.90 * rate)
        elif stype == "DDR5":
            if gb <= 8:
                min_idr, anchor_idr, max_idr = 340_000, 440_000, 590_000
            elif gb <= 16:
                if mhz > 5600:
                    min_idr, anchor_idr, max_idr = 790_000, 980_000, 1_350_000
                else:
                    min_idr, anchor_idr, max_idr = 690_000, 850_000, 1_150_000
            elif gb <= 32:
                if mhz > 6400:
                    min_idr, anchor_idr, max_idr = 1_850_000, 2_250_000, 3_400_000
                elif mhz >= 5800:
                    min_idr, anchor_idr, max_idr = 1_550_000, 1_850_000, 2_550_000
                else:
                    min_idr, anchor_idr, max_idr = 1_320_000, 1_590_000, 2_100_000
            elif gb <= 48:
                min_idr, anchor_idr, max_idr = 2_150_000, 2_650_000, 3_600_000
            elif gb <= 64:
                min_idr, anchor_idr, max_idr = 2_750_000, 3_450_000, 4_850_000
            else:
                scale = gb / 64.0
                min_idr, anchor_idr, max_idr = 2_750_000 * scale, 3_450_000 * scale, 4_950_000 * scale
        else:
            # DDR4
            if gb <= 8:
                min_idr, anchor_idr, max_idr = 230_000, 310_000, 430_000
            elif gb <= 16:
                if mhz > 3600:
                    min_idr, anchor_idr, max_idr = 580_000, 740_000, 1_050_000
                else:
                    min_idr, anchor_idr, max_idr = 450_000, 560_000, 780_000
            elif gb <= 32:
                if mhz > 3600:
                    min_idr, anchor_idr, max_idr = 1_120_000, 1_420_000, 1_990_000
                else:
                    min_idr, anchor_idr, max_idr = 880_000, 1_090_000, 1_450_000
            elif gb <= 64:
                min_idr, anchor_idr, max_idr = 1_690_000, 2_150_000, 2_950_000
            else:
                scale = gb / 64.0
                min_idr, anchor_idr, max_idr = 1_750_000 * scale, 2_250_000 * scale, 3_150_000 * scale

        min_idr *= has_rgb
        anchor_idr *= has_rgb
        max_idr *= has_rgb

        new_usd = _calibrate_band_idr(mem.price, min_idr, anchor_idr, max_idr, rate, name)
        if new_usd is not None and abs(new_usd - mem.price) > 0.02:
            mem.price = new_usd
            calibrated += 1

    return {"curated": curated_updated, "activated": 0, "calibrated": calibrated, "meta": 0}


def _sync_storages(db: Session, rate: float) -> Dict[str, int]:
    curated_updated = 0
    activated = 0
    calibrated = 0
    activated_curated_keys = set()

    curated_nvme_patterns = (
        ("kingston nv2", 1), ("kingston nv3", 1), ("crucial p3 plus", 1),
        ("samsung 980 pro", 1), ("samsung 990 pro", 0), ("sn580", 0),
        ("sn770", 0), ("sn850x", 0), ("mp44l", 0), ("crucial mx500", 1),
    )

    storages = db.query(Storage).all()
    for st in storages:
        if st.price is None or st.price <= 0:
            continue
        name = (st.name or "").strip()
        name_low = name.lower()
        stype = (st.type or "SSD").upper().strip()
        iface = (st.interface or "").upper()
        cap = st.capacity or 500
        is_est = is_estimated_price(st.price)

        is_hdd = ("HDD" in stype) or ("RPM" in stype) or stype.isdigit()
        is_gen5 = ("5.0" in iface) or any(k in name_low for k in ["9100", "t700", "t705", "sn8100", "mp700"])
        is_nvme = ("PCIE" in iface) or ("NVME" in iface) or ("M.2" in (st.form_factor or "").upper() and "SATA" not in iface)
        is_flagship_gen4 = any(k in name_low for k in ["990 pro", "980 pro", "sn850x", "kc3000", "fury renegade", "t500", "firecuda 530", "p44 pro"])

        if is_hdd:
            if cap <= 500:
                min_idr, anchor_idr, max_idr = 220_000, 320_000, 480_000
            elif cap <= 1024:
                min_idr, anchor_idr, max_idr = 650_000, 790_000, 990_000
            elif cap <= 2048:
                min_idr, anchor_idr, max_idr = 950_000, 1_150_000, 1_450_000
            elif cap <= 4096:
                min_idr, anchor_idr, max_idr = 1_550_000, 1_850_000, 2_390_000
            else:
                tb = max(4.0, cap / 1000.0)
                min_idr, anchor_idr, max_idr = tb * 350_000, tb * 440_000, tb * 580_000
        elif is_gen5:
            tb = max(0.5, cap / 1000.0)
            min_idr, anchor_idr, max_idr = tb * 1_750_000, tb * 2_250_000, tb * 2_950_000
        elif is_nvme:
            tier_mult = 1.25 if is_flagship_gen4 else 1.0
            if cap <= 256:
                min_idr, anchor_idr, max_idr = 320_000, 410_000, 560_000
            elif cap <= 512:
                min_idr, anchor_idr, max_idr = 540_000, 680_000 * tier_mult, 990_000 * tier_mult
            elif cap <= 1024:
                min_idr, anchor_idr, max_idr = 890_000, 1_120_000 * tier_mult, 1_650_000 * tier_mult
            elif cap <= 2048:
                min_idr, anchor_idr, max_idr = 1_750_000, 2_150_000 * tier_mult, 3_050_000 * tier_mult
            elif cap <= 4096:
                min_idr, anchor_idr, max_idr = 3_550_000, 4_550_000 * tier_mult, 6_400_000 * tier_mult
            else:
                tb = max(4.0, cap / 1000.0)
                min_idr, anchor_idr, max_idr = tb * 880_000, tb * 1_150_000, tb * 1_650_000
        else:
            # SATA SSD
            if cap <= 256:
                min_idr, anchor_idr, max_idr = 280_000, 360_000, 490_000
            elif cap <= 512:
                min_idr, anchor_idr, max_idr = 470_000, 580_000, 780_000
            elif cap <= 1024:
                min_idr, anchor_idr, max_idr = 820_000, 990_000, 1_320_000
            elif cap <= 2048:
                min_idr, anchor_idr, max_idr = 1_490_000, 1_850_000, 2_450_000
            else:
                tb = max(2.0, cap / 1000.0)
                min_idr, anchor_idr, max_idr = tb * 750_000, tb * 950_000, tb * 1_350_000

        if is_est:
            if cap >= 500:
                for pat, limit_cnt in curated_nvme_patterns:
                    act_key = f"{pat}:{cap}"
                    if pat in name_low and act_key not in activated_curated_keys and limit_cnt > 0:
                        st.price = idr_to_safe_usd(anchor_idr * (1.0 + deterministic_jitter(name, 0.02)), rate)
                        activated_curated_keys.add(act_key)
                        activated += 1
                        break
            continue

        new_usd = _calibrate_band_idr(st.price, min_idr, anchor_idr, max_idr, rate, name)
        if new_usd is not None and abs(new_usd - st.price) > 0.02:
            st.price = new_usd
            calibrated += 1

    return {"curated": curated_updated, "activated": activated, "calibrated": calibrated, "meta": 0}


def _sync_psus(db: Session, rate: float) -> Dict[str, int]:
    curated_updated = 0
    activated = 0
    calibrated = 0
    meta_fixed = 0
    rule_act_counts = [0] * len(COMPILED_PSU_RULES)
    seen_curated_names = set()

    psus = db.query(PowerSupply).all()
    for psu in psus:
        if psu.price is None or psu.price <= 0:
            continue
        name = (psu.name or "").strip()
        name_low = name.lower()
        is_est = is_estimated_price(psu.price)

        # Fix metadata efisiensi PSU populer agar lolos filter sertifikasi 80+
        if re.search(r"\bcorsair\s+rm\d{3,4}e\b", name_low) and not psu.efficiency:
            psu.efficiency = "gold"
            meta_fixed += 1
        elif "hv pro" in name_low and (psu.efficiency or "").lower() == "plus":
            psu.efficiency = "bronze"
            meta_fixed += 1

        matched_rule = False
        for idx, (rgx, idr_price, max_act) in enumerate(COMPILED_PSU_RULES):
            if rgx.search(name):
                matched_rule = True
                new_usd = idr_to_safe_usd(idr_price * (1.0 + deterministic_jitter(name, 0.02)), rate)
                n_key = name_low
                if not is_est:
                    if abs(psu.price - new_usd) > 0.02:
                        psu.price = new_usd
                        curated_updated += 1
                elif rule_act_counts[idx] < max_act and n_key not in seen_curated_names and psu.wattage:
                    psu.price = new_usd
                    rule_act_counts[idx] += 1
                    seen_curated_names.add(n_key)
                    activated += 1
                break

        if matched_rule or is_est:
            continue

        watt = psu.wattage or 550
        eff_low = (psu.efficiency or "").lower()
        if "fanless" in name_low or "prime" in name_low or "titanium" in eff_low:
            eff_add = 1_150_000
        elif "platinum" in eff_low:
            eff_add = 650_000
        elif "gold" in eff_low:
            eff_add = 280_000
        else:
            eff_add = 0

        if watt <= 500:
            min_idr, anchor_idr, max_idr = 420_000 + eff_add, 580_000 + eff_add, 950_000 + eff_add
        elif watt <= 600:
            min_idr, anchor_idr, max_idr = 580_000 + eff_add, 760_000 + eff_add, 1_190_000 + eff_add
        elif watt <= 650:
            min_idr, anchor_idr, max_idr = 720_000 + eff_add, 940_000 + eff_add, 1_450_000 + eff_add
        elif watt <= 750:
            min_idr, anchor_idr, max_idr = 950_000 + eff_add, 1_290_000 + eff_add, 1_980_000 + eff_add
        elif watt <= 850:
            min_idr, anchor_idr, max_idr = 1_250_000 + eff_add, 1_690_000 + eff_add, 2_590_000 + eff_add
        elif watt <= 1050:
            min_idr, anchor_idr, max_idr = 1_850_000, 2_550_000, 3_950_000
        else:
            min_idr, anchor_idr, max_idr = 2_650_000, 3_650_000, 5_800_000

        new_usd = _calibrate_band_idr(psu.price, min_idr, anchor_idr, max_idr, rate, name)
        if new_usd is not None and abs(new_usd - psu.price) > 0.02:
            psu.price = new_usd
            calibrated += 1

    return {"curated": curated_updated, "activated": activated, "calibrated": calibrated, "meta": meta_fixed}


def _sync_coolers(db: Session, rate: float) -> Dict[str, int]:
    curated_updated = 0
    activated = 0
    calibrated = 0
    meta_fixed = 0
    rule_act_counts = [0] * len(COMPILED_COOLER_RULES)
    seen_curated_names = set()

    coolers = db.query(CPUCooler).all()
    for cooler in coolers:
        if cooler.price is None or cooler.price <= 0:
            continue
        name = (cooler.name or "").strip()
        name_low = name.lower()
        is_est = is_estimated_price(cooler.price)

        matched_rule = False
        for idx, (rgx, idr_price, max_act, tdp_fix) in enumerate(COMPILED_COOLER_RULES):
            if rgx.search(name):
                matched_rule = True
                if tdp_fix and (cooler.tdp_rating or 0) < tdp_fix:
                    cooler.tdp_rating = tdp_fix
                    meta_fixed += 1
                new_usd = idr_to_safe_usd(idr_price * (1.0 + deterministic_jitter(name, 0.02)), rate)
                n_key = name_low
                if not is_est:
                    if abs(cooler.price - new_usd) > 0.02:
                        cooler.price = new_usd
                        curated_updated += 1
                elif rule_act_counts[idx] < max_act and n_key not in seen_curated_names:
                    cooler.price = new_usd
                    rule_act_counts[idx] += 1
                    seen_curated_names.add(n_key)
                    activated += 1
                break

        if matched_rule or is_est:
            continue

        ctype = (cooler.cooler_type or "air").lower()
        size_val = cooler.size or 0
        tdp_rat = cooler.tdp_rating or 120
        if ctype == "liquid" or size_val >= 120:
            if size_val >= 360:
                min_idr, anchor_idr, max_idr = 1_190_000, 1_750_000, 3_650_000
            elif size_val >= 240:
                min_idr, anchor_idr, max_idr = 850_000, 1_250_000, 2_450_000
            else:
                min_idr, anchor_idr, max_idr = 590_000, 850_000, 1_450_000
        elif tdp_rat >= 200:
            min_idr, anchor_idr, max_idr = 450_000, 690_000, 1_450_000
        else:
            min_idr, anchor_idr, max_idr = 190_000, 350_000, 750_000

        new_usd = _calibrate_band_idr(cooler.price, min_idr, anchor_idr, max_idr, rate, name)
        if new_usd is not None and abs(new_usd - cooler.price) > 0.02:
            cooler.price = new_usd
            calibrated += 1

    return {"curated": curated_updated, "activated": activated, "calibrated": calibrated, "meta": meta_fixed}


def _sync_cases(db: Session, rate: float) -> Dict[str, int]:
    curated_updated = 0
    activated = 0
    calibrated = 0
    rule_act_counts = [0] * len(COMPILED_CASE_RULES)
    seen_curated_names = set()

    cases = db.query(Case).all()
    for case_item in cases:
        if case_item.price is None or case_item.price <= 0:
            continue
        name = (case_item.name or "").strip()
        name_low = name.lower()
        is_est = is_estimated_price(case_item.price)

        matched_rule = False
        for idx, (rgx, idr_price, max_act) in enumerate(COMPILED_CASE_RULES):
            if rgx.search(name):
                matched_rule = True
                new_usd = idr_to_safe_usd(idr_price * (1.0 + deterministic_jitter(name, 0.02)), rate)
                n_key = name_low
                if not is_est:
                    if abs(case_item.price - new_usd) > 0.02:
                        case_item.price = new_usd
                        curated_updated += 1
                elif rule_act_counts[idx] < max_act and n_key not in seen_curated_names and case_item.type:
                    case_item.price = new_usd
                    rule_act_counts[idx] += 1
                    seen_curated_names.add(n_key)
                    activated += 1
                break

        if matched_rule or is_est:
            continue

        ctype = (case_item.type or "").lower()
        if "full tower" in ctype:
            min_idr, anchor_idr, max_idr = 1_150_000, 1_850_000, 3_850_000
        elif "itx" in ctype:
            min_idr, anchor_idr, max_idr = 650_000, 1_150_000, 2_450_000
        elif "microatx mini" in ctype or "mini tower" in ctype or "desktop" in ctype or "htpc" in ctype:
            min_idr, anchor_idr, max_idr = 390_000, 590_000, 1_250_000
        elif "microatx mid" in ctype:
            min_idr, anchor_idr, max_idr = 480_000, 720_000, 1_550_000
        else:
            min_idr, anchor_idr, max_idr = 590_000, 920_000, 2_250_000

        new_usd = _calibrate_band_idr(case_item.price, min_idr, anchor_idr, max_idr, rate, name)
        if new_usd is not None and abs(new_usd - case_item.price) > 0.02:
            case_item.price = new_usd
            calibrated += 1

    return {"curated": curated_updated, "activated": activated, "calibrated": calibrated, "meta": 0}


def _sync_wireless_and_fans(db: Session, rate: float) -> Dict[str, int]:
    calibrated = 0

    for wc in db.query(WirelessCard).all():
        if wc.price is None or wc.price <= 0 or is_estimated_price(wc.price):
            continue
        proto = (wc.protocol or "").lower()
        if "wi-fi 7" in proto or "802.11be" in proto:
            min_idr, anchor_idr, max_idr = 650_000, 890_000, 1_450_000
        elif "wi-fi 6" in proto or "802.11ax" in proto:
            min_idr, anchor_idr, max_idr = 310_000, 480_000, 790_000
        elif "wi-fi 5" in proto or "802.11ac" in proto:
            min_idr, anchor_idr, max_idr = 180_000, 270_000, 450_000
        else:
            min_idr, anchor_idr, max_idr = 110_000, 165_000, 260_000
        new_usd = _calibrate_band_idr(wc.price, min_idr, anchor_idr, max_idr, rate, wc.name or "")
        if new_usd is not None and abs(new_usd - wc.price) > 0.02:
            wc.price = new_usd
            calibrated += 1

    for fan in db.query(CaseFan).all():
        if fan.price is None or fan.price <= 0 or is_estimated_price(fan.price):
            continue
        new_usd = _calibrate_band_idr(fan.price, 60_000, 160_000, 480_000, rate, fan.name or "")
        if new_usd is not None and abs(new_usd - fan.price) > 0.02:
            fan.price = new_usd
            calibrated += 1

    return {"curated": 0, "activated": 0, "calibrated": calibrated, "meta": 0}


def sync_indonesian_market_prices(db: Session, force: bool = False) -> Dict[str, Any]:
    """
    Menyelaraskan harga seluruh komponen PC di basis data dengan harga pasar Indonesia
    menggunakan kombinasi:
      - Metode 1: Katalog harga ritel kurasi ~200 SKU/model populer Indonesia + aktivasi
        selektif komponen favorit yang sebelumnya bertanda estimasi .37 (mis. Ryzen 5 7500F).
      - Metode 2: Kalibrasi batas rentang harga wajar (min-max band) berbasis spesifikasi
        dan chipset untuk menghilangkan anomali harga kolektor Amazon/PCPartPicker.

    Idempoten saat force=False melalui SystemSetting 'market_price_sync_version'.
    """
    sync_setting = db.query(SystemSetting).filter(SystemSetting.key == "market_price_sync_version").first()
    if not force and sync_setting and sync_setting.value == MARKET_SYNC_VERSION:
        return {"skipped": True, "version": MARKET_SYNC_VERSION}

    rate = get_active_usd_to_idr(db)
    category_workers = [
        _sync_cpus,
        _sync_gpus,
        _sync_motherboards,
        _sync_memories,
        _sync_storages,
        _sync_psus,
        _sync_coolers,
        _sync_cases,
        _sync_wireless_and_fans,
    ]

    totals = {
        "skipped": False,
        "version": MARKET_SYNC_VERSION,
        "usd_to_idr": rate,
        "curated_updated": 0,
        "activated_from_est": 0,
        "band_calibrated": 0,
        "metadata_fixed": 0,
        "total_updated": 0,
    }

    for worker in category_workers:
        res = worker(db, rate)
        totals["curated_updated"] += res["curated"]
        totals["activated_from_est"] += res["activated"]
        totals["band_calibrated"] += res["calibrated"]
        totals["metadata_fixed"] += res["meta"]

    totals["total_updated"] = (
        totals["curated_updated"] + totals["activated_from_est"] + totals["band_calibrated"]
    )

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    if not sync_setting:
        sync_setting = SystemSetting(
            key="market_price_sync_version",
            value=MARKET_SYNC_VERSION,
            updated_at=now_str,
        )
        db.add(sync_setting)
    else:
        sync_setting.value = MARKET_SYNC_VERSION
        sync_setting.updated_at = now_str

    db.commit()
    return totals
