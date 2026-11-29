import re
from typing import Dict, Any, Optional, List
from sqlalchemy.orm import Session
from sqlalchemy import desc, asc, or_, and_, func, Integer
from models import CPU, Motherboard, VideoCard, Memory, PowerSupply, Case, CPUCooler, Storage, WirelessCard
from services.compatibility import cpu_has_igpu
from services.power_manager import PowerManager
from services.catalog_cache import CatalogCache, is_real_retail_price as _is_real_retail_price
from seed_data import is_non_desktop_ram
from services.market_price_sync import is_popular_id_market_component


class BudgetOptimizer:
    """
    Modul pengoptimalan alokasi anggaran dan penyeleksian komponen terbaik
    berdasarkan profil kebutuhan pengguna (Gaming, Editing, Office).
    """

    # Poin 4: Bobot anggaran proporsional dengan alokasi PSU 11%-12% & Office cooler 0%
    PURPOSE_PRIORITIES = {
        "gaming": {
            "gpu": 0.35,
            "cpu": 0.22,
            "psu": 0.11,
            "motherboard": 0.10,
            "ram": 0.09,
            "storage": 0.07,
            "case": 0.04,
            "cooler": 0.02
        },
        "editing": {
            "cpu": 0.28,
            "gpu": 0.24,
            "ram": 0.14,
            "storage": 0.11,
            "psu": 0.11,
            "motherboard": 0.06,
            "case": 0.03,
            "cooler": 0.03
        },
        "office": {
            "cpu": 0.30,
            "storage": 0.18,
            "ram": 0.16,
            "motherboard": 0.16,
            "psu": 0.12,
            "case": 0.08,
            "cooler": 0.00,
            "gpu": 0.00
        }
    }

    @classmethod
    def allocate_budget(
        cls,
        total_budget: float,
        purpose: str,
        locked_prices: Optional[Dict[str, float]] = None,
        cpu_has_igpu_flag: bool = True
    ) -> Dict[str, float]:
        """
        Menghitung alokasi dana per komponen berdasarkan bobot tujuan PC.
        Jika ada komponen yang dikunci (locked_prices), kurangi total_budget dengan
        harga komponen yang sudah dikunci, lalu distribusikan sisa anggaran secara
        proporsional hanya untuk kategori komponen yang belum dikunci.
        Poin 15 (Revisi 3): Jika purpose == 'office' namun CPU tidak memiliki iGPU (Seri F),
        realokasikan bobot agar GPU mendapatkan porsi anggaran resmi (16%) dan tidak Over Budget.
        """
        purpose_key = purpose.lower().strip()
        if purpose_key == "office" and not cpu_has_igpu_flag:
            priorities = {
                "cpu": 0.24,
                "gpu": 0.16,
                "storage": 0.15,
                "ram": 0.14,
                "motherboard": 0.14,
                "psu": 0.10,
                "case": 0.07,
                "cooler": 0.00
            }
        else:
            priorities = cls.PURPOSE_PRIORITIES.get(purpose_key, cls.PURPOSE_PRIORITIES["gaming"]).copy()

        locked_prices = locked_prices or {}
        locked_total = sum(v for v in locked_prices.values() if v and v > 0)
        remaining_budget = max(50.0, total_budget - locked_total)

        unlocked_keys = [k for k in priorities.keys() if k not in locked_prices]
        total_unlocked_weight = sum(priorities[k] for k in unlocked_keys)

        allocation = {}
        for comp_type, weight in priorities.items():
            if comp_type in locked_prices:
                allocation[comp_type] = round(locked_prices[comp_type], 2)
            elif total_unlocked_weight > 0:
                norm_weight = weight / total_unlocked_weight
                allocation[comp_type] = round(remaining_budget * norm_weight, 2)
            else:
                allocation[comp_type] = round(total_budget * weight, 2)

        return allocation

    @staticmethod
    def get_cpu_arch_bonus(c: CPU) -> float:
        """
        Memberikan bobot generasi arsitektur CPU (Zen 5 > Zen 4 / Raptor Lake / Arrow Lake
        > Zen 3 / Alder Lake > generasi lama) agar CPU jadul dengan GHz tinggi tidak
        mengalahkan CPU generasi baru yang memiliki IPC jauh lebih kencang.
        """
        arch = (c.microarchitecture or "").lower()
        name = (c.name or "").lower()

        if "zen 5" in arch or any(s in name for s in ["9800x3d", "9950x", "9900x", "9700x", "9600x"]):
            x3d_bonus = 18.0 if "x3d" in name else 0.0
            return 48.0 + x3d_bonus
        if "arrow lake" in arch or "ultra" in name:
            return 45.0
        if "zen 4" in arch or any(s in name for s in ["7800x3d", "7950x", "7900", "7700", "7600", "7500f", "8700g", "8600g"]):
            x3d_bonus = 15.0 if "x3d" in name else 0.0
            return 40.0 + x3d_bonus
        if "raptor lake" in arch or any(s in name for s in ["13400", "13500", "13600", "13700", "13900", "14400", "14600", "14700", "14900"]):
            return 38.0
        if "alder lake" in arch or any(s in name for s in ["12100", "12400", "12600", "12700", "12900"]):
            return 30.0
        if "zen 3" in arch or any(s in name for s in ["5500", "5600", "5700", "5800", "5900", "5950"]):
            x3d_bonus = 12.0 if "x3d" in name else 0.0
            return 28.0 + x3d_bonus
        if "zen 2" in arch or "comet lake" in arch or "rocket lake" in arch or any(s in name for s in ["3600", "3700", "10400", "11400"]):
            return 15.0
        return 0.0

    @staticmethod
    def get_gpu_tier_bonus(g: VideoCard) -> float:
        """
        Memberikan bobot skor berjenjang berdasarkan kelas chipset nyata di dunia nyata
        (5090 > 4090 > 5080 > 4080 > 7900 XTX > 5070 Ti > 4070 Ti > 7900 XT > 4070 Super/4070
        > 7800 XT > 4060 Ti > 7700 XT > 3070/6700 XT > 4060 > 7600 XT > 7600 > 3060 > 6600).
        """
        text = f"{g.chipset or ''} {g.name or ''}".lower()

        tiers = [
            (["5090"], 185.0),
            (["4090"], 170.0),
            (["5080"], 155.0),
            (["4080 super", "4080"], 145.0),
            (["7900 xtx", "7900xtx"], 142.0),
            (["5070 ti", "5070ti"], 136.0),
            (["4070 ti super", "4070 ti", "4070ti"], 130.0),
            (["7900 xt", "7900xt", "9070 xt", "9070xt"], 126.0),
            (["5070"], 120.0),
            (["4070 super"], 115.0),
            (["7900 gre", "9070"], 110.0),
            (["4070"], 106.0),
            (["7800 xt", "7800xt"], 102.0),
            (["3080 ti", "3080", "6800 xt", "6800xt"], 96.0),
            (["5060 ti", "5060ti"], 94.0),
            (["4060 ti", "4060ti", "9060 xt", "9060xt"], 88.0),
            (["7700 xt", "7700xt", "6800"], 84.0),
            (["3070 ti", "3070", "6750 xt", "6700 xt", "6700xt"], 76.0),
            (["5060"], 74.0),
            (["3060 ti", "3060ti"], 70.0),
            (["4060"], 65.0),
            (["7600 xt", "7600xt"], 60.0),
            (["5050"], 58.0),
            (["7600", "6650 xt", "6600 xt", "6600xt"], 55.0),
            (["3060", "b580"], 50.0),
            (["b570"], 47.0),
            (["6600", "a770", "a750", "5700 xt", "2060 super"], 45.0),
            (["2060", "5600 xt"], 38.0),
            (["3050", "a580", "1660 super", "1660 ti", "5500 xt"], 32.0),
            (["1650 super", "1650", "6500 xt", "rx 580"], 18.0),
            (["6400", "a380", "a310", "1630", "1050 ti", "1050"], 14.0),
            (["1030", "730", "710"], 6.0),
        ]
        for keywords, bonus in tiers:
            if any(k in text for k in keywords):
                return bonus

        if "rtx 50" in text:
            return 72.0
        if "rx 90" in text:
            return 78.0
        if "rtx 40" in text or "rx 7" in text:
            return 55.0
        if "rtx 30" in text or "rx 6" in text:
            return 40.0
        return 10.0

    @staticmethod
    def is_real_retail_price(price: Optional[float]) -> bool:
        return _is_real_retail_price(price)

    @staticmethod
    def passes_non_enthusiast_mobo(name: Optional[str]) -> bool:
        n_up = (name or "").upper()
        return not any(c in n_up for c in ("Z690", "Z790", "Z890", "Z590", "Z490", "X670", "X870", "X570", "TRX40"))

    @staticmethod
    def passes_mid_tier_mobo(name: Optional[str]) -> bool:
        n_up = (name or "").upper()
        return not any(c in n_up for c in ("H610", "H810", "H510", "H410", "A520", "A620", "A320"))

    @staticmethod
    def passes_case_compatible_mobo(mobo_form_factor: Optional[str], case_type: Optional[str]) -> bool:
        if not case_type:
            return True
        ct = case_type.lower().strip()
        ff = (mobo_form_factor or "").lower()
        if "mini itx" in ct or "htpc" in ct:
            return "mini itx" in ff
        if "microatx" in ct or "micro atx" in ct or "matx" in ct:
            return ("micro atx" in ff) or ("mini itx" in ff)
        return True

    @staticmethod
    def passes_modern_gpu(g: Any, purpose: str, budget: float = 200.0) -> bool:
        if not _is_real_retail_price(getattr(g, "price", None)):
            return False
        vram = getattr(g, "memory", None) or 0
        tdp = getattr(g, "tdp", None) or 0
        if purpose.lower() in ("gaming", "editing"):
            min_vram = 6 if budget >= 145.0 else 4
            if vram < min_vram:
                return False
            text = f"{getattr(g, 'chipset', '') or ''} {getattr(g, 'name', '') or ''}".lower()
            if any(bad in text for bad in ("gt 710", "gt 730", "gt 210", "gt 610", "gt 1030")):
                return False
            return True
        return vram >= 2 and tdp <= 75

    @staticmethod
    def passes_certified_psu(p: Any) -> bool:
        if not _is_real_retail_price(getattr(p, "price", None)):
            return False
        eff = (getattr(p, "efficiency", None) or "").lower()
        return any(tag in eff for tag in ("bronze", "gold", "platinum", "titanium"))

    @staticmethod
    def passes_atx_psu(p: Any, allow_sfx: bool = False) -> bool:
        if allow_sfx:
            return True
        ptype = (getattr(p, "type", None) or "").upper()
        pname = (getattr(p, "name", None) or "").upper()
        if any(s in ptype for s in ("SFX", "TFX", "FLEX")):
            return False
        if any(s in pname for s in ("SF450", "SF600", "SF750", "SFX", "TX300")):
            return False
        return True

    @staticmethod
    def passes_cooler_socket(c: Any, cpu_socket: Optional[str]) -> bool:
        sock_up = (cpu_socket or "").upper().strip()
        if not sock_up:
            return True
        n_low = (getattr(c, "name", None) or "").lower()
        if sock_up.startswith("AM") or sock_up.startswith("FM"):
            return not any(bad in n_low for bad in ("alpine 17", "alpine 12", "alpine 11", "alpine 7", "gravity i"))
        return not any(bad in n_low for bad in ("alpine am4", "alpine m1"))

    @staticmethod
    def passes_storage_cap(s: Any, purpose: str = "gaming") -> bool:
        if purpose.lower() != "office":
            return True
        cap = getattr(s, "capacity", None) or 0
        iface = (getattr(s, "interface", None) or "").lower()
        name_low = (getattr(s, "name", None) or "").lower()
        if cap > 2000 or "5.0" in iface:
            return False
        if any(gen5 in name_low for gen5 in ("9100", "t700", "t705", "sn8100")):
            return False
        return True

    @staticmethod
    def apply_real_retail_price_filter(query, model):
        """
        Fix 1: Hanya pilih komponen yang memiliki harga ritel asli di CSV (bukan harga tebakan berpenanda sen .37).
        """
        return query.filter(
            model.price.isnot(None),
            model.price > 0,
            func.round((model.price - func.cast(model.price, Integer)) * 100) != 37
        )

    @staticmethod
    def apply_non_enthusiast_mobo_filter(query):
        """
        Fix 2: Larang pemilihan Motherboard chipset enthusiast (Z690, Z790, Z890, X670, X870, X570, Z590, Z490)
        untuk prosesor non-K atau untuk PC Office.
        """
        return query.filter(
            ~Motherboard.name.ilike("%Z690%"),
            ~Motherboard.name.ilike("%Z790%"),
            ~Motherboard.name.ilike("%Z890%"),
            ~Motherboard.name.ilike("%Z590%"),
            ~Motherboard.name.ilike("%Z490%"),
            ~Motherboard.name.ilike("%X670%"),
            ~Motherboard.name.ilike("%X870%"),
            ~Motherboard.name.ilike("%X570%"),
            ~Motherboard.name.ilike("%TRX40%"),
        )

    @staticmethod
    def apply_mid_tier_mobo_filter_for_high_cpu(query):
        """
        Poin 16 (Revisi 3): Untuk CPU kelas atas (Core i7/i9/Ultra 7/Ultra 9 atau Ryzen 7/9 atau harga > $250),
        larang pemasangan pada motherboard chipset kasta terendah (H610, H810, A520, A620, H510, H410, A320).
        Wajibkan minimal chipset kelas menengah (B660, B760, B860, B550, B650).
        """
        return query.filter(
            ~Motherboard.name.ilike("%H610%"),
            ~Motherboard.name.ilike("%H810%"),
            ~Motherboard.name.ilike("%H510%"),
            ~Motherboard.name.ilike("%H410%"),
            ~Motherboard.name.ilike("%A520%"),
            ~Motherboard.name.ilike("%A620%"),
            ~Motherboard.name.ilike("%A320%"),
        )

    @staticmethod
    def get_id_market_availability_bonus(comp_type: str, name: Optional[str], weight: float = 6.0) -> float:
        """
        Bonus ketersediaan pasar lokal Indonesia sebagai tie-breaker cerdas
        agar merek/model yang mudah ditemukan di toko Indonesia diunggulkan
        tanpa mengalahkan kelas performa nyata.
        """
        return weight if is_popular_id_market_component(comp_type, name) else 0.0

    @staticmethod
    def apply_modern_cpu_socket_filter(
        query,
        explicit_socket: Optional[str] = None,
        budget: float = 180.0,
        ddr_type: Optional[str] = None
    ):
        """
        Poin 4 (Revisi 5) & Poin 1 (Revisi 8):
        - Jika pengguna mengunci soket tertentu, pakai soket tersebut.
        - Jika RAM DDR3 dikunci (tanpa soket eksplisit), filter ke soket DDR3 lawas dan
          jangan terapkan filter soket modern agar tidak terjadi irisan kosong.
        - Untuk anggaran < $45 tanpa kunci, izinkan komponen lawas; selebihnya prioritaskan soket modern.
        """
        sock_up = (explicit_socket or "").upper().strip()
        if sock_up:
            return query.filter(CPU.socket == explicit_socket)
        ddr_up = (ddr_type or "").upper().strip()
        if "DDR3" in ddr_up:
            return query.filter(
                CPU.socket.in_(["LGA1155", "LGA1150", "LGA1156", "LGA775", "FM2+", "FM2", "AM3+", "AM3"])
            )
        if budget < 45.0:
            return query
        return query.filter(
            CPU.socket.in_(["AM4", "AM5", "LGA1700", "LGA1851", "LGA1200"])
        )

    @staticmethod
    def apply_desktop_ram_filter(query, purpose: str = "gaming"):
        """
        Fix 2, Poin 4 (Revisi 5), Task 5 (Revisi 6), & Poin 2 (Revisi 8):
        Wajib filter keluar RAM Laptop (SODIMM incl. GSL/GRSL/GSQ) dan RAM Server ECC Registered.
        Untuk purpose == 'office', batasi Memory.total_gb <= 32 dan kecepatan wajar.
        """
        query = query.filter(
            ~Memory.name.ilike("%SODIMM%"),
            ~Memory.name.ilike("%SO-DIMM%"),
            ~Memory.name.ilike("%LAPTOP%"),
            ~Memory.name.ilike("%NOTEBOOK%"),
            ~Memory.name.ilike("%APPLE%"),
            ~Memory.name.ilike("%MACBOOK%"),
            ~Memory.name.ilike("%CMSX%"),
            ~Memory.name.ilike("%GRS%"),
            ~Memory.name.ilike("%GSL%"),
            ~Memory.name.ilike("%GRSL%"),
            ~Memory.name.ilike("%GSQ%"),
            ~Memory.name.ilike("%ECC%"),
            ~Memory.name.ilike("%RDIMM%"),
            ~Memory.name.ilike("%LRDIMM%"),
            ~Memory.name.ilike("%REGISTERED%"),
            ~Memory.name.ilike("%LOAD REDUCED%"),
            ~Memory.name.ilike("%SERVER%"),
            ~Memory.name.ilike("%WORKSTATION%"),
            ~Memory.name.ilike("%M386%"),
            ~Memory.name.ilike("%M393%"),
            ~Memory.name.ilike("%RFD%"),
            ~Memory.name.ilike("%RFS%"),
            ~Memory.name.ilike("%KSM%"),
            ~Memory.name.ilike("%KTD-%"),
        )
        if purpose.lower() == "office":
            query = query.filter(
                Memory.total_gb <= 32,
                or_(
                    and_(Memory.speed_type == "DDR3", Memory.speed_mhz <= 2133),
                    and_(Memory.speed_type == "DDR4", Memory.speed_mhz <= 3600),
                    and_(Memory.speed_type == "DDR5", Memory.speed_mhz <= 5600),
                )
            )
        return query

    @staticmethod
    def apply_storage_cap_filter(query, purpose: str = "gaming"):
        """
        Fix 2: Untuk purpose == 'office', batasi kapasitas Storage utama <= 2000GB dan hindari SSD PCIe 5.0 ekstrem.
        """
        if purpose.lower() == "office":
            query = query.filter(
                Storage.capacity <= 2000,
                ~Storage.interface.ilike("%5.0%"),
                ~Storage.name.ilike("%9100%"),
                ~Storage.name.ilike("%T700%"),
                ~Storage.name.ilike("%T705%"),
                ~Storage.name.ilike("%SN8100%"),
            )
        return query

    @staticmethod
    def apply_atx_psu_filter(query, allow_sfx: bool = False):
        """
        Fix 2: Untuk Casing ATX / MicroATX, utamakan PSU bertipe ATX dan hindari PSU SFX/TFX/Flex berkabel pendek.
        """
        if not allow_sfx:
            query = query.filter(
                or_(
                    PowerSupply.type.is_(None),
                    and_(
                        ~PowerSupply.type.ilike("%SFX%"),
                        ~PowerSupply.type.ilike("%TFX%"),
                        ~PowerSupply.type.ilike("%FLEX%"),
                    )
                ),
                ~PowerSupply.name.ilike("%SF450%"),
                ~PowerSupply.name.ilike("%SF600%"),
                ~PowerSupply.name.ilike("%SF750%"),
                ~PowerSupply.name.ilike("%SFX%"),
                ~PowerSupply.name.ilike("%TX300%"),
            )
        return query

    @staticmethod
    def apply_cooler_socket_filter(query, cpu_socket: Optional[str]):
        """Hindari CPU cooler khusus satu platform (misal Alpine AM4 / Alpine 17) pada soket yang tidak cocok."""
        sock_up = (cpu_socket or "").upper().strip()
        if not sock_up:
            return query
        if sock_up.startswith("AM") or sock_up.startswith("FM"):
            return query.filter(
                ~CPUCooler.name.ilike("%Alpine 17%"),
                ~CPUCooler.name.ilike("%Alpine 12%"),
                ~CPUCooler.name.ilike("%Alpine 11%"),
                ~CPUCooler.name.ilike("%Alpine 7%"),
                ~CPUCooler.name.ilike("%Gravity i%"),
            )
        return query.filter(
            ~CPUCooler.name.ilike("%Alpine AM4%"),
            ~CPUCooler.name.ilike("%Alpine M1%"),
        )

    @classmethod
    def find_best_in_budget(
        cls,
        component_type: str,
        budget: float,
        filters: Dict[str, Any],
        db: Session,
        purpose: str = "gaming"
    ) -> Optional[Any]:
        """
        Mencari komponen terbaik yang memenuhi kriteria filter teknis
        dan berada di dalam batas anggaran yang dialokasikan.
        """
        c_type = component_type.lower().strip()

        if c_type in ["cpu", "processor"]:
            return cls._find_best_cpu(budget, filters, db, purpose)
        elif c_type in ["gpu", "video_card", "video-card", "vga"]:
            return cls._find_best_gpu(budget, filters, db, purpose)
        elif c_type in ["motherboard", "mobo"]:
            return cls._find_best_motherboard(budget, filters, db, purpose)
        elif c_type in ["ram", "memory"]:
            return cls._find_best_ram(budget, filters, db, purpose)
        elif c_type in ["psu", "power_supply", "power-supply"]:
            return cls._find_best_psu(budget, filters, db)
        elif c_type in ["storage", "ssd", "hdd"]:
            return cls._find_best_storage(budget, filters, db, purpose)
        elif c_type in ["cooler", "cpu_cooler", "cpu-cooler"]:
            return cls._find_best_cooler(budget, filters, db)
        elif c_type in ["case", "chassis", "casing"]:
            return cls._find_best_case(budget, filters, db)
        return None

    @classmethod
    def _find_best_cpu(cls, budget: float, filters: Dict[str, Any], db: Optional[Session], purpose: str) -> Optional[Any]:
        snap = CatalogCache.get_snapshot(db)
        pool = list(snap.real_by_cat.get("cpu", ()))

        explicit_socket = filters.get("socket")
        ddr_req = str(filters.get("ddr_type") or "").upper().strip()
        legacy_ddr3_sockets = {"LGA1155", "LGA1150", "LGA1156", "LGA775", "FM2+", "FM2", "AM3+", "AM3"}
        modern_sockets = {"AM4", "AM5", "LGA1700", "LGA1851", "LGA1200"}
        amd_sockets = {"AM4", "AM5", "FM2+", "FM2", "AM3+", "AM3"}

        if explicit_socket:
            pool = [c for c in pool if c.socket == explicit_socket]
        elif "DDR3" in ddr_req:
            pool = [c for c in pool if (c.socket or "") in legacy_ddr3_sockets]
        elif budget >= 45.0:
            pool = [c for c in pool if (c.socket or "") in modern_sockets]

        if "DDR5" in ddr_req:
            pool = [c for c in pool if (c.socket or "") in {"AM5", "LGA1700", "LGA1851"}]
        elif "DDR4" in ddr_req:
            pool = [c for c in pool if (c.socket or "") in {"AM4", "LGA1700", "LGA1200", "LGA1151"}]

        if filters.get("brand"):
            brand = filters["brand"].lower()
            if "amd" in brand:
                pool = [c for c in pool if (c.socket or "") in amd_sockets]
            elif "intel" in brand:
                pool = [c for c in pool if "LGA" in (c.socket or "").upper()]

        if filters.get("has_integrated_graphics"):
            pool = [c for c in pool if cpu_has_igpu(c)]
        if filters.get("max_tdp"):
            pool = [c for c in pool if (c.tdp or 0) <= filters["max_tdp"]]
        if filters.get("max_cores"):
            pool = [c for c in pool if (c.core_count or 0) <= filters["max_cores"]]
        if filters.get("min_cores"):
            pool = [c for c in pool if (c.core_count or 0) >= filters["min_cores"]]

        low_power_450va = bool(filters.get("low_power_450va"))
        disallow_high_power_or_k = bool(filters.get("disallow_high_power_or_k"))
        max_tdp_limit = filters.get("max_tdp")
        max_cores_limit = filters.get("max_cores")

        def passes_python_cpu_guards(c: Any) -> bool:
            if filters.get("has_integrated_graphics") and not cpu_has_igpu(c):
                return False
            if max_tdp_limit and PowerManager.get_effective_cpu_tdp(c) > max_tdp_limit:
                return False
            if max_cores_limit and (c.core_count or 4) > max_cores_limit:
                return False
            if low_power_450va or disallow_high_power_or_k:
                n_low = (c.name or "").lower()
                if any(k in n_low for k in ["i7", "i9", "ultra 7", "ultra 9", "ryzen 9", "threadripper", "xeon"]):
                    return False
                if re.search(r"\b\d{4,5}(?:k|kf|ks|x|x3d)\b", n_low, re.IGNORECASE):
                    return False
                if PowerManager.get_effective_cpu_tdp(c) > (max_tdp_limit or 65):
                    return False
            return True

        # Prioritaskan platform DDR4 value (AM4 / LGA1700 / LGA1200) untuk Gaming menengah-bawah agar GPU optimal
        value_ddr4_pool = None
        if filters.get("prefer_value_ddr4_platform") and not explicit_socket and not ddr_req:
            value_ddr4_pool = [c for c in pool if (c.socket or "") in {"AM4", "LGA1700", "LGA1200"}]

        # Prioritaskan dalam batas budget dengan fleksibilitas 15%
        max_price = filters.get("strict_max_price") or (budget * 1.15)
        if value_ddr4_pool is not None:
            candidates = [c for c in value_ddr4_pool if (c.price or 0) <= max_price and passes_python_cpu_guards(c)]
        else:
            candidates = []
        if not candidates:
            candidates = [c for c in pool if (c.price or 0) <= max_price and passes_python_cpu_guards(c)]
        if not candidates:
            fb_src = sorted(value_ddr4_pool if value_ddr4_pool is not None else pool, key=lambda c: c.price or 0.0)
            fallback_list = [c for c in fb_src[:60] if passes_python_cpu_guards(c)]
            if not fallback_list and value_ddr4_pool is not None:
                fallback_list = [c for c in sorted(pool, key=lambda c: c.price or 0.0)[:60] if passes_python_cpu_guards(c)]
            candidates = fallback_list[:10]

        if not candidates:
            return None

        def cpu_score(c: CPU) -> float:
            cores = c.core_count or 4
            clock = c.boost_clock or c.core_clock or 3.5
            price = c.price or 1.0
            arch_bonus = cls.get_cpu_arch_bonus(c)
            id_bonus = cls.get_id_market_availability_bonus("cpu", c.name, 6.0)
            name_low = (c.name or "").lower()

            # Poin 16 (Revisi 3): Jika sistem berjalan tanpa VGA diskrit (has_integrated_graphics == True),
            # berikan bonus skor APU Gaming (+55 poin) untuk prosesor seri AMD Ryzen G (8700G, 8600G, 8500G, 5700G, 5600G, 5600GT)
            is_ryzen_g_apu = "ryzen" in name_low and any(
                g_tag in name_low for g_tag in ["8700g", "8600g", "8500g", "5700g", "5600g", "5600gt", "4600g", "3400g", "3200g"]
            )
            apu_bonus = 55.0 if (filters.get("has_integrated_graphics") and is_ryzen_g_apu) else 0.0

            if purpose == "gaming":
                # Gaming mengutamakan arsitektur X3D (3D V-Cache), IPC generasi baru, 6-8 core ideal, dan boost clock
                core_score = min(cores, 8) * 4.5 + (6.0 if cores >= 6 else 0.0)
                gaming_x3d_bonus = 22.0 if "x3d" in name_low else 0.0
                base_perf = arch_bonus + apu_bonus + gaming_x3d_bonus + id_bonus + core_score + (clock * 5.0)
                over_budget_penalty = max(0.0, price - budget) * 0.35
                # Dorong pemanfaatan budget secara proporsional (kecuali mode APU 450VA atau CPU X3D agar 7800X3D/9800X3D tidak tersisih)
                under_budget_penalty = 0.0 if (filters.get("has_integrated_graphics") or "x3d" in name_low) else max(0.0, (budget * 0.65) - price) * 0.10
                return base_perf - over_budget_penalty - under_budget_penalty
            elif purpose == "editing":
                core_score = min(cores, 16) * 4.5
                is_intel_cpu = "intel" in name_low or "lga" in (c.socket or "").lower()
                quicksync_bonus = 12.0 if (is_intel_cpu and cpu_has_igpu(c)) else 0.0
                base_perf = arch_bonus + (apu_bonus * 0.5) + id_bonus + quicksync_bonus + core_score + (clock * 3.5)
                over_budget_penalty = max(0.0, price - budget) * 0.35
                return base_perf - over_budget_penalty
            else:
                # Office mengutamakan arsitektur modern efisien & nilai ekonomis
                tdp_penalty = PowerManager.get_effective_cpu_tdp(c) * 0.25
                over_budget_penalty = max(0.0, price - budget) * 0.45
                return 80.0 + (arch_bonus * 0.6) + (apu_bonus * 0.35) + id_bonus + (min(cores, 6) * 3.0) - tdp_penalty - over_budget_penalty

        candidates.sort(key=cpu_score, reverse=True)
        return candidates[0]

    @staticmethod
    def apply_modern_gpu_filter(query, purpose: str, budget: float = 200.0):
        """
        Poin 3: Blokir kartu grafis display adapter kuno (GT 710, GT 730, GT 210, GT 610, GT 1030)
        dan wajibkan VRAM minimal 6GB (atau 4GB jika budget < $145) untuk Gaming & Editing.
        Untuk Office (jika CPU tanpa iGPU), prioritaskan kartu grafis hemat daya (<= 75W, >= 2GB VRAM).
        """
        query = BudgetOptimizer.apply_real_retail_price_filter(query, VideoCard)
        if purpose.lower() in ["gaming", "editing"]:
            min_vram = 6 if budget >= 145.0 else 4
            query = query.filter(
                VideoCard.memory >= min_vram,
                ~VideoCard.chipset.ilike("%GT 710%"),
                ~VideoCard.chipset.ilike("%GT 730%"),
                ~VideoCard.chipset.ilike("%GT 210%"),
                ~VideoCard.chipset.ilike("%GT 610%"),
                ~VideoCard.chipset.ilike("%GT 1030%"),
                ~VideoCard.name.ilike("%GT 710%"),
                ~VideoCard.name.ilike("%GT 730%"),
                ~VideoCard.name.ilike("%GT 210%"),
                ~VideoCard.name.ilike("%GT 610%"),
                ~VideoCard.name.ilike("%GT 1030%"),
            )
        else:
            query = query.filter(
                VideoCard.memory >= 2,
                VideoCard.tdp <= 75
            )
        return query

    @classmethod
    def _find_best_gpu(cls, budget: float, filters: Dict[str, Any], db: Optional[Session], purpose: str) -> Optional[Any]:
        snap = CatalogCache.get_snapshot(db)
        pool = [g for g in snap.real_by_cat.get("video_card", ()) if cls.passes_modern_gpu(g, purpose, budget)]

        if filters.get("max_length"):
            max_len = filters["max_length"]
            pool = [g for g in pool if (g.length or 0.0) <= max_len]
        if filters.get("max_tdp"):
            max_tdp = filters["max_tdp"]
            pool = [g for g in pool if (g.tdp or 0) <= max_tdp]
        if filters.get("disallow_intel_arc"):
            pool = [
                g for g in pool
                if "arc" not in (g.chipset or "").lower() and "arc" not in (g.name or "").lower()
            ]
        if filters.get("brand"):
            brand = filters["brand"].lower()
            if "nvidia" in brand:
                pool = [g for g in pool if "geforce" in (g.chipset or "").lower()]
            elif "amd" in brand:
                pool = [g for g in pool if "radeon" in (g.chipset or "").lower()]

        max_price = filters.get("strict_max_price") or (budget * 1.12)
        candidates = [g for g in pool if (g.price or 0.0) <= max_price]
        if not candidates:
            candidates = sorted(pool, key=lambda g: g.price or 0.0)[:10]

        if not candidates:
            return None

        def gpu_score(g: VideoCard) -> float:
            vram = g.memory or 4
            boost = g.boost_clock or g.core_clock or 1500
            price = g.price or 1.0
            tier_bonus = cls.get_gpu_tier_bonus(g)
            id_bonus = cls.get_id_market_availability_bonus("gpu", g.name, 4.0)

            # Tier chipset menjadi penentu utama kasta performa nyata, diikuti VRAM dan clock
            score = tier_bonus + id_bonus + (vram * 2.5) + (boost / 1000.0 * 2.0)

            # Penalti over-budget tegas dan preferensi varian yang tidak overpriced di chipset yang sama
            if price > budget:
                score -= (price - budget) * 0.40
            else:
                # Untuk chipset yang setara, sedikit unggulkan harga yang lebih efisien
                score -= price * 0.015
            return score

        candidates.sort(key=gpu_score, reverse=True)
        return candidates[0]

    @staticmethod
    def apply_case_compatible_mobo_filter(query, case_type: Optional[str]):
        """
        Poin 6 (Revisi 3): Jika Casing dikunci, filter Motherboard agar ukuran form_factor-nya
        muat di dalam Casing tersebut (misal Casing MicroATX tidak boleh diisi Motherboard ATX/EATX).
        """
        if not case_type:
            return query
        ct = case_type.lower().strip()
        if "mini itx" in ct or "htpc" in ct:
            return query.filter(Motherboard.form_factor.ilike("%Mini ITX%"))
        if "microatx" in ct or "micro atx" in ct or "matx" in ct:
            return query.filter(
                or_(
                    Motherboard.form_factor.ilike("%Micro ATX%"),
                    Motherboard.form_factor.ilike("%Mini ITX%")
                )
            )
        return query

    @classmethod
    def _find_best_motherboard(cls, budget: float, filters: Dict[str, Any], db: Optional[Session], purpose: str = "gaming") -> Optional[Any]:
        snap = CatalogCache.get_snapshot(db)
        base_pool = list(snap.real_by_cat.get("motherboard", ()))

        def filter_mobo_pool(src: List[Any], enforce_wifi: bool, enforce_form_factor: bool = True) -> List[Any]:
            out = src
            if filters.get("socket"):
                req_sock = filters["socket"]
                out = [m for m in out if m.socket == req_sock]
            if enforce_form_factor and filters.get("form_factor"):
                ff_req = str(filters["form_factor"]).lower()
                out = [m for m in out if ff_req in (m.form_factor or "").lower()]
            if filters.get("case_type"):
                ct = filters["case_type"]
                out = [m for m in out if cls.passes_case_compatible_mobo(m.form_factor, ct)]
            if filters.get("ddr_type"):
                req_ddr = filters["ddr_type"]
                out = [m for m in out if m.ddr_type == req_ddr]
            if enforce_wifi and filters.get("needs_wifi"):
                out = [m for m in out if bool(m.has_wifi)]
            if purpose.lower() == "office" or filters.get("disallow_enthusiast_chipset"):
                out = [m for m in out if cls.passes_non_enthusiast_mobo(m.name)]
            if filters.get("require_mid_tier_chipset"):
                out = [m for m in out if cls.passes_mid_tier_mobo(m.name)]
            return out

        filtered_wifi = filter_mobo_pool(base_pool, enforce_wifi=True, enforce_form_factor=True)

        # Poin 3 (Revisi 7) & Poin 5 (Revisi 8):
        # Plafon $140 pada mode Gaming/Editing hanya berlaku saat anggaran mobo kecil (< $120)
        # dan bukan CPU kelas tinggi (require_mid_tier_chipset), agar rakitan kelas atas proporsional.
        max_mobo_price = (
            min(max(budget * 1.25, 85.0), 140.0)
            if (purpose.lower() in ["gaming", "editing"] and 65.0 <= budget < 120.0 and not filters.get("require_mid_tier_chipset"))
            else budget * 1.25
        )
        if filters.get("max_price_cap"):
            max_mobo_price = min(max_mobo_price, filters["max_price_cap"])

        candidates = [m for m in filtered_wifi if (m.price or 0.0) <= max_mobo_price]
        if not candidates and filters.get("needs_wifi"):
            # Jika tidak ada yang wifi di budget, cari yang non-wifi (akan ditambahkan wireless card terpisah)
            filtered_no_wifi = filter_mobo_pool(base_pool, enforce_wifi=False, enforce_form_factor=False)
            candidates = [m for m in filtered_no_wifi if (m.price or 0.0) <= max_mobo_price]

        if not candidates:
            candidates = sorted(filtered_wifi, key=lambda m: m.price or 0.0)[:5]

        if not candidates:
            return None

        def mobo_score(m: Motherboard) -> float:
            price = m.price or budget
            name_up = (m.name or "").upper()
            score = 100.0 - abs(price - budget) * 0.25
            if price > budget:
                score -= (price - budget) * 0.35
            if m.has_wifi:
                score += 26.0 if filters.get("needs_wifi") else 18.0
            if (m.memory_slots or 2) >= 4:
                score += 10.0

            # Poin 7.1 (Revisi 5): Bonus skor (+22 poin) untuk motherboard chipset kelas menengah
            # yang mendukung memory overclocking (B550, B650, B660, B760, B860) saat gaming / editing
            if purpose.lower() in ["gaming", "editing"]:
                if any(chip in name_up for chip in ["B550", "B650", "B660", "B760", "B860"]):
                    score += 22.0

            # Kalibrasi Pakar Revisi 9: Untuk CPU kelas berat (require_mid_tier_chipset),
            # penalti seri papan ber-VRM barebones (D3HP/S2H/H2/-E/CSM) dan beri bonus seri VRM solid
            if filters.get("require_mid_tier_chipset"):
                if any(weak_vrm in name_up for weak_vrm in ["D3HP", "S2H", "H2M", "H2 ", "M-E ", "-E/", "CSM", "HDV/M.2"]):
                    score -= 25.0
                elif any(solid_vrm in name_up for solid_vrm in ["TOMAHAWK", "MORTAR", "TUF", "AORUS ELITE", "GAMING PLUS", "STEEL LEGEND", "PRO RS", "LIVEMIXER", "LIGHTNING", "RIPTIDE", "EAGLE AX"]):
                    score += 14.0

            # Poin 7.1 (Revisi 5): Penalti skor (-20 poin) untuk motherboard seri komersial/kantor
            # (CSM, PRO H610, H510, A320, A520) jika harganya di atas $72 USD
            if price > 72.0 and any(k in name_up for k in ["CSM", "PRO H610", "H510", "A320", "A520"]):
                score -= 20.0

            # Pada anggaran papan ketet (< $60, misal H61 / A320 / A520 / H610), utamakan Micro ATX agar muat di Casing MicroATX hemat
            if budget < 60.0 and "micro" in (m.form_factor or "").lower():
                score += 12.0

            score += cls.get_id_market_availability_bonus("motherboard", m.name, 6.0)
            return score

        candidates.sort(key=mobo_score, reverse=True)
        return candidates[0]

    @classmethod
    def _find_best_ram(cls, budget: float, filters: Dict[str, Any], db: Optional[Session], purpose: str) -> Optional[Any]:
        snap = CatalogCache.get_snapshot(db)
        pool = list(snap.real_by_cat.get("memory", ()))

        if purpose.lower() == "office":
            def _office_ok(r: Any) -> bool:
                if (r.total_gb or 0) > 32:
                    return False
                st = (r.speed_type or "").upper()
                sp = r.speed_mhz or 0
                if st == "DDR3":
                    return sp <= 2133
                if st == "DDR4":
                    return sp <= 3600
                if st == "DDR5":
                    return sp <= 5600
                return True
            pool = [r for r in pool if _office_ok(r)]

        req_speed_type = filters.get("speed_type")
        if req_speed_type:
            pool = [r for r in pool if r.speed_type == req_speed_type]

        mobo_name_up = str(filters.get("mobo_name") or "").upper()
        mobo_sock_up = str(filters.get("mobo_socket") or "").upper()
        is_entry_ddr4_chipset = any(
            chip in mobo_name_up for chip in ["H610", "H510", "H470", "H410", "H310", "B365", "B250"]
        )
        is_legacy_ddr3 = (
            str(req_speed_type or "").upper() == "DDR3"
            or any(s in mobo_sock_up for s in ["LGA1155", "LGA1150", "LGA1156", "LGA775", "FM2+", "FM2", "AM3+", "AM3"])
        )

        target_gb = 32 if (purpose == "editing" or (purpose == "gaming" and budget >= 75 and not is_legacy_ddr3)) else 16
        if filters.get("min_total_gb"):
            target_gb = filters["min_total_gb"]
        if purpose.lower() == "office" or is_legacy_ddr3:
            target_gb = min(target_gb, 16)
        elif purpose.lower() == "gaming" and not filters.get("min_total_gb"):
            target_gb = min(target_gb, 32)

        speed_pref_pool = (
            [r for r in pool if (r.speed_mhz or 0) >= 2666]
            if (str(req_speed_type or "").upper() == "DDR4" and not is_legacy_ddr3)
            else pool
        )

        max_ram_price = budget * 1.25
        if str(req_speed_type or "").upper() == "DDR4" and target_gb <= 16 and not is_legacy_ddr3:
            capped_price = min(max_ram_price, 54.0)
            candidates = [
                r for r in speed_pref_pool
                if (r.total_gb or 0) >= target_gb and (r.total_gb or 0) <= 32 and (r.price or 0.0) <= capped_price
            ]
        else:
            candidates = []

        if not candidates:
            candidates = [r for r in speed_pref_pool if (r.total_gb or 0) >= target_gb and (r.price or 0.0) <= max_ram_price]
        if not candidates:
            candidates = [r for r in pool if (r.total_gb or 0) >= target_gb and (r.price or 0.0) <= max_ram_price]
        if not candidates:
            candidates = [r for r in pool if (r.total_gb or 0) >= 16 and (r.price or 0.0) <= max_ram_price]
        if not candidates:
            gb16_sorted = sorted([r for r in pool if (r.total_gb or 0) >= 16], key=lambda r: r.price or 0.0)
            candidates = gb16_sorted[:5]
        if not candidates:
            candidates = sorted(pool, key=lambda r: r.price or 0.0)[:5]

        if not candidates:
            return None

        is_apu_build = bool(filters.get("is_apu_build"))

        def ram_score(r: Memory) -> float:
            raw_gb = r.total_gb or 16
            gb = min(raw_gb, 32 if (purpose.lower() in ["office", "gaming"] or is_legacy_ddr3) else 64)
            mhz = r.speed_mhz or (1600 if is_legacy_ddr3 else 3200)
            price = r.price or 1.0
            stype = (r.speed_type or "").upper()
            mods = r.modules_count or 1
            cl = r.cas_latency or 0

            # Poin 7.2 (Revisi 5): Jika menggunakan ekosistem DDR3 (LGA1155 / LGA1150 / FM2+ / AM3+),
            # utamakan RAM DDR3 1600 MHz kapasitas 16GB (2x8GB)
            if "DDR3" in stype or is_legacy_ddr3:
                gb_bonus = 30.0 if gb == 16 else (15.0 if gb == 8 else 5.0)
                mhz_bonus = 22.0 if mhz == 1600 else (18.0 if mhz in [1333, 1866] else 8.0)
                dual_bonus = 18.0 if mods == 2 else 0.0
                return gb_bonus + mhz_bonus + dual_bonus - (price * 0.40)

            if purpose.lower() == "office":
                # Untuk Office, utamakan 16GB Dual-Channel (2x8GB) dengan harga hemat dan kecepatan DDR4-3200
                ideal_gb_bonus = 25.0 if gb == 16 else (15.0 if gb == 32 else 0.0)
                if "DDR4" in stype:
                    if mhz < 2666:
                        mhz_bonus = -35.0
                    elif is_entry_ddr4_chipset or is_apu_build:
                        mhz_bonus = 30.0 if 3200 <= mhz <= 3600 else (10.0 if 2666 <= mhz < 3200 else -12.0)
                    else:
                        mhz_bonus = 24.0 if mhz >= 3200 else (min(mhz, 3600) / 100.0 * 0.8)
                else:
                    mhz_bonus = 14.0 if 5600 <= mhz <= 6000 else (min(mhz, 5600) / 100.0 * 0.4)
                score = ideal_gb_bonus + mhz_bonus - (price * 0.35)
                if raw_gb <= 16 and "DDR4" in stype and price > 48.0:
                    score -= (price - 48.0) * 1.2
            else:
                # Poin 7.2 (Revisi 5), Task 5 (Revisi 6), & Kalibrasi Pakar Revisi 9:
                # Penalti DDR4 < 2666MHz, utamakan DDR4-3200/3600, penalti DDR5 < 5600 / CL >= 40, dan plafon Gaming 32GB
                speed_sweetspot_bonus = 0.0
                if "DDR4" in stype:
                    if mhz < 2666:
                        speed_sweetspot_bonus = -35.0
                    elif is_entry_ddr4_chipset:
                        if mhz == 3200:
                            speed_sweetspot_bonus = 26.0
                        elif 2666 <= mhz < 3200:
                            speed_sweetspot_bonus = 10.0
                        elif mhz > 3200:
                            speed_sweetspot_bonus = -14.0
                    else:
                        if 3200 <= mhz <= 3600:
                            speed_sweetspot_bonus = 26.0 if is_apu_build else 20.0
                        elif mhz < 3000:
                            speed_sweetspot_bonus = -15.0
                elif "DDR5" in stype:
                    if 5600 <= mhz <= 6400:
                        speed_sweetspot_bonus = 20.0
                    elif mhz < 5600:
                        speed_sweetspot_bonus = -22.0
                    if cl >= 40:
                        speed_sweetspot_bonus -= 12.0
                    elif 0 < cl <= 32:
                        speed_sweetspot_bonus += 8.0

                eff_mhz = min(mhz, 3200) if ("DDR4" in stype and is_entry_ddr4_chipset) else min(mhz, 6400)
                score = (gb * 2.5) + (eff_mhz / 1000.0 * 12.0) + speed_sweetspot_bonus
                if purpose.lower() == "gaming" and raw_gb > 32:
                    score -= 16.0
                if raw_gb <= 16 and "DDR4" in stype and price > 48.0:
                    score -= (price - 48.0) * 1.2
                if price > budget:
                    score -= (price - budget) * 0.45
                else:
                    price_weight = 0.22 if (is_entry_ddr4_chipset or (raw_gb <= 16 and "DDR4" in stype)) else 0.08
                    score -= price * price_weight

            # Wajib/prioritaskan Dual-Channel pada kapasitas >= 16GB agar performa iGPU & CPU maksimal
            if mods == 2 and raw_gb >= 16:
                score += 24.0
            elif mods == 2:
                score += 10.0
            elif mods == 1 and raw_gb >= 16:
                score -= 18.0

            score += cls.get_id_market_availability_bonus("ram", r.name, 6.0)
            return score

        candidates.sort(key=ram_score, reverse=True)
        return candidates[0]

    @staticmethod
    def apply_certified_psu_filter(query):
        """
        Poin 4: Wajibkan PSU memiliki sertifikasi efisiensi minimal 80+ Bronze / Gold / Platinum / Titanium.
        Jangan pernah merekomendasikan PSU dengan efficiency == None.
        """
        query = BudgetOptimizer.apply_real_retail_price_filter(query, PowerSupply)
        return query.filter(
            PowerSupply.efficiency.isnot(None),
            or_(
                PowerSupply.efficiency.ilike("%bronze%"),
                PowerSupply.efficiency.ilike("%gold%"),
                PowerSupply.efficiency.ilike("%platinum%"),
                PowerSupply.efficiency.ilike("%titanium%"),
            )
        )

    @classmethod
    def _find_best_psu(cls, budget: float, filters: Dict[str, Any], db: Optional[Session]) -> Optional[Any]:
        snap = CatalogCache.get_snapshot(db)
        allow_sfx = bool(filters.get("allow_sfx", False))
        min_watt = filters.get("min_wattage", 550)
        max_watt = filters.get("max_wattage", 1000)

        pool = [
            p for p in snap.real_by_cat.get("power_supply", ())
            if cls.passes_certified_psu(p)
            and cls.passes_atx_psu(p, allow_sfx=allow_sfx)
            and min_watt <= (p.wattage or 0) <= max_watt
        ]

        candidates = [p for p in pool if (p.price or 0.0) <= budget * 1.35]
        if not candidates:
            candidates = sorted(pool, key=lambda p: p.price or 0.0)[:5]

        if not candidates:
            return None

        def psu_score(p: PowerSupply) -> float:
            score = 100.0
            eff = (p.efficiency or "").lower()
            if "gold" in eff:
                score += 30.0
            elif "bronze" in eff:
                score += 15.0
            elif "platinum" in eff or "titanium" in eff:
                score += 32.0

            if (p.modular or "").lower() in ["full", "true", "semi"]:
                score += 10.0

            if (p.type or "").upper() == "ATX":
                score += 12.0

            watt_val = p.wattage or min_watt
            ideal_watt = min(max_watt, max(550, int(min_watt * 1.25)))
            watt_diff = abs(watt_val - ideal_watt)
            score -= watt_diff * 0.025
            if "fanless" in (p.name or "").lower():
                score -= 22.0
            if (p.price or 0) > budget:
                score -= ((p.price or 0) - budget) * 0.35
            score += cls.get_id_market_availability_bonus("psu", p.name, 18.0)
            return score

        candidates.sort(key=psu_score, reverse=True)
        return candidates[0]

    @classmethod
    def _find_best_storage(cls, budget: float, filters: Dict[str, Any], db: Optional[Session], purpose: str = "gaming") -> Optional[Any]:
        """
        Poin 20 & Fix 2: Wajibkan penggunaan SSD (Storage.type == 'SSD') sebagai drive utama.
        Untuk purpose == 'office', batasi kapasitas <= 2000GB (utamakan 500GB-1000GB NVMe PCIe 3.0/4.0).
        """
        snap = CatalogCache.get_snapshot(db)
        base_ssd_pool = [
            s for s in snap.real_by_cat.get("storage", ())
            if (s.type or "").upper() == "SSD" and cls.passes_storage_cap(s, purpose)
        ]

        storage_needs = filters.get("storage_needs", "both").lower()

        if purpose.lower() == "office":
            office_pool = [
                s for s in base_ssd_pool
                if "pcie" in (s.interface or "").lower()
                and 500 <= (s.capacity or 0) <= 1024
                and (s.price or 0.0) <= budget * 1.25
            ]
            pool = office_pool if office_pool else [s for s in base_ssd_pool if 500 <= (s.capacity or 0) <= 2000]
        elif storage_needs == "fast":
            pool = [
                s for s in base_ssd_pool
                if "pcie" in (s.interface or "").lower() and (s.capacity or 0) >= 500
            ]
        elif storage_needs == "large":
            has_2tb = any((s.capacity or 0) >= 2000 and (s.price or 0.0) <= budget * 1.35 for s in base_ssd_pool)
            min_cap = 2000 if has_2tb else 1000
            pool = [s for s in base_ssd_pool if (s.capacity or 0) >= min_cap]
        else:
            has_1tb = any(
                "pcie" in (s.interface or "").lower() and (s.capacity or 0) >= 1000 and (s.price or 0.0) <= budget * 1.25
                for s in base_ssd_pool
            )
            if has_1tb:
                pool = [s for s in base_ssd_pool if "pcie" in (s.interface or "").lower() and (s.capacity or 0) >= 1000]
            else:
                has_500_nvme = any(
                    "pcie" in (s.interface or "").lower() and (s.capacity or 0) >= 500 and (s.price or 0.0) <= budget * 1.25
                    for s in base_ssd_pool
                )
                if has_500_nvme:
                    pool = [s for s in base_ssd_pool if "pcie" in (s.interface or "").lower() and (s.capacity or 0) >= 500]
                else:
                    pool = [s for s in base_ssd_pool if (s.capacity or 0) >= 500]

        candidates = [s for s in pool if (s.price or 0.0) <= budget * 1.30]
        if not candidates:
            candidates = sorted([s for s in base_ssd_pool if (s.capacity or 0) >= 500], key=lambda s: s.price or 0.0)[:10]
        if not candidates:
            candidates = sorted(base_ssd_pool, key=lambda s: s.price or 0.0)[:10]

        if not candidates:
            return None

        def storage_score(s: Storage) -> float:
            max_cap = 1000 if purpose.lower() == "office" else 4000
            cap = min(s.capacity or 1000, max_cap)
            iface = (s.interface or "").upper()
            price = s.price or 1.0

            score = (cap / 1000.0) * 35.0
            if "PCIE 4.0" in iface or ("PCIE 5.0" in iface and purpose.lower() != "office"):
                score += 30.0
            elif "PCIE" in iface or "NVME" in iface:
                score += 20.0

            ff_low = (s.form_factor or "").lower()
            s_name_low = (s.name or "").lower()
            if "2230" in ff_low or "sn770m" in s_name_low or "mp600 mini" in s_name_low or "2242" in ff_low:
                score -= 35.0

            if price > budget:
                score -= (price - budget) * 0.45
            else:
                score -= price * (0.25 if purpose.lower() == "office" else 0.08)
            score += cls.get_id_market_availability_bonus("storage", s.name, 6.0)
            return score

        candidates.sort(key=storage_score, reverse=True)
        return candidates[0]

    @classmethod
    def find_secondary_storage(cls, budget: float, db: Optional[Session]) -> Optional[Any]:
        """
        Poin 26 & Poin 5 (Revisi 8): Mencari drive sekunder konsumen berkapasitas ekstra
        (>= 1000GB SATA SSD atau HDD) ketika storage_needs == 'both', dengan memblokir HDD server & CCTV.
        """
        snap = CatalogCache.get_snapshot(db)
        max_price = min(max(45.0, budget * 1.15), 90.0)
        enterprise_excludes = (
            "constellation", "enterprise", "sas", "cheetah",
            "savvio", "exos", "ultrastar", "wd gold",
            "av-gp", "purple", "skyhawk", "surveillance", "pipeline", "video", "5400rpm", "5900rpm"
        )

        pool = [
            s for s in snap.real_by_cat.get("storage", ())
            if 1000 <= (s.capacity or 0) <= 4000
            and not any(kw in (s.name or "").lower() for kw in enterprise_excludes)
        ]

        candidates = [s for s in pool if (s.price or 0.0) <= max_price]
        if not candidates:
            candidates = sorted(pool, key=lambda s: s.price or 0.0)[:5]
        if not candidates:
            return None

        def sec_score(s: Storage) -> float:
            cap = min(s.capacity or 1000, 4000)
            is_ssd = 15.0 if (s.type or "").upper() == "SSD" else 5.0
            id_bonus = cls.get_id_market_availability_bonus("storage", s.name, 6.0)
            return (cap / 1000.0) * 30.0 + is_ssd + id_bonus - ((s.price or 0) * 0.25)

        candidates.sort(key=sec_score, reverse=True)
        return candidates[0]

    @classmethod
    def _find_best_cooler(cls, budget: float, filters: Dict[str, Any], db: Optional[Session]) -> Optional[Any]:
        snap = CatalogCache.get_snapshot(db)
        min_tdp = filters.get("min_tdp", 65)
        cooler_type = filters.get("cooler_type")  # "liquid" or "air"
        cpu_socket = filters.get("cpu_socket")
        max_size = filters.get("max_size")
        max_price = filters.get("max_price_cap") or (budget * 1.25)

        def filter_coolers(use_type: bool = True, enforce_min_tdp: bool = True, real_only: bool = True) -> List[Any]:
            src = snap.real_by_cat.get("cpu_cooler", ()) if real_only else snap.priced_by_cat.get("cpu_cooler", ())
            out = []
            for c in src:
                if not cls.passes_cooler_socket(c, cpu_socket):
                    continue
                if use_type and cooler_type and (c.cooler_type or "").lower() != cooler_type.lower():
                    continue
                if max_size and (not use_type or cooler_type == "liquid"):
                    if c.size is not None and c.size > max_size:
                        continue
                if enforce_min_tdp and (c.tdp_rating or 0) < min_tdp:
                    continue
                out.append(c)
            return out

        typed_pool = filter_coolers(use_type=True, enforce_min_tdp=True, real_only=True)
        candidates = [c for c in typed_pool if (c.price or 0.0) <= max_price]
        if not candidates:
            candidates = sorted(typed_pool, key=lambda c: c.price or 0.0)[:5]

        # Poin 2 (Revisi 7): Bila pencarian Air Cooler tidak mencukupi TDP tinggi (>= 140W / fallback bebas tipe),
        # izinkan pencarian ke semua tipe cooler (liquid / air ber-rating tinggi)
        allow_any_type = bool(filters.get("allow_any_type_fallback", False) or (cooler_type == "air" and min_tdp >= 140))
        if not candidates and cooler_type and allow_any_type:
            any_type_pool = filter_coolers(use_type=False, enforce_min_tdp=True, real_only=True)
            candidates = [c for c in any_type_pool if (c.price or 0.0) <= max_price]
            if not candidates:
                candidates = sorted(any_type_pool, key=lambda c: c.price or 0.0)[:5]

        if not candidates:
            fb_real = filter_coolers(use_type=False, enforce_min_tdp=False, real_only=True)
            candidates = sorted(fb_real, key=lambda c: (-(c.tdp_rating or 0), c.price or 0.0))[:5]
        if not candidates:
            fb_all = filter_coolers(use_type=False, enforce_min_tdp=False, real_only=False)
            candidates = sorted(fb_all, key=lambda c: (-(c.tdp_rating or 0), c.price or 0.0))[:5]

        if not candidates:
            return None

        # Poin 23: Pilih cooler terbaik sesuai anggaran (mendekati target budget dengan TDP rating tinggi)
        def cooler_score(c: CPUCooler) -> float:
            tdp = c.tdp_rating or 120
            price = c.price or 15.0
            target = min(budget, max_price)
            name_low = (c.name or "").lower()
            score = (tdp * 0.4) - abs(price - target * 0.85) * 0.8
            if price > target:
                score -= (price - target) * 1.5
            if min_tdp >= 130:
                if tdp >= 220:
                    score += 10.0
                if any(weak in name_low for weak in ["frostflow x", "masterliquid lite", "h60", "h55"]):
                    score -= 22.0
                elif any(good in name_low for good in ["peerless assassin", "phantom spirit", "ak620", "liquid freezer", "lt520", "lt720", "ls520", "ls720", "frozen notte", "aqua elite", "nh-d15", "coreliquid"]):
                    score += 16.0
            score += cls.get_id_market_availability_bonus("cooler", c.name, 6.0)
            return score

        candidates.sort(key=cooler_score, reverse=True)
        return candidates[0]

    @classmethod
    def _find_best_case(cls, budget: float, filters: Dict[str, Any], db: Optional[Session]) -> Optional[Any]:
        snap = CatalogCache.get_snapshot(db)
        min_gpu_len = float(filters.get("min_gpu_length", 240.0)) + 10.0
        mobo_ff = (filters.get("mobo_form_factor") or "").lower().strip()
        req_case_type = (filters.get("case_type") or "").lower().strip()
        min_radiator_size = filters.get("min_radiator_size")

        pool = []
        for c in snap.real_by_cat.get("case", ()):
            if (c.max_gpu_length or 0.0) < min_gpu_len:
                continue
            ct = (c.type or "").lower()
            if mobo_ff:
                if "eatx" in mobo_ff or "e-atx" in mobo_ff:
                    if "full tower" not in ct:
                        continue
                elif mobo_ff == "atx":
                    if "atx" not in ct or "micro" in ct or "mini" in ct:
                        continue
                elif "micro" in mobo_ff:
                    if "mini-itx" in ct or "mini itx" in ct:
                        continue
            if req_case_type and req_case_type not in ct:
                continue
            if min_radiator_size:
                if min_radiator_size >= 360:
                    if any(bad in ct for bad in ("mini tower", "microatx mini", "mini itx", "mini-itx", "htpc")):
                        continue
                elif min_radiator_size >= 280:
                    if any(bad in ct for bad in ("mini itx", "mini-itx", "htpc")):
                        continue
            pool.append(c)

        candidates = [c for c in pool if (c.price or 0.0) <= budget * 1.25]
        if not candidates:
            candidates = sorted(pool, key=lambda c: c.price or 0.0)[:5]

        if not candidates:
            return None

        # Poin 23: Pilih casing yang sesuai kelas anggaran (tidak selalu yang paling murah)
        system_tdp = int(filters.get("system_tdp") or 0)

        def case_score(c: Case) -> float:
            gpu_space = min(c.max_gpu_length or 320.0, 400.0)
            price = c.price or 40.0
            name_low = (c.name or "").lower()
            score = (gpu_space * 0.15) - abs(price - budget * 0.90) * 0.6
            if price > budget:
                score -= (price - budget) * 1.2
            if system_tdp >= 220:
                if any(solid in name_low for solid in ["macube 110", "q500l", "q300"]) or ("h510" in name_low and "flow" not in name_low):
                    score -= 22.0
                elif any(mesh in name_low for mesh in ["mesh", "airflow", "flow", "lancool", "xt pro", "ch370", "903", "4000d", "pop air", "xr"]):
                    score += 12.0
            score += cls.get_id_market_availability_bonus("case", c.name, 6.0)
            return score

        candidates.sort(key=case_score, reverse=True)
        return candidates[0]

    @classmethod
    def find_best_wireless_card(cls, db: Optional[Session]) -> Optional[Any]:
        """
        Kalibrasi Pakar Revisi 9: Memilih kartu Wi-Fi modern PCIe (Wi-Fi 6 / 6E / Wi-Fi 5)
        dan menghindari dongle USB 802.11n lawas.
        """
        snap = CatalogCache.get_snapshot(db)
        candidates = [w for w in snap.real_by_cat.get("wireless_card", ()) if (w.price or 0.0) <= 65.0]
        if not candidates:
            candidates = sorted(snap.priced_by_cat.get("wireless_card", ()), key=lambda w: w.price or 0.0)[:25]
        if not candidates:
            return None

        def wifi_score(w: WirelessCard) -> float:
            proto = (w.protocol or "").lower()
            iface = (w.interface or "").lower()
            name_low = (w.name or "").lower()
            price = w.price or 20.0
            score = 50.0 - (price * 0.5)
            if "pcie" in iface:
                score += 28.0
            elif "usb" in iface:
                score -= 24.0
            if "wi-fi 6e" in proto or "802.11ax" in proto or "wi-fi 6" in proto or "ax" in name_low:
                score += 30.0
            elif "wi-fi 5" in proto or "802.11ac" in proto:
                score += 15.0
            elif any(old in proto or old in name_low for old in ["802.11n", "802.11g", "802.11b", "n150", "n300", "150mbps"]):
                score -= 40.0
            score += cls.get_id_market_availability_bonus("wireless_card", w.name, 6.0)
            return score

        candidates.sort(key=wifi_score, reverse=True)
        return candidates[0]
