import os
import csv
import re
import json
from datetime import datetime
from pathlib import Path
from typing import Optional, Dict, Any

from database import engine, SessionLocal, init_db
from models import (
    CPU, Motherboard, VideoCard, Memory, PowerSupply, Case,
    CPUCooler, Storage, WirelessCard, CaseFan, Admin, QuickTemplate,
    SystemSetting
)
from auth.auth_handler import get_password_hash

DB_MIGRATION_VERSION = "v8_tdp_sodimm_clean"

# Path CSV dataset
BASE_DIR = Path(__file__).resolve().parent
DATASET_DIR = BASE_DIR.parent / "pc-part-dataset-main" / "data" / "csv"


def safe_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    val_str = str(val).strip()
    if not val_str or val_str.lower() in ["none", "null", "nan", ""]:
        return None
    try:
        return float(val_str.replace(",", ""))
    except ValueError:
        parts = val_str.split(",")
        try:
            return float(parts[-1].strip())
        except Exception:
            return None


def safe_int(val: Any) -> Optional[int]:
    if val is None:
        return None
    val_str = str(val).strip()
    if not val_str or val_str.lower() in ["none", "null", "nan", ""]:
        return None
    try:
        return int(float(val_str.replace(",", "")))
    except ValueError:
        parts = val_str.split(",")
        try:
            return int(float(parts[-1].strip()))
        except Exception:
            return None


def safe_bool(val: Any) -> Optional[bool]:
    if val is None:
        return None
    val_str = str(val).strip().lower()
    if val_str in ["true", "1", "yes", "t"]:
        return True
    if val_str in ["false", "0", "no", "f"]:
        return False
    return None


# -----------------------------------------------------------------------------
# Parser & Derivasi Spesifikasi Khusus
# -----------------------------------------------------------------------------

SODIMM_REGEXES = [
    re.compile(r"\bCT(?:\d+K)?\d+G\d+C\d+S\d*\b", re.IGNORECASE),
    re.compile(r"\bCT(?:\d+K)?\d+G4SF[A-Z0-9]+\b", re.IGNORECASE),
    re.compile(r"\b(?:SP|SU)\d+GBSFU", re.IGNORECASE),
    re.compile(r"\bCMSX", re.IGNORECASE),
    re.compile(r"\bF[345A]-\d+C\d+[A-Z]*-\d+G(?:RS|SL|RSL|SQ|SR)\b", re.IGNORECASE),
    re.compile(r"\bKF\d+S\d+", re.IGNORECASE),
    re.compile(r"\bKVR\d+S\d+", re.IGNORECASE),
    re.compile(r"\b(?:FURY\s+IMPACT|KINGSTON\s+IMPACT|PATRIOT\s+MAC|MAC\s+MEMORY)\b", re.IGNORECASE),
]


def is_laptop_sodimm_ram(name: Optional[str]) -> bool:
    """
    Poin 2 (Revisi 3): Deteksi ketat apakah modul RAM adalah RAM Laptop (SODIMM / SO-DIMM)
    berdasarkan kata kunci maupun pola part-number pabrikan (Crucial CT..S5/S4, Corsair CMSX,
    G.Skill GRS, Kingston FURY Impact / KF..S.. / KVR..S.., Mac Memory).
    """
    if not name:
        return False
    upper = name.upper().strip()
    keywords = [
        "SODIMM", "SO-DIMM", "LAPTOP", "NOTEBOOK", "APPLE", "MACBOOK",
        "FURY IMPACT", "MAC MEMORY", "204-PIN", "260-PIN", "262-PIN", "RIPJAWS SO"
    ]
    if any(k in upper for k in keywords):
        return True
    for rgx in SODIMM_REGEXES:
        if rgx.search(name):
            return True
    return False


SERVER_ECC_REGEXES = [
    re.compile(r"\bM3(?:86|93)[A-Z0-9]+\b", re.IGNORECASE),              # Samsung RDIMM / LRDIMM
    re.compile(r"\bCT(?:\d+K)?\d+G\d+(?:RFD|RFS|R4|R8|LF)[A-Z0-9]*\b", re.IGNORECASE),  # Crucial RDIMM / LRDIMM
    re.compile(r"\bKSM\d+[A-Z0-9]*\b", re.IGNORECASE),                   # Kingston Server Premier
    re.compile(r"\bKTD-[A-Z0-9]+\b", re.IGNORECASE),                     # Kingston Server Dell/HP
    re.compile(r"\bHMA\d+[A-Z0-9]*R\d+[A-Z0-9]*\b", re.IGNORECASE),      # SK Hynix Server RDIMM
    re.compile(r"\bMTA\d+[A-Z0-9]*R[A-Z0-9]*\b", re.IGNORECASE),         # Micron Server RDIMM
]


def is_server_ecc_registered_ram(name: Optional[str]) -> bool:
    """
    Task 5 (Revisi 6): Deteksi RAM Server ECC Registered (RDIMM / LRDIMM)
    yang tidak kompatibel / no-POST pada motherboard PC desktop konsumen.
    """
    if not name:
        return False
    upper = name.upper().strip()
    keywords = ["ECC", "RDIMM", "LRDIMM", "REGISTERED", "LOAD REDUCED", "SERVER", "WORKSTATION"]
    if any(k in upper for k in keywords):
        return True
    return any(rgx.search(name) for rgx in SERVER_ECC_REGEXES)


def is_non_desktop_ram(name: Optional[str]) -> bool:
    """Gabungan filter RAM non-desktop konsumen (SODIMM laptop + ECC/RDIMM/LRDIMM server)."""
    return is_laptop_sodimm_ram(name) or is_server_ecc_registered_ram(name)


def derive_cpu_socket(microarch: Optional[str], cpu_name: str) -> str:
    """
    Poin 4 (Revisi 5): Derivasi akurat soket CPU dari microarchitecture dan penamaan prosesor,
    mencakup ekosistem komponen modern maupun komponen generasi lawas (Legacy PC Builder):
    - Intel Gen 12, 13, 14 (Alder Lake / Raptor Lake / 12xxx, 13xxx, 14xxx) -> LGA1700
    - Intel Core Ultra Series 2 (Arrow Lake / 225, 245, 265, 285) -> LGA1851
    - Intel Gen 10 & 11 (Comet Lake / Rocket Lake / 10xxx, 11xxx) -> LGA1200
    - Intel Gen 6, 7, 8, 9 (Skylake, Kaby Lake, Coffee Lake / 6xxx, 7xxx, 8xxx, 9xxx) -> LGA1151
    - Intel Gen 4 & 5 (Haswell, Broadwell / i3/i5/i7-4xxx, 5xxx, Pentium G3xxx) -> LGA1150
    - Intel Gen 2 & 3 (Sandy Bridge, Ivy Bridge / i3/i5/i7-2xxx, 3xxx, Pentium G2xxx, G6xx, G8xx) -> LGA1155
    - Intel Gen 1 (Nehalem, Westmere / i3/i5/i7-xxx 3 digit) -> LGA1156
    - Intel Core 2 Duo / Quad (Core 2, Wolfdale, Kentsfield, Yorkfield) -> LGA775
    - AMD Ryzen 7000/8000/9000 (Zen 4, Zen 5) -> AM5
    - AMD Ryzen 1000/2000/3000/4000/5000 (Zen, Zen+, Zen 2, Zen 3, Athlon 3000G/200GE) -> AM4
    - AMD FX / Phenom II / Sempron (Piledriver, Bulldozer, FX-) -> AM3+
    - AMD Seri A4/A6/A8/A10/Athlon X4 (Kaveri, Richland, Trinity, A8-, A10-) -> FM2+
    """
    arch = (microarch or "").lower().strip()
    name = (cpu_name or "").lower().strip()

    # 1. Deteksi prosesor AMD lawas pra-Ryzen secara spesifik (FM2+ vs AM3+)
    fm2_name_keys = ["a4-", "a6-", "a8-", "a10-", "a12-", "athlon x4", "athlon x2 3", "athlon x2 4", "e2-"]
    fm2_arch_keys = ["kaveri", "richland", "trinity", "godavari", "llano", "steamroller", "excavator", "bristol ridge"]
    am3_name_keys = ["fx-", "phenom", "sempron", "opteron", "athlon ii"]
    am3_arch_keys = ["bulldozer", "piledriver", "k10"]

    if any(k in name for k in fm2_name_keys):
        # Athlon X4 950 / A8-9600 / A10-9700 / A6-9500 Bristol Ridge menggunakan AM4, sisanya FM2+
        if "bristol ridge" in arch or any(s in name for s in ["950", "9600", "9700", "9500", "9400"]):
            return "AM4"
        return "FM2+"
    if any(k in name for k in am3_name_keys):
        return "AM3+"
    if any(a in arch for a in fm2_arch_keys):
        return "FM2+"
    if any(a in arch for a in am3_arch_keys):
        return "AM3+"

    # 2. Deteksi berdasarkan Microarchitecture eksplisit (AMD & Intel)
    if "zen 5" in arch or "zen 4" in arch:
        return "AM5"
    if "zen 3" in arch or "zen 2" in arch or "zen+" in arch or "zen" in arch:
        return "AM4"
    if "arrow lake" in arch:
        return "LGA1851"
    if "raptor lake" in arch or "alder lake" in arch:
        return "LGA1700"
    if "rocket lake" in arch or "comet lake" in arch or "ice lake" in arch:
        return "LGA1200"
    if "coffee lake" in arch or "kaby lake" in arch or "skylake" in arch:
        return "LGA1151"
    if "haswell" in arch or "broadwell" in arch:
        return "LGA1150"
    if "sandy bridge" in arch or "ivy bridge" in arch:
        return "LGA1155"
    if "nehalem" in arch or "westmere" in arch or "lynnfield" in arch or "clarkdale" in arch:
        return "LGA1156"
    if arch == "core" or any(a in arch for a in ["wolfdale", "yorkfield", "kentsfield", "conroe", "penryn", "allendale", "cedar mill"]):
        return "LGA775"

    # 3. Deteksi prosesor Intel berdasarkan pola model
    if "intel" in name or "core" in name or "pentium" in name or "celeron" in name or "xeon" in name:
        if "core 2" in name or "pentium e" in name or "pentium d" in name or "celeron d" in name or "celeron e" in name:
            return "LGA775"
        if "ultra" in name or re.search(r"\b2[23468]5[kfsu]*\b", name):
            return "LGA1851"
        if re.search(r"\b(12|13|14)\d{3}[a-z]*\b", name) or any(s in name for s in ["g7400", "g6900"]):
            return "LGA1700"
        if re.search(r"\b(10|11)\d{3}[a-z]*\b", name) or re.search(r"\bg(64|65|66|59)\d{2}\b", name):
            return "LGA1200"
        if re.search(r"\b[6789]\d{3}[a-z]*\b", name) or re.search(r"\bg(44|45|46|54|55|56|39|49)\d{2}\b", name) or re.search(r"\be3-12\d{2}\s*v[56]\b", name):
            return "LGA1151"
        if re.search(r"\b[45]\d{3}[a-z]*\b", name) or re.search(r"\bg(32|34|18)\d{2}\b", name) or re.search(r"\be3-12\d{2}\s*v[34]\b", name):
            return "LGA1150"
        if re.search(r"\b[23]\d{3}[a-z]*\b", name) or re.search(r"\bg(20|21|16)\d{2}\b", name) or re.search(r"\bg[4568]\d{2}\b", name) or re.search(r"\be3-12\d{2}(\s*v2)?\b", name):
            return "LGA1155"
        if re.search(r"\bi[357]-\d{3}[a-z]*\b", name) or re.search(r"\bg695\d\b", name) or re.search(r"\bx34\d{2}\b", name):
            return "LGA1156"
        return "LGA1151"

    # 4. Deteksi prosesor AMD Ryzen & Athlon
    if "ryzen" in name or "zen" in arch:
        if any(s in name for s in ["9800x3d", "7800x3d", "7500f", "7600", "7700", "7900", "7950", "8400f", "8500g", "8600g", "8700g", "9600", "9700", "9900", "9950"]):
            return "AM5"
        if any(s in name for s in ["5600", "5700", "5800", "5900", "5950", "5500", "4500", "4600", "3600", "3700", "3200g", "3400g", "2600", "2700", "1600", "1200", "1300", "1400", "1500", "1700", "1800", "2200g", "2400g", "3100", "3300x", "3500", "4100", "4300g", "4600g", "4700g", "5100", "5300g"]):
            return "AM4"
        return "AM4"

    if "athlon" in name and any(s in name for s in ["3000g", "200ge", "220ge", "240ge"]):
        return "AM4"

    if "amd" in name:
        return "FM2+"

    return "LGA1700"


def derive_motherboard_details(name: str, socket: Optional[str]) -> tuple[bool, str]:
    """
    Poin 4 (Revisi 5): Derivasi WiFi onboard dan tipe memori DDR (DDR3 / DDR4 / DDR5) untuk Motherboard.
    """
    name_upper = (name or "").upper()
    sock_upper = (socket or "").upper().strip()

    # WiFi check
    has_wifi = any(w in name_upper for w in ["WIFI", "WI-FI", " AX", "WIFI6", "WIFI7"])

    # DDR type check berdasarkan soket dan penamaan
    if any(s in sock_upper for s in ["LGA1155", "LGA1150", "LGA1156", "LGA775", "AM3+", "AM3", "FM2+", "FM2", "FM1", "AM1", "LGA1366"]):
        ddr_type = "DDR3"
    elif "AM5" in sock_upper or "LGA1851" in sock_upper:
        ddr_type = "DDR5"
    elif "AM4" in sock_upper or "LGA1200" in sock_upper or "LGA1151" in sock_upper:
        ddr_type = "DDR4"
    elif "LGA1700" in sock_upper:
        if "DDR4" in name_upper or " D4" in name_upper:
            ddr_type = "DDR4"
        else:
            ddr_type = "DDR5"
    else:
        if "DDR3" in name_upper:
            ddr_type = "DDR3"
        elif "DDR5" in name_upper:
            ddr_type = "DDR5"
        else:
            ddr_type = "DDR4"

    return has_wifi, ddr_type


def cpu_has_igpu_from_fields(name: str, graphics: Optional[str], socket: Optional[str] = None) -> bool:
    """
    Poin 1: Periksa apakah CPU benar-benar memiliki pengolah grafis terintegrasi (iGPU).
    - Jika nama CPU mengandung seri akhiran F atau KF (misal 12100F, 12400F, 12700KF, 7500F, 8400F),
      pasti False.
    - Jika Ryzen AM4 non-G (soket AM4 dan nama tidak mengandung G/GE/Athlon dan graphics kosong), False.
    - Jika graphics bernilai None, kosong, atau 'none', maka False.
    """
    name_clean = (name or "").strip()
    if re.search(r"\b\d{4,5}k?f\b", name_clean, re.IGNORECASE):
        return False

    gfx_clean = (graphics or "").strip()
    if not gfx_clean or gfx_clean.lower() in ["none", "null", "n/a", "false", "no"]:
        return False

    return True


def estimate_gpu_tdp(chipset: Optional[str], name: str) -> int:
    """
    Poin 3: Estimasi TDP kartu grafis (VGA) berdasarkan chipset dan nama model.
    Varian spesifik (TI / XT / SUPER / 5700 / 5500) diperiksa sebelum model dasar
    dan seri RX 550/560/570/580 memakai regex batas kata agar tidak tertukar dengan RX 5500/5700.
    """
    text = f"{chipset or ''} {name}".upper()

    # Low-power / entry display adapters (30W - 75W)
    if any(k in text for k in ["GT 710", "GT710", "GT 730", "GT730", "GT 1030", "GT1030", "GT 210", "GT 610", "R5 230", "R7 240"]):
        return 30
    if any(k in text for k in ["GTX 1050", "RX 6400", "GTX 750", "QUADRO P400", "T400", "T600"]) or re.search(r"\bRX\s*550\b", text):
        return 55
    if any(k in text for k in ["6500 XT", "6500XT", "1650", "ARC A380", "ARC A310", "T1000", "RTX A400", "QUADRO M2000", "QUADRO P2000", "QUADRO P1000"]) or re.search(r"\bRX\s*560\b", text):
        return 75

    # NVIDIA RTX 50-series
    if "5090" in text:
        return 575
    if "5080" in text:
        return 360
    if "5070 TI" in text or "5070TI" in text:
        return 300
    if "5070" in text:
        return 250
    if "5060 TI" in text or "5060TI" in text:
        return 180
    if "5060" in text:
        return 145
    if "5050" in text:
        return 130

    # NVIDIA RTX 40-series
    if "4090" in text:
        return 450
    if "4080" in text:
        return 320
    if "4070 TI" in text or "4070TI" in text:
        return 285
    if "4070 SUPER" in text:
        return 220
    if "4070" in text:
        return 200
    if "4060 TI" in text or "4060TI" in text:
        return 160
    if "4060" in text:
        return 115

    # NVIDIA RTX 30-series
    if "3090" in text:
        return 350
    if "3080" in text:
        return 320
    if "3070" in text:
        return 220
    if "3060 TI" in text or "3060TI" in text:
        return 200
    if "3060" in text:
        return 170
    if "3050" in text:
        return 130

    # NVIDIA RTX 20-series
    if "2080 TI" in text or "2080TI" in text or "2080 SUPER" in text:
        return 250
    if "2080" in text:
        return 215
    if "2070 SUPER" in text:
        return 215
    if "2070" in text:
        return 175
    if "2060 SUPER" in text:
        return 175
    if "2060" in text:
        return 160

    # AMD Radeon RX 9000-series (RDNA 4)
    if "9070 XT" in text or "9070XT" in text:
        return 304
    if "9070" in text:
        return 220
    if "9060 XT" in text or "9060XT" in text:
        return 160
    if "9060" in text:
        return 135

    # AMD Radeon RX 7000-series
    if "7900 XTX" in text or "7900XTX" in text:
        return 355
    if "7900 XT" in text or "7900XT" in text:
        return 315
    if "7800 XT" in text or "7800XT" in text:
        return 263
    if "7700 XT" in text or "7700XT" in text:
        return 245
    if "7600 XT" in text or "7600XT" in text:
        return 190
    if "7600" in text:
        return 165

    # AMD Radeon RX 6000-series
    if "6800 XT" in text or "6800XT" in text:
        return 300
    if "6800" in text:
        return 250
    if "6750 XT" in text or "6750XT" in text:
        return 250
    if "6700 XT" in text or "6700XT" in text:
        return 230
    if "6650 XT" in text or "6650XT" in text:
        return 176
    if "6600 XT" in text or "6600XT" in text:
        return 160
    if "6600" in text:
        return 132

    # AMD Radeon RX 5000 & RX 500-series (spesifik XT sebelum model dasar, word boundary untuk RX 570/580)
    if "5700 XT" in text or "5700XT" in text:
        return 225
    if "5700" in text:
        return 180
    if "5600 XT" in text or "5600XT" in text:
        return 160
    if "5500 XT" in text or "5500XT" in text:
        return 130
    if re.search(r"\bRX\s*580\b", text):
        return 185
    if re.search(r"\bRX\s*570\b", text):
        return 150

    if "1660" in text:
        return 120
    if any(k in text for k in ["ARC A770", "ARC A750"]):
        return 225
    if "ARC B580" in text:
        return 190
    if "ARC A580" in text:
        return 185
    if "ARC B570" in text:
        return 150

    return 120


def is_estimated_price(price_val: Optional[float]) -> bool:
    """Cek apakah harga komponen berasal dari estimasi (memiliki penanda sen .37)."""
    if price_val is None or price_val <= 0:
        return True
    cents = int(round((float(price_val) - int(float(price_val))) * 100))
    return cents == 37


def _with_est_marker(val: float) -> float:
    """Tambahkan penanda sen .37 pada harga hasil estimasi agar mesin SPK dapat membedakannya dari harga ritel asli CSV."""
    return round(float(int(round(val))) + 0.37, 2)


def estimate_missing_price(comp_type: str, specs: Dict[str, Any]) -> float:
    """
    Estimasi harga pasar proporsional (USD) untuk komponen yang harganya None atau <= 0 di CSV.
    Dilengkapi penanda sen .37 agar BudgetOptimizer & RecommendationEngine mengutamakan komponen
    yang memiliki harga ritel asli di CSV.
    """
    ctype = (comp_type or "").lower().strip()
    name_up = str(specs.get("name") or "").upper()

    if ctype == "cpu":
        cores = specs.get("core_count") or 4
        if any(k in name_up for k in ["9950X", "7950X", "14900", "13900", "ULTRA 9", "THREADRIPPER"]):
            return _with_est_marker(540.0)
        if any(k in name_up for k in ["9800X3D", "7800X3D", "9900X", "7900", "14700", "13700", "ULTRA 7"]):
            return _with_est_marker(390.0)
        if any(k in name_up for k in ["9700X", "7700", "5800X3D", "14600", "13600", "12700"]):
            return _with_est_marker(280.0)
        if any(k in name_up for k in ["9600X", "7600", "7500F", "8700G", "8600G", "14400", "13400", "12600", "ULTRA 5"]):
            return _with_est_marker(175.0)
        if any(k in name_up for k in ["5700X", "5600", "5500", "12400"]):
            return _with_est_marker(110.0)
        if cores >= 12:
            return _with_est_marker(320.0)
        if cores >= 8:
            return _with_est_marker(220.0)
        if cores >= 6:
            return _with_est_marker(135.0)
        return _with_est_marker(75.0)

    if ctype == "motherboard":
        sock = str(specs.get("socket") or "").upper()
        is_premium_line = any(k in name_up for k in ["ROG", "STRIX", "MAXIMUS", "CROSSHAIR", "AORUS MASTER", "GODLIKE", "TAICHI"])
        if any(k in name_up for k in ["Z790", "Z890", "Z690", "X670", "X870", "X570", "Z590", "TRX40"]):
            return _with_est_marker(290.0 if is_premium_line else 225.0)
        if any(k in name_up for k in ["B650", "B850", "B760", "B660", "Z490", "B550", "X470", "Z390"]):
            base_mb = 138.0 if ("AM5" in sock or "B650" in name_up or "B850" in name_up) else 108.0
            return _with_est_marker(base_mb + (35.0 if is_premium_line else 0.0))
        if "AM5" in sock or "1851" in sock:
            return _with_est_marker(132.0)
        return _with_est_marker(72.0)

    if ctype in ["video_card", "vga", "gpu"]:
        vram = specs.get("memory") or 4
        chipset_up = str(specs.get("chipset") or "").upper()
        text = f"{chipset_up} {name_up}"
        premium_add = 35.0 if any(k in name_up for k in ["ROG STRIX", "SUPRIM", "AORUS MASTER", "AERO", "TUF"]) else 0.0

        gpu_price_tiers = [
            (["5090"], 2450.0),
            (["4090"], 1900.0),
            (["5080"], 1220.0),
            (["4080"], 1020.0),
            (["7900 XTX", "7900XTX"], 950.0),
            (["5070 TI", "5070TI"], 890.0),
            (["4070 TI", "4070TI"], 760.0),
            (["7900 XT", "7900XT", "9070 XT", "9070XT"], 740.0),
            (["5070", "4070 SUPER"], 610.0),
            (["4070", "7900 GRE", "9070"], 535.0),
            (["7800 XT", "7800XT", "3080", "6800 XT"], 480.0),
            (["5060 TI", "4060 TI", "4060TI", "9060 XT", "7700 XT", "6800"], 395.0),
            (["5060"], 355.0),
            (["3070", "6750 XT", "6700 XT"], 315.0),
            (["3060 TI", "3060TI"], 295.0),
            (["4060", "7600 XT"], 295.0),
            (["7600", "3060", "6650 XT", "6600 XT", "B580"], 255.0),
            (["6600", "A770", "A750", "2060", "5600 XT"], 188.0),
            (["3050", "1660", "A580", "5500 XT"], 170.0),
            (["1650", "6500 XT", "RX 580"], 125.0),
            (["6400", "A380", "1050 TI", "1050"], 115.0),
            (["1030", "730", "710"], 55.0),
        ]
        for keys, base_p in gpu_price_tiers:
            if any(k in text for k in keys):
                return _with_est_marker(base_p + premium_add)

        if vram >= 16:
            return _with_est_marker(540.0 + premium_add)
        if vram >= 12:
            return _with_est_marker(380.0 + premium_add)
        if vram >= 8:
            return _with_est_marker(255.0 + premium_add)
        if vram >= 6:
            return _with_est_marker(175.0 + premium_add)
        return _with_est_marker(110.0)

    if ctype in ["memory", "ram"]:
        total_gb = specs.get("total_gb") or 16
        speed_type = str(specs.get("speed_type") or "DDR4").upper()
        speed_mhz = specs.get("speed_mhz") or 3200
        if "DDR5" in speed_type:
            per_gb = 2.95
        elif "DDR3" in speed_type:
            per_gb = 1.45
        else:
            per_gb = 2.10
        oc_bonus = 25.0 if ((speed_type == "DDR4" and speed_mhz >= 4000) or (speed_type == "DDR5" and speed_mhz >= 6400)) else 0.0
        calc_ram = max(22.0, (total_gb * per_gb) + oc_bonus)
        return _with_est_marker(calc_ram)

    if ctype in ["power_supply", "psu"]:
        wattage = specs.get("wattage") or 550
        if wattage >= 1000:
            return _with_est_marker(145.0)
        if wattage >= 850:
            return _with_est_marker(105.0)
        if wattage >= 750:
            return _with_est_marker(85.0)
        if wattage >= 650:
            return _with_est_marker(62.0)
        if wattage >= 550:
            return _with_est_marker(46.0)
        return _with_est_marker(35.0)

    if ctype == "storage":
        stype = str(specs.get("type") or "SSD").upper()
        iface = str(specs.get("interface") or "").upper()
        cap = specs.get("capacity") or 500
        if "HDD" in stype or "RPM" in stype:
            return _with_est_marker(max(28.0, (cap / 1000.0) * 25.0))
        if "5.0" in iface or any(k in name_up for k in ["9100", "T700", "T705", "SN8100", "MP700"]):
            return _with_est_marker(max(105.0, (cap / 1000.0) * 125.0))
        return _with_est_marker(max(28.0, (cap / 1000.0) * 62.0))

    if ctype in ["case", "casing"]:
        case_t = str(specs.get("type") or "").lower()
        if "full tower" in case_t:
            return _with_est_marker(105.0)
        if "mid tower" in case_t:
            return _with_est_marker(55.0)
        return _with_est_marker(40.0)

    if ctype in ["cpu_cooler", "cooler"]:
        cooler_t = str(specs.get("cooler_type") or "air").lower()
        size_val = specs.get("size") or 0
        tdp_rating = specs.get("tdp_rating") or 120
        if cooler_t == "liquid" or size_val >= 120:
            if size_val >= 360:
                return _with_est_marker(98.0)
            if size_val >= 240:
                return _with_est_marker(72.0)
            return _with_est_marker(52.0)
        if tdp_rating >= 200:
            return _with_est_marker(38.0)
        return _with_est_marker(22.0)

    if ctype == "wireless_card":
        return _with_est_marker(24.0)

    if ctype == "case_fan":
        return _with_est_marker(10.0)

    return _with_est_marker(45.0)


def parse_memory_fields(speed_raw: Optional[str], modules_raw: Optional[str]) -> tuple[str, Optional[int], int, int, int]:
    """
    Parse RAM 'speed' ('5,6000' -> DDR5, 6000) dan 'modules' ('2,16' -> 2x16GB, total 32GB).
    """
    speed_type = "DDR4"
    speed_mhz = 3200
    modules_count = 2
    module_size = 8
    total_gb = 16

    if speed_raw:
        clean_speed = str(speed_raw).replace('"', '').strip()
        parts = clean_speed.split(",")
        if len(parts) >= 2:
            gen = parts[0].strip()
            speed_type = f"DDR{gen}"
            speed_mhz = safe_int(parts[1]) or 3200
        elif len(parts) == 1:
            speed_mhz = safe_int(parts[0]) or 3200
            if speed_mhz >= 4800:
                speed_type = "DDR5"
            elif speed_mhz <= 2133:
                speed_type = "DDR3"
            else:
                speed_type = "DDR4"

    if modules_raw:
        clean_mod = str(modules_raw).replace('"', '').strip()
        parts = clean_mod.split(",")
        if len(parts) >= 2:
            modules_count = safe_int(parts[0]) or 2
            module_size = safe_int(parts[1]) or 8
            total_gb = modules_count * module_size
        elif len(parts) == 1:
            total_gb = safe_int(parts[0]) or 16

    return speed_type, speed_mhz, modules_count, module_size, total_gb


def estimate_case_max_gpu(case_type: Optional[str], case_name: Optional[str] = None) -> float:
    """
    Poin 8 (Revisi 5): Estimasi akurat ruang panjang maksimal kartu grafis (VGA) berdasarkan
    tipe dan nama model casing:
    - Jika nama casing mengandung "t3 plus", "q300l", "t8", atau bertipe "microatx mini tower" / "mini tower": 285.0 mm
    - Jika bertipe "microatx mid tower": 315.0 mm
    - Jika bertipe "atx mid tower": 350.0 mm
    - Jika bertipe "atx full tower": 400.0 mm
    """
    t = (case_type or "").lower().strip()
    n = (case_name or "").lower().strip()

    if any(k in n for k in ["t3 plus", "q300l", "t8"]) or "microatx mini tower" in t or "mini tower" in t:
        return 285.0
    if "microatx mid tower" in t:
        return 315.0
    if "full tower" in t:
        return 400.0
    if "mid tower" in t:
        return 350.0
    if "itx" in t or "desktop" in t or "htpc" in t or "slim" in t:
        return 260.0
    return 320.0


def estimate_cooler_specs(size_val: Optional[int], price_val: Optional[float] = None, name_val: str = "") -> tuple[str, int]:
    """
    Tentukan tipe cooler (air vs liquid) dan estimasi TDP rating berdasarkan ukuran radiator,
    nama model (dual-tower / single-tower), dan kelas harga.
    """
    name_lower = (name_val or "").lower()
    if size_val and size_val > 0:
        cooler_type = "liquid"
        if size_val >= 360:
            tdp_rating = 280
        elif size_val >= 280:
            tdp_rating = 240
        elif size_val >= 240:
            tdp_rating = 200
        else:
            tdp_rating = 150
    else:
        cooler_type = "air"
        price = price_val or 0.0
        is_dual_tower = any(
            k in name_lower for k in [
                "peerless assassin", "phantom spirit", "nh-d15", "ak620",
                "dark rock pro", "fuma", "assassin iv", "frost spirit"
            ]
        )
        is_single_tower_180w = any(
            k in name_lower for k in [
                "ak400", "ag400", "se-214", "se-224", "assassin x", "hyper 212", "gammaxx"
            ]
        )
        if is_dual_tower or price > 35.0:
            tdp_rating = 220
        elif is_single_tower_180w or price >= 20.0:
            tdp_rating = 180
        else:
            tdp_rating = 120
    return cooler_type, tdp_rating


# -----------------------------------------------------------------------------
# Seeder Utama
# -----------------------------------------------------------------------------

def seed_database(force: bool = False) -> Dict[str, int]:
    """Membaca seluruh CSV dan memuatnya ke dalam database SQLite."""
    init_db()
    db = SessionLocal()
    stats: Dict[str, int] = {}

    try:
        cpu_count = db.query(CPU).count()
        skip_csv_import = cpu_count > 0 and not force
        if skip_csv_import:
            print(f"[Seed] Data komponen telah terisi ({cpu_count} CPU). Lewati import CSV.")

        if not skip_csv_import:
            if force:
                print("[Seed] Mode FORCE aktif: Mengosongkan tabel lama...")
                for model in [CPU, Motherboard, VideoCard, Memory, PowerSupply, Case,
                              CPUCooler, Storage, WirelessCard, CaseFan, QuickTemplate]:
                    db.query(model).delete()
                db.commit()

            print(f"[Seed] Memulai import data dari: {DATASET_DIR}")

            # 1. CPU
            cpu_file = DATASET_DIR / "cpu.csv"
            if cpu_file.exists():
                cpus = []
                with open(cpu_file, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        name = row.get("name", "").strip()
                        socket = derive_cpu_socket(row.get("microarchitecture"), name)
                        core_count = safe_int(row.get("core_count"))
                        raw_price = safe_float(row.get("price"))
                        price = raw_price if (raw_price and raw_price > 0) else estimate_missing_price("cpu", {"name": name, "core_count": core_count})
                        raw_gfx = row.get("graphics", "").strip() or None
                        has_igpu = cpu_has_igpu_from_fields(name, raw_gfx, socket)
                        cpus.append(CPU(
                            name=name,
                            price=price,
                            core_count=core_count,
                            core_clock=safe_float(row.get("core_clock")),
                            boost_clock=safe_float(row.get("boost_clock")),
                            microarchitecture=row.get("microarchitecture", "").strip() or None,
                            tdp=safe_int(row.get("tdp")),
                            graphics=raw_gfx if has_igpu else None,
                            socket=socket
                        ))
                db.bulk_save_objects(cpus)
                db.commit()
                stats["cpu"] = len(cpus)
                print(f"[Seed] Berhasil memuat {len(cpus)} CPU.")

            # 2. Motherboard
            mobo_file = DATASET_DIR / "motherboard.csv"
            if mobo_file.exists():
                mobos = []
                with open(mobo_file, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        name = row.get("name", "").strip()
                        sock = row.get("socket", "").strip()
                        has_wifi, ddr_type = derive_motherboard_details(name, sock)
                        raw_price = safe_float(row.get("price"))
                        price = raw_price if (raw_price and raw_price > 0) else estimate_missing_price("motherboard", {"name": name, "socket": sock})
                        mobos.append(Motherboard(
                            name=name,
                            price=price,
                            socket=sock or None,
                            form_factor=row.get("form_factor", "").strip() or None,
                            max_memory=safe_int(row.get("max_memory")),
                            memory_slots=safe_int(row.get("memory_slots")),
                            color=row.get("color", "").strip() or None,
                            has_wifi=has_wifi,
                            ddr_type=ddr_type
                        ))
                db.bulk_save_objects(mobos)
                db.commit()
                stats["motherboard"] = len(mobos)
                print(f"[Seed] Berhasil memuat {len(mobos)} Motherboard.")

            # 3. Video Card
            gpu_file = DATASET_DIR / "video-card.csv"
            if gpu_file.exists():
                gpus = []
                with open(gpu_file, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        raw_name = row.get("name", "").strip()
                        chipset = row.get("chipset", "").strip()
                        # Fix 3 & Poin 10 Revisi 4: Sertakan nama chipset di dalam nama VGA tanpa duplikasi tanda kurung ganda
                        clean_raw_name = re.sub(
                            r"\(\s*([^)]+?)\s*\)\s*\(\s*\1\s*\)",
                            r"(\1)",
                            raw_name,
                            flags=re.IGNORECASE
                        ).strip()
                        if chipset and chipset.lower() not in clean_raw_name.lower():
                            name = f"{clean_raw_name} ({chipset})"
                        else:
                            name = clean_raw_name
                        tdp = estimate_gpu_tdp(chipset, name)
                        mem_gb = safe_int(row.get("memory"))
                        raw_price = safe_float(row.get("price"))
                        price = raw_price if (raw_price and raw_price > 0) else estimate_missing_price("video_card", {"name": name, "memory": mem_gb, "chipset": chipset})
                        gpus.append(VideoCard(
                            name=name,
                            price=price,
                            chipset=chipset or None,
                            memory=mem_gb,
                            core_clock=safe_int(row.get("core_clock")),
                            boost_clock=safe_int(row.get("boost_clock")),
                            color=row.get("color", "").strip() or None,
                            length=safe_float(row.get("length")),
                            tdp=tdp
                        ))
                db.bulk_save_objects(gpus)
                db.commit()
                stats["video_card"] = len(gpus)
                print(f"[Seed] Berhasil memuat {len(gpus)} Video Card.")

            # 4. Memory
            mem_file = DATASET_DIR / "memory.csv"
            if mem_file.exists():
                mems = []
                with open(mem_file, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        name = row.get("name", "").strip()
                        if is_non_desktop_ram(name):
                            continue
                        speed_type, speed_mhz, m_count, m_size, total_gb = parse_memory_fields(
                            row.get("speed"), row.get("modules")
                        )
                        raw_price = safe_float(row.get("price"))
                        price = raw_price if (raw_price and raw_price > 0) else estimate_missing_price("memory", {"name": name, "total_gb": total_gb, "speed_type": speed_type, "speed_mhz": speed_mhz})
                        mems.append(Memory(
                            name=name,
                            price=price,
                            speed_type=speed_type,
                            speed_mhz=speed_mhz,
                            modules_count=m_count,
                            module_size_gb=m_size,
                            total_gb=total_gb,
                            price_per_gb=safe_float(row.get("price_per_gb")),
                            color=row.get("color", "").strip() or None,
                            first_word_latency=safe_float(row.get("first_word_latency")),
                            cas_latency=safe_int(row.get("cas_latency"))
                        ))
                db.bulk_save_objects(mems)
                db.commit()
                stats["memory"] = len(mems)
                print(f"[Seed] Berhasil memuat {len(mems)} Memory.")

            # 5. Power Supply
            psu_file = DATASET_DIR / "power-supply.csv"
            if psu_file.exists():
                psus = []
                with open(psu_file, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        watt = safe_int(row.get("wattage"))
                        raw_price = safe_float(row.get("price"))
                        price = raw_price if (raw_price and raw_price > 0) else estimate_missing_price("power_supply", {"wattage": watt})
                        psus.append(PowerSupply(
                            name=row.get("name", "").strip(),
                            price=price,
                            type=row.get("type", "").strip() or None,
                            efficiency=row.get("efficiency", "").strip() or None,
                            wattage=watt,
                            modular=row.get("modular", "").strip() or None,
                            color=row.get("color", "").strip() or None
                        ))
                db.bulk_save_objects(psus)
                db.commit()
                stats["power_supply"] = len(psus)
                print(f"[Seed] Berhasil memuat {len(psus)} Power Supply.")

            # 6. Case
            case_file = DATASET_DIR / "case.csv"
            if case_file.exists():
                cases = []
                with open(case_file, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        c_name = row.get("name", "").strip()
                        c_type = row.get("type", "").strip()
                        max_len = estimate_case_max_gpu(c_type, c_name)
                        raw_price = safe_float(row.get("price"))
                        price = raw_price if (raw_price and raw_price > 0) else estimate_missing_price("case", {"type": c_type})
                        cases.append(Case(
                            name=c_name,
                            price=price,
                            type=c_type or None,
                            color=row.get("color", "").strip() or None,
                            psu=row.get("psu", "").strip() or None,
                            side_panel=row.get("side_panel", "").strip() or None,
                            external_volume=safe_float(row.get("external_volume")),
                            internal_35_bays=safe_int(row.get("internal_35_bays")),
                            max_gpu_length=max_len
                        ))
                db.bulk_save_objects(cases)
                db.commit()
                stats["case"] = len(cases)
                print(f"[Seed] Berhasil memuat {len(cases)} Case.")

            # 7. CPU Cooler
            cooler_file = DATASET_DIR / "cpu-cooler.csv"
            if cooler_file.exists():
                coolers = []
                with open(cooler_file, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        size_val = safe_int(row.get("size"))
                        raw_price = safe_float(row.get("price"))
                        name_val = row.get("name", "").strip()
                        c_type, tdp_rating = estimate_cooler_specs(size_val, raw_price, name_val)
                        price_val = raw_price if (raw_price and raw_price > 0) else estimate_missing_price(
                            "cpu_cooler",
                            {"cooler_type": c_type, "size": size_val, "tdp_rating": tdp_rating}
                        )
                        coolers.append(CPUCooler(
                            name=name_val,
                            price=price_val,
                            rpm=row.get("rpm", "").strip() or None,
                            noise_level=row.get("noise_level", "").strip() or None,
                            color=row.get("color", "").strip() or None,
                            size=size_val,
                            cooler_type=c_type,
                            tdp_rating=tdp_rating
                        ))
                db.bulk_save_objects(coolers)
                db.commit()
                stats["cpu_cooler"] = len(coolers)
                print(f"[Seed] Berhasil memuat {len(coolers)} CPU Cooler.")

            # 8. Storage
            storage_file = DATASET_DIR / "internal-hard-drive.csv"
            if storage_file.exists():
                storages = []
                with open(storage_file, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        s_name = row.get("name", "").strip()
                        cap = safe_int(row.get("capacity"))
                        stype = row.get("type", "").strip() or None
                        iface = row.get("interface", "").strip() or None
                        raw_price = safe_float(row.get("price"))
                        price = raw_price if (raw_price and raw_price > 0) else estimate_missing_price("storage", {"name": s_name, "type": stype, "capacity": cap, "interface": iface})
                        storages.append(Storage(
                            name=s_name,
                            price=price,
                            capacity=cap,
                            price_per_gb=safe_float(row.get("price_per_gb")),
                            type=stype,
                            cache=safe_int(row.get("cache")),
                            form_factor=row.get("form_factor", "").strip() or None,
                            interface=iface
                        ))
                db.bulk_save_objects(storages)
                db.commit()
                stats["storage"] = len(storages)
                print(f"[Seed] Berhasil memuat {len(storages)} Storage.")

            # 9. Wireless Card
            wifi_file = DATASET_DIR / "wireless-network-card.csv"
            if wifi_file.exists():
                wifis = []
                with open(wifi_file, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        raw_price = safe_float(row.get("price"))
                        price = raw_price if (raw_price and raw_price > 0) else estimate_missing_price("wireless_card", {})
                        wifis.append(WirelessCard(
                            name=row.get("name", "").strip(),
                            price=price,
                            protocol=row.get("protocol", "").strip() or None,
                            interface=row.get("interface", "").strip() or None,
                            color=row.get("color", "").strip() or None
                        ))
                db.bulk_save_objects(wifis)
                db.commit()
                stats["wireless_card"] = len(wifis)
                print(f"[Seed] Berhasil memuat {len(wifis)} Wireless Card.")

            # 10. Case Fan
            fan_file = DATASET_DIR / "case-fan.csv"
            if fan_file.exists():
                fans = []
                with open(fan_file, mode="r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for row in reader:
                        raw_price = safe_float(row.get("price"))
                        price = raw_price if (raw_price and raw_price > 0) else estimate_missing_price("case_fan", {})
                        fans.append(CaseFan(
                            name=row.get("name", "").strip(),
                            price=price,
                            size=safe_int(row.get("size")),
                            color=row.get("color", "").strip() or None,
                            rpm=row.get("rpm", "").strip() or None,
                            airflow=row.get("airflow", "").strip() or None,
                            noise_level=row.get("noise_level", "").strip() or None,
                            pwm=safe_bool(row.get("pwm"))
                        ))
                db.bulk_save_objects(fans)
                db.commit()
                stats["case_fan"] = len(fans)
                print(f"[Seed] Berhasil memuat {len(fans)} Case Fan.")

        # 11. Admin User Default
        existing_admin = db.query(Admin).filter(Admin.username == "admin").first()
        if not existing_admin:
            admin_user = Admin(
                username="admin",
                password_hash=get_password_hash("admin123")
            )
            db.add(admin_user)
            db.commit()
            stats["admin"] = 1
            print("[Seed] Akun default admin (admin / admin123) berhasil dibuat.")

        # 12. Quick Templates
        tpl_count = db.query(QuickTemplate).count()
        if tpl_count == 0 or force:
            templates = [
                QuickTemplate(
                    name="PC Gaming - Rumah 1300W+",
                    purpose="gaming",
                    power_tier="Rumah 1300W+",
                    total_price=1750.00,
                    total_tdp=420,
                    description="Konfigurasi gaming platform AM5 berbasis Ryzen 7 7800X3D dan GeForce RTX 5070 Ti dengan estimasi konsumsi daya 420W untuk instalasi rumah 1300 VA ke atas.",
                    components_json=json.dumps([
                        {"type": "CPU", "name": "AMD Ryzen 7 7800X3D", "price": 340.05, "tdp": 120},
                        {"type": "Motherboard", "name": "MSI B650 GAMING PLUS WIFI", "price": 169.99, "tdp": 0},
                        {"type": "Video Card", "name": "MSI SHADOW 3X OC GeForce RTX 5070 Ti", "price": 829.99, "tdp": 300},
                        {"type": "RAM", "name": "Corsair Vengeance 32 GB DDR5-6000", "price": 129.99, "tdp": 0},
                        {"type": "Storage", "name": "Samsung 990 Pro 2TB M.2 NVMe", "price": 149.99, "tdp": 0},
                        {"type": "Power Supply", "name": "MSI MAG A850GL PCIE5 850W Gold", "price": 121.99, "tdp": 0},
                        {"type": "CPU Cooler", "name": "ARCTIC Liquid Freezer III Pro 360", "price": 84.99, "tdp": 0},
                        {"type": "Case", "name": "Montech XR ATX Mid Tower", "price": 83.59, "tdp": 0}
                    ])
                ),
                QuickTemplate(
                    name="PC Gaming - Rumah 900W",
                    purpose="gaming",
                    power_tier="Rumah 900W",
                    total_price=980.00,
                    total_tdp=295,
                    description="Konfigurasi gaming kelas menengah berbasis Ryzen 5 7600X dan GeForce RTX 3060 12GB dengan konsumsi daya sistem 295W yang terukur untuk instalasi 900 VA.",
                    components_json=json.dumps([
                        {"type": "CPU", "name": "AMD Ryzen 5 7600X", "price": 170.49, "tdp": 105},
                        {"type": "Motherboard", "name": "Asus PRIME B650-PLUS WIFI", "price": 159.99, "tdp": 0},
                        {"type": "Video Card", "name": "MSI GeForce RTX 3060 Ventus 2X 12G", "price": 299.97, "tdp": 170},
                        {"type": "RAM", "name": "Corsair Vengeance RGB 32 GB DDR5-6000", "price": 94.99, "tdp": 0},
                        {"type": "Storage", "name": "Crucial P3 Plus 1TB M.2 NVMe", "price": 56.95, "tdp": 0},
                        {"type": "Power Supply", "name": "MSI MAG A650BN 650W Bronze", "price": 74.98, "tdp": 0},
                        {"type": "CPU Cooler", "name": "Thermalright Peerless Assassin 120 SE", "price": 34.90, "tdp": 0},
                        {"type": "Case", "name": "Phanteks XT PRO ATX Mid Tower", "price": 67.98, "tdp": 0}
                    ])
                ),
                QuickTemplate(
                    name="PC Office - Rumah 900W",
                    purpose="office",
                    power_tier="Rumah 900W",
                    total_price=432.88,
                    total_tdp=115,
                    description="Konfigurasi kerja kantoran dan administrasi harian berbasis Ryzen 5 5600G dengan grafis terintegrasi, RAM 16GB, dan SSD NVMe 1TB berdaya 115W.",
                    components_json=json.dumps([
                        {"type": "CPU", "name": "AMD Ryzen 5 5600G", "price": 129.99, "tdp": 65, "graphics": "Radeon Vega 7"},
                        {"type": "Motherboard", "name": "Asus PRIME B550M-A WIFI II", "price": 99.99, "tdp": 0},
                        {"type": "RAM", "name": "Corsair Vengeance LPX 16 GB DDR4-3200", "price": 45.99, "tdp": 0},
                        {"type": "Storage", "name": "Crucial P3 Plus 1TB M.2 NVMe", "price": 56.95, "tdp": 0},
                        {"type": "Power Supply", "name": "MSI MAG A550BN 550W Bronze", "price": 54.99, "tdp": 0},
                        {"type": "CPU Cooler", "name": "Pendingin Bawaan Prosesor", "price": 0.0, "tdp": 0},
                        {"type": "Case", "name": "Cooler Master MasterBox Q300L", "price": 45.98, "tdp": 0}
                    ])
                ),
                QuickTemplate(
                    name="PC Editing - Rumah 1300W+",
                    purpose="editing",
                    power_tier="Rumah 1300W+",
                    total_price=1620.00,
                    total_tdp=380,
                    description="Konfigurasi penyuntingan video, desain grafis, dan olah 3D menggunakan prosesor 16-core Ryzen 9 9950X3D, RAM 64GB DDR5, serta SSD NVMe 2TB.",
                    components_json=json.dumps([
                        {"type": "CPU", "name": "AMD Ryzen 9 9950X3D", "price": 649.99, "tdp": 170},
                        {"type": "Motherboard", "name": "MSI MAG X870 TOMAHAWK WIFI", "price": 269.99, "tdp": 0},
                        {"type": "Video Card", "name": "Sapphire PULSE Radeon RX 9060 XT", "price": 379.99, "tdp": 150},
                        {"type": "RAM", "name": "G.Skill Trident Z5 RGB 64 GB DDR5-6400", "price": 234.99, "tdp": 0},
                        {"type": "Storage", "name": "Samsung 990 Pro 2TB M.2 NVMe", "price": 149.99, "tdp": 0},
                        {"type": "Power Supply", "name": "MSI MAG A750GL PCIE5 750W Gold", "price": 109.99, "tdp": 0},
                        {"type": "CPU Cooler", "name": "ARCTIC Liquid Freezer III 360", "price": 159.99, "tdp": 0},
                        {"type": "Case", "name": "NZXT H9 Flow ATX Mid Tower", "price": 119.99, "tdp": 0}
                    ])
                ),
                QuickTemplate(
                    name="PC Office - Rumah 450W",
                    purpose="office",
                    power_tier="Rumah 450W",
                    total_price=434.95,
                    total_tdp=115,
                    description="Konfigurasi kerja hemat daya berbasis Ryzen 5 5600G tanpa kartu grafis diskrit, dirancang dengan konsumsi daya dasar 115W untuk rumah berdaya 450 VA.",
                    components_json=json.dumps([
                        {"type": "CPU", "name": "AMD Ryzen 5 5600G", "price": 129.99, "tdp": 65, "graphics": "Radeon Vega 7"},
                        {"type": "Motherboard", "name": "Asus PRIME B550M-A WIFI II", "price": 99.99, "tdp": 0},
                        {"type": "RAM", "name": "Corsair Vengeance LPX 16 GB DDR4-3200", "price": 45.99, "tdp": 0},
                        {"type": "Storage", "name": "Kingston NV3 1TB M.2 NVMe", "price": 58.00, "tdp": 0},
                        {"type": "Power Supply", "name": "MSI MAG A550BN 550W Bronze", "price": 54.99, "tdp": 0},
                        {"type": "CPU Cooler", "name": "Pendingin Bawaan Prosesor", "price": 0.0, "tdp": 0},
                        {"type": "Case", "name": "Cooler Master MasterBox Q300L", "price": 45.98, "tdp": 0}
                    ])
                )
            ]
            for tpl in templates:
                db.add(tpl)
            db.commit()
            stats["quick_templates"] = len(templates)
            print(f"[Seed] Berhasil membuat {len(templates)} Quick Templates.")

        norm_stats = normalize_legacy_component_prices(db)
        db.commit()
        stats.update(norm_stats)

        from services.market_price_sync import sync_indonesian_market_prices
        sync_stats = sync_indonesian_market_prices(db, force=True)
        stats["market_sync_updated"] = sync_stats.get("total_updated", 0)

        mig_setting = db.query(SystemSetting).filter(SystemSetting.key == "db_migration_version").first()
        now_mig_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        if mig_setting:
            mig_setting.value = DB_MIGRATION_VERSION
            mig_setting.updated_at = now_mig_str
        else:
            db.add(SystemSetting(key="db_migration_version", value=DB_MIGRATION_VERSION, updated_at=now_mig_str))
        db.commit()

        from services.catalog_cache import CatalogCache
        CatalogCache.invalidate()

        print("[Seed] Proses seeding database selesai dengan sukses!")
        return stats

    except Exception as e:
        db.rollback()
        print(f"[Seed Error] Terjadi kegagalan saat import data: {e}")
        raise e
    finally:
        db.close()


def normalize_legacy_component_prices(db) -> Dict[str, int]:
    """
    Poin 5 (Revisi 5): Normalisasi harga realistis untuk komponen generasi lawas (Legacy PC Builder)
    agar harga sisa stok kolektor Amazon di CSV dikoreksi sesuai harga pasar budget Indonesia:
    1. CPU bersoket LGA1155, LGA1150, LGA1156, LGA775, FM2+, AM3+:
       - 2-Core (i3-3210, i3-4130, Pentium): maksimal $18.00 - $25.00
       - 4-Core Non-HT (i5-3470, i5-4590, Athlon X4): maksimal $32.00 - $40.00
       - 4-Core/8-Thread atau 6/8-Core FX (i7-3770, i7-4790, FX-8350): maksimal $52.00 - $65.00
    2. CPU bersoket LGA1151 & LGA1200 (Gen 6 s/d Gen 10/11):
       - 4-Core (i3-6100 s/d i3-10100F, i5-6500 s/d i5-7500): maksimal $45.00 - $68.00
       - 6-Core / 8-Core (i5-8400, i5-9400F, i5-10400F, i7-8700, i7-9700): maksimal $75.00 - $115.00
    3. Motherboard LGA1155, LGA1150, LGA1156, LGA775, FM2+, FM2, AM3+, AM3 (H61, B75, H81, B85, A68, A88, 970):
       - Batasi harga maksimal $38.00 - $55.00
    4. RAM DDR3:
       - Batasi harga maksimal $16.00 untuk <= 8GB dan $28.00 untuk 16GB.
    """
    updated_cpus = 0
    updated_mobos = 0
    updated_rams = 0

    legacy_ddr3_sockets = {"LGA1155", "LGA1150", "LGA1156", "LGA775", "FM2+", "FM2", "AM3+", "AM3"}
    legacy_ddr4_sockets = {"LGA1151", "LGA1200"}
    target_legacy_cpu_socks = {"LGA1155", "LGA1150", "LGA1156", "LGA775", "FM2+", "AM3+"}

    # 1. Normalisasi CPU Lawas (+ aktifkan minimal 15 CPU per soket lawas agar stok tersedia bebas .37)
    all_cpus = db.query(CPU).filter(CPU.socket.in_(list(legacy_ddr3_sockets | legacy_ddr4_sockets))).all()
    activated_cpu_per_socket: Dict[str, int] = {}
    for c in all_cpus:
        if c.price and c.price > 0 and not is_estimated_price(c.price):
            s_up = (c.socket or "").upper()
            activated_cpu_per_socket[s_up] = activated_cpu_per_socket.get(s_up, 0) + 1

    for cpu in all_cpus:
        if cpu.price is None or cpu.price <= 0:
            continue
        is_est = is_estimated_price(cpu.price)
        name_low = (cpu.name or "").lower()
        cores = cpu.core_count or 2
        sock = (cpu.socket or "").upper()

        cap = None
        if sock in legacy_ddr3_sockets:
            if cores <= 2:
                cap = 24.50 if "i3-" in name_low else 19.50
            elif cores <= 4 and not ("i7-" in name_low or "xeon" in name_low):
                cap = 39.00 if "i5-" in name_low else 34.00
            else:
                cap = 64.00 if ("4790" in name_low or "3770k" in name_low or "4770k" in name_low) else 56.00
        elif sock in legacy_ddr4_sockets:
            if cores <= 2:
                cap = 32.00
            elif cores <= 4:
                if "i7-" in name_low or "10100" in name_low or "9100" in name_low:
                    cap = 66.00
                elif "i5-" in name_low:
                    cap = 58.00
                else:
                    cap = 48.00
            else:
                if "i9-" in name_low or "i7-" in name_low:
                    cap = 112.00
                elif "10400" in name_low or "11400" in name_low or "10600" in name_low or "11600" in name_low:
                    cap = 89.00
                else:
                    cap = 78.00

        if cap is not None:
            sock_count = activated_cpu_per_socket.get(sock, 0)
            if is_est and sock in target_legacy_cpu_socks and sock_count < 15:
                cpu.price = round(cap, 2)
                activated_cpu_per_socket[sock] = sock_count + 1
                updated_cpus += 1
            else:
                new_p = _with_est_marker(cap) if is_est else round(cap, 2)
                if cpu.price > new_p:
                    cpu.price = new_p
                    updated_cpus += 1

    # 2. Normalisasi Motherboard Lawas (LGA1155, LGA1150, LGA1156, LGA775, FM2+, FM2, AM3+, AM3)
    legacy_mobos = db.query(Motherboard).filter(Motherboard.socket.in_(list(legacy_ddr3_sockets))).all()
    # Pastikan setiap soket DDR3 memiliki perwakilan motherboard ritel yang terjangkau ($38 - $55)
    activated_per_socket: Dict[str, int] = {}
    for mobo in legacy_mobos:
        if mobo.price is None or mobo.price <= 0:
            continue
        is_est = is_estimated_price(mobo.price)
        m_name = (mobo.name or "").upper()
        sock = (mobo.socket or "").upper()

        if any(k in m_name for k in ["Z77", "Z87", "Z97", "Z68", "990FX", "CROSSHAIR", "MAXIMUS", "SABERTOOTH"]):
            cap = 54.00
        elif any(k in m_name for k in ["B75", "B85", "H77", "H87", "H97", "A88", "A78", "970"]):
            cap = 46.00
        else:
            # H61, H81, A68, A55, 760G, G41, dsb.
            cap = 39.50

        # Untuk soket yang minim stok harga asli di CSV (seperti FM2+, LGA1155, AM3+), aktifkan hingga 12 board populer
        sock_count = activated_per_socket.get(sock, 0)
        if not is_est:
            activated_per_socket[sock] = sock_count + 1
            if mobo.price > cap:
                mobo.price = round(cap, 2)
                updated_mobos += 1
        else:
            if sock_count < 12:
                mobo.price = round(cap, 2)
                activated_per_socket[sock] = sock_count + 1
                updated_mobos += 1
            elif mobo.price > _with_est_marker(cap):
                mobo.price = _with_est_marker(cap)
                updated_mobos += 1

    # 3. Normalisasi RAM DDR3 (maksimal $16.00 untuk <= 8GB dan $28.00 untuk 16GB)
    # Aktifkan minimal 15 modul DDR3 konsumen non-ECC/non-SODIMM bebas .37 agar stok tersedia
    ddr3_rams = db.query(Memory).filter(Memory.speed_type == "DDR3").all()
    activated_ddr3_count = sum(
        1
        for r in ddr3_rams
        if r.price and r.price > 0 and not is_estimated_price(r.price) and not is_non_desktop_ram(r.name)
    )
    for ram in ddr3_rams:
        if ram.price is None or ram.price <= 0:
            continue
        is_est = is_estimated_price(ram.price)
        gb = ram.total_gb or 8
        if gb <= 4:
            cap = 11.50
        elif gb <= 8:
            cap = 16.00
        elif gb <= 16:
            cap = 28.00
        else:
            cap = 48.00

        if is_est and not is_non_desktop_ram(ram.name) and activated_ddr3_count < 15:
            ram.price = round(cap, 2)
            activated_ddr3_count += 1
            updated_rams += 1
        else:
            target_p = _with_est_marker(cap) if is_est else round(cap, 2)
            if ram.price > target_p:
                ram.price = target_p
                updated_rams += 1

    return {
        "updated_cpus": updated_cpus,
        "updated_mobos": updated_mobos,
        "updated_rams": updated_rams
    }


def migrate_and_clean_existing_db(force: bool = False) -> Dict[str, int]:
    """
    Poin 2 (Revisi 3), Poin 4, 5, 8 (Revisi 5), Task 5, 7 (Revisi 6), & Poin 2, 3, 7 (Revisi 8):
    Pembersihan & migrasi otomatis pada database (mr_komputer.db / PostgreSQL) ber-versi
    (db_migration_version = v8_tdp_sodimm_clean) agar tidak memuat ulang seluruh 18.000+ baris saat cold-start.
    """
    db = SessionLocal()
    cleaned_ram = 0
    fixed_cpus = 0
    fixed_mobos = 0
    fixed_cases = 0
    fixed_gpus = 0
    try:
        mig_setting = db.query(SystemSetting).filter(SystemSetting.key == "db_migration_version").first()
        if not force and mig_setting and mig_setting.value == DB_MIGRATION_VERSION:
            from services.market_price_sync import sync_indonesian_market_prices
            sync_stats = sync_indonesian_market_prices(db, force=False)
            if sync_stats.get("total_updated", 0) > 0:
                from services.catalog_cache import CatalogCache
                CatalogCache.invalidate()
            return {
                "skipped": True,
                "version": DB_MIGRATION_VERSION,
                "cleaned_ram": 0,
                "fixed_cpus": 0,
                "fixed_mobos": 0,
                "fixed_cases": 0,
                "fixed_gpus": 0,
                "market_sync_updated": sync_stats.get("total_updated", 0),
            }

        all_mems = db.query(Memory).all()
        non_desktop_ids = [m.id for m in all_mems if is_non_desktop_ram(m.name)]
        if non_desktop_ids:
            cleaned_ram = len(non_desktop_ids)
            for i in range(0, len(non_desktop_ids), 500):
                chunk = non_desktop_ids[i:i + 500]
                db.query(Memory).filter(Memory.id.in_(chunk)).delete(synchronize_session=False)

        all_cpus = db.query(CPU).all()
        for cpu in all_cpus:
            correct_sock = derive_cpu_socket(cpu.microarchitecture, cpu.name or "")
            if cpu.socket != correct_sock:
                cpu.socket = correct_sock
                fixed_cpus += 1

        all_mobos = db.query(Motherboard).all()
        for mobo in all_mobos:
            has_wifi, correct_ddr = derive_motherboard_details(mobo.name or "", mobo.socket)
            if mobo.ddr_type != correct_ddr or mobo.has_wifi != has_wifi:
                mobo.ddr_type = correct_ddr
                mobo.has_wifi = has_wifi
                fixed_mobos += 1

        all_cases = db.query(Case).all()
        for c in all_cases:
            correct_max_gpu = estimate_case_max_gpu(c.type, c.name)
            if c.max_gpu_length != correct_max_gpu:
                c.max_gpu_length = correct_max_gpu
                fixed_cases += 1

        all_gpus = db.query(VideoCard).all()
        for gpu in all_gpus:
            correct_tdp = estimate_gpu_tdp(gpu.chipset, gpu.name or "")
            if gpu.tdp != correct_tdp:
                gpu.tdp = correct_tdp
                fixed_gpus += 1

        db.flush()
        norm_stats = normalize_legacy_component_prices(db)

        now_mig_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        if mig_setting:
            mig_setting.value = DB_MIGRATION_VERSION
            mig_setting.updated_at = now_mig_str
        else:
            db.add(SystemSetting(key="db_migration_version", value=DB_MIGRATION_VERSION, updated_at=now_mig_str))

        db.commit()

        from services.market_price_sync import sync_indonesian_market_prices
        sync_stats = sync_indonesian_market_prices(db, force=False)

        from services.catalog_cache import CatalogCache
        CatalogCache.invalidate()

        print(
            f"[DB Migration ({DB_MIGRATION_VERSION})] Selesai: {cleaned_ram} RAM non-desktop (SODIMM/Server ECC) dihapus, {fixed_cpus} soket CPU diperbaiki, "
            f"{fixed_mobos} DDR Motherboard diperbarui, {fixed_cases} Casing max_gpu_length diperbarui, "
            f"{fixed_gpus} TDP VGA diperbarui, Normalisasi Harga Lawas: {norm_stats}, "
            f"Sinkronisasi Harga Pasar ID: {sync_stats}."
        )
        return {
            "skipped": False,
            "version": DB_MIGRATION_VERSION,
            "cleaned_ram": cleaned_ram,
            "fixed_cpus": fixed_cpus,
            "fixed_mobos": fixed_mobos,
            "fixed_cases": fixed_cases,
            "fixed_gpus": fixed_gpus,
            "market_sync_updated": sync_stats.get("total_updated", 0),
            **norm_stats
        }
    except Exception as e:
        db.rollback()
        print(f"[DB Migration Warning] Gagal menjalankan migrasi pembersihan otomatis: {e}")
        return {"cleaned_ram": 0, "fixed_cpus": 0}
    finally:
        db.close()


if __name__ == "__main__":
    seed_database(force=True)
