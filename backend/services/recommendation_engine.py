import json
import re
from typing import Dict, Any, List, Optional, Union
from sqlalchemy.orm import Session

from database import SessionLocal
from models import (
    CPU, Motherboard, VideoCard, Memory, PowerSupply, Case, CPUCooler,
    Storage, WirelessCard, CaseFan
)
from schemas import (
    RecommendationRequest, RecommendationResponse, RecommendedComponent,
    PowerAnalysis, DiagnosisRequest, DiagnosisResponse, DiagnosisIssue
)
from services.power_manager import PowerManager
from services.compatibility import CompatibilityEngine, cpu_has_igpu
from services.optimizer import BudgetOptimizer
from services.catalog_cache import CatalogCache, is_real_retail_price
from services.market_price_sync import is_popular_id_market_component
from seed_data import is_non_desktop_ram

MODEL_TO_CAT = {
    CPU: "cpu",
    Motherboard: "motherboard",
    VideoCard: "video_card",
    Memory: "memory",
    PowerSupply: "power_supply",
    Case: "case",
    CPUCooler: "cpu_cooler",
    Storage: "storage",
    WirelessCard: "wireless_card",
    CaseFan: "case_fan",
}


def _is_high_heat_no_box_cpu(cpu: Optional[CPU]) -> bool:
    """
    Periksa apakah prosesor adalah seri K / KF / KS / X / X3D tanpa kipas bawaan atau TDP efektif >= 105W.
    """
    if not cpu:
        return False
    if PowerManager.get_effective_cpu_tdp(cpu) >= 105:
        return True
    name = (cpu.name or "").strip()
    if re.search(r"\b\d{4,5}k(f|s)?\b", name, re.IGNORECASE):
        return True
    if re.search(r"\b\d{4}x(3d)?\b", name, re.IGNORECASE):
        return True
    return False


def _get_case_max_radiator_size(case_obj: Optional[Case]) -> int:
    """Menentukan ukuran maksimal radiator AIO yang didukung berdasarkan tipe Casing."""
    if not case_obj or not case_obj.type:
        return 360
    ct = case_obj.type.lower()
    if "itx" in ct or "htpc" in ct:
        return 120
    if "mini" in ct or "micro" in ct:
        return 240
    return 360


def _is_entry_level_vrm_mobo(mobo: Optional[Motherboard]) -> bool:
    """Deteksi chipset entry-level tanpa heatsink VRM memadai (H610/H510/H470/H410/H310/A520/A620/A320)."""
    if not mobo or not mobo.name:
        return False
    return bool(re.search(r"\b(?:H610|H510|H470|H410|H310|A520|A620|A320)", mobo.name, re.IGNORECASE))


def _is_disallowed_high_power_or_k_cpu(cpu: Optional[CPU]) -> bool:
    """Deteksi CPU kelas i7/i9/Ultra 7/Ultra 9/Ryzen 9 atau seri K/KF/KS/X/X3D."""
    if not cpu or not cpu.name:
        return False
    n_low = cpu.name.lower()
    if any(k in n_low for k in ["i7", "i9", "ultra 7", "ultra 9", "ryzen 9", "threadripper", "xeon"]):
        return True
    if re.search(r"\b\d{4,5}(?:k|kf|ks|x|x3d)\b", n_low, re.IGNORECASE):
        return True
    return False


class RecommendationEngine:
    """
    Sistem Pendukung Keputusan (DSS) Utama untuk Rekomendasi Rakit PC (MR-Komputer).
    Mengorkestrasi PowerManager, CompatibilityEngine, dan BudgetOptimizer
    mengikuti aturan pakar hardware dan batas kelistrikan rumah tangga Indonesia.
    """

    @classmethod
    def generate_recommendation(
        cls,
        request: RecommendationRequest,
        db: Optional[Session] = None
    ) -> RecommendationResponse:
        snap = CatalogCache.get_snapshot(db)
        cache_key = (
            snap.version,
            json.dumps(request.model_dump(mode="json"), sort_keys=True, separators=(",", ":"))
        )
        cached_resp = CatalogCache.get_recommend_cached(cache_key)
        if cached_resp is not None:
            return cached_resp.model_copy(deep=True)

        # ---------------------------------------------------------------------
        # Langkah 1: Hitung Batas Atas Daya Listrik Rumah (Power Ceiling)
        # ---------------------------------------------------------------------
        power_ceiling = PowerManager.calculate_power_ceiling(
            request.home_power_watt,
            request.has_heavy_appliances
        )
        deduction_pct = PowerManager.get_deduction_percentage(
            request.has_heavy_appliances,
            request.home_power_watt
        )

        purpose = request.purpose.lower().strip()
        locked = request.locked_components or {}

        # ---------------------------------------------------------------------
        # Langkah 2: Evaluasi & Seleksi Komponen Terkunci (Locked Components)
        # Poin 27: Resolusi komponen terkunci terlebih dahulu dan kurangi dari anggaran
        # ---------------------------------------------------------------------
        raw_lock_map = {
            "cpu": locked.get("cpu"),
            "motherboard": locked.get("motherboard"),
            "ram": locked.get("ram") or locked.get("memory"),
            "gpu": locked.get("gpu") or locked.get("video_card") or locked.get("vga"),
            "psu": locked.get("psu") or locked.get("power_supply"),
            "case": locked.get("case") or locked.get("casing"),
            "cooler": locked.get("cooler") or locked.get("cpu_cooler"),
            "storage": locked.get("storage"),
        }
        locked_cpu = cls._resolve_component(CPU, raw_lock_map["cpu"], db)
        locked_mobo = cls._resolve_component(Motherboard, raw_lock_map["motherboard"], db)
        locked_ram = cls._resolve_component(Memory, raw_lock_map["ram"], db)
        locked_gpu = cls._resolve_component(VideoCard, raw_lock_map["gpu"], db)
        locked_psu = cls._resolve_component(PowerSupply, raw_lock_map["psu"], db)
        locked_case = cls._resolve_component(Case, raw_lock_map["case"], db)
        locked_cooler = cls._resolve_component(CPUCooler, raw_lock_map["cooler"], db)
        locked_storage = cls._resolve_component(Storage, raw_lock_map["storage"], db)

        resolved_lock_objs = {
            "cpu": locked_cpu,
            "motherboard": locked_mobo,
            "ram": locked_ram,
            "gpu": locked_gpu,
            "psu": locked_psu,
            "case": locked_case,
            "cooler": locked_cooler,
            "storage": locked_storage,
        }
        unresolved_lock_labels = [
            cat.upper() for cat, raw_v in raw_lock_map.items()
            if raw_v is not None and str(raw_v).strip() != "" and resolved_lock_objs[cat] is None
        ]

        # Poin 12 + Guard Keamanan: Status 'Sudah Dimiliki (Rp 0)' HANYA berlaku pada komponen yang benar-benar dikunci!
        raw_owned = getattr(request, "owned_component_keys", None) or []
        requested_owned = set()
        for k in raw_owned:
            k_norm = str(k).lower().strip()
            if k_norm in ["vga", "gpu", "video_card"]:
                requested_owned.add("gpu")
            elif k_norm in ["case", "casing"]:
                requested_owned.add("case")
            elif k_norm in ["ram", "memory"]:
                requested_owned.add("ram")
            elif k_norm in ["cooler", "cpu_cooler"]:
                requested_owned.add("cooler")
            elif k_norm in ["psu", "power_supply"]:
                requested_owned.add("psu")
            elif k_norm in ["cpu", "motherboard", "storage"]:
                requested_owned.add(k_norm)

        owned_keys = {k for k in requested_owned if resolved_lock_objs.get(k) is not None}

        locked_prices: Dict[str, float] = {}
        for k, obj in resolved_lock_objs.items():
            if obj and obj.price:
                locked_prices[k] = 0.0 if k in owned_keys else float(obj.price)

        initial_cpu_has_igpu = cpu_has_igpu(locked_cpu) if locked_cpu else True
        allocated_budgets = BudgetOptimizer.allocate_budget(
            request.max_budget,
            purpose,
            locked_prices=locked_prices,
            cpu_has_igpu_flag=initial_cpu_has_igpu,
            home_power_watt=request.home_power_watt
        )

        # ---------------------------------------------------------------------
        # Langkah 3: Seleksi CPU & Motherboard (Menyesuaikan Tujuan & Soket)
        # ---------------------------------------------------------------------
        locked_psu_max_tdp = int((locked_psu.wattage or 550) / 1.30) if locked_psu else 9999
        if locked_cpu:
            selected_cpu = locked_cpu
        else:
            cpu_filters: Dict[str, Any] = {}
            if request.preferred_brand and request.preferred_brand.lower() not in ["all", "bebas", ""]:
                cpu_filters["brand"] = request.preferred_brand
            if locked_mobo and locked_mobo.socket:
                cpu_filters["socket"] = locked_mobo.socket
            elif locked_ram and locked_ram.speed_type:
                cpu_filters["ddr_type"] = locked_ram.speed_type
            if purpose == "office" or (request.home_power_watt <= 450 and not locked_gpu):
                cpu_filters["has_integrated_graphics"] = True
                cpu_filters["max_tdp"] = 65
                if request.home_power_watt <= 450:
                    cpu_filters["max_cores"] = 8
                    cpu_filters["low_power_450va"] = True
            elif request.home_power_watt <= 450 and locked_gpu:
                # Pengguna memaksa mengunci VGA diskrit pada 450VA: pilih CPU hemat daya 65W tanpa membuang dana di APU G
                cpu_filters["max_tdp"] = 65
                cpu_filters["max_cores"] = 8
                cpu_filters["low_power_450va"] = True
            elif (
                (request.max_budget >= 470 or (locked_gpu and ((locked_gpu.price or 0) >= 220 or PowerManager.get_effective_gpu_tdp(locked_gpu) >= 150)))
                and not cpu_filters.get("socket")
                and "DDR3" not in str(cpu_filters.get("ddr_type") or "").upper()
            ):
                # Untuk rakitan modern >= $470 atau saat mendampingi VGA menengah-atas terkunci, wajibkan minimal 6-core
                cpu_filters["min_cores"] = 6

            # Kalibrasi Konsultan: Platform DDR4 Value (AM4 / LGA1700 DDR4) untuk Gaming < $660 & Desain/Editing < $780
            # agar dana tidak tersedot di Motherboard/RAM AM5 dan bisa naik ke RTX 3060 12GB / RTX 4060 + RAM 32GB!
            if (
                (
                    (purpose == "gaming" and request.max_budget < 660.0)
                    or (purpose == "editing" and request.max_budget < 780.0)
                )
                and request.home_power_watt > 450
                and not locked_mobo
                and not locked_ram
                and not cpu_filters.get("socket")
                and not cpu_filters.get("ddr_type")
            ):
                cpu_filters["prefer_value_ddr4_platform"] = True

            if locked_mobo and _is_entry_level_vrm_mobo(locked_mobo):
                cpu_filters["max_tdp"] = min(cpu_filters.get("max_tdp", 250), 65)
                cpu_filters["disallow_high_power_or_k"] = True

            # Poin 6 (Revisi 3): Jika PSU dikunci, pastikan TDP efektif CPU + TDP efektif GPU + 50W <= kapasitas aman PSU
            if locked_psu:
                reserved_gpu_tdp = (
                    PowerManager.get_effective_gpu_tdp(locked_gpu)
                    if locked_gpu
                    else (0 if (purpose == "office" or request.home_power_watt <= 450) else min(130, max(75, int((locked_psu_max_tdp - 115) * 0.65))))
                )
                max_cpu_tdp_by_psu = max(65, locked_psu_max_tdp - reserved_gpu_tdp - 50)
                cpu_filters["max_tdp"] = min(cpu_filters.get("max_tdp", 250), max_cpu_tdp_by_psu)
                if max_cpu_tdp_by_psu <= 90:
                    cpu_filters["disallow_high_power_or_k"] = True

            selected_cpu = BudgetOptimizer.find_best_in_budget(
                "cpu",
                allocated_budgets.get("cpu", 180.0),
                cpu_filters,
                db,
                purpose=purpose
            )

            if not selected_cpu and cpu_filters.get("min_cores"):
                cpu_filters.pop("min_cores", None)
                selected_cpu = BudgetOptimizer.find_best_in_budget(
                    "cpu",
                    allocated_budgets.get("cpu", 180.0),
                    cpu_filters,
                    db,
                    purpose=purpose
                )

        if not selected_cpu:
            req_sock = locked_mobo.socket if locked_mobo else None
            req_ddr = (locked_ram.speed_type or "").upper() if locked_ram and locked_ram.speed_type else ""
            legacy_ddr3_set = {"LGA1155", "LGA1150", "LGA1156", "LGA775", "FM2+", "FM2", "AM3+", "AM3"}
            modern_set = {"AM4", "AM5", "LGA1700", "LGA1851", "LGA1200"}
            fb_cpus = list(snap.real_by_cat.get("cpu", ()))
            if req_sock:
                fb_cpus = [c for c in fb_cpus if c.socket == req_sock]
            elif "DDR3" in req_ddr:
                fb_cpus = [c for c in fb_cpus if (c.socket or "") in legacy_ddr3_set]
            else:
                fb_cpus = [c for c in fb_cpus if (c.socket or "") in modern_set]
            if request.home_power_watt <= 450:
                fb_cpus = [
                    c for c in fb_cpus
                    if (c.core_count or 4) <= 8
                    and PowerManager.get_effective_cpu_tdp(c) <= 65
                    and not _is_disallowed_high_power_or_k_cpu(c)
                ]
            fb_cpus.sort(key=lambda c: c.price or 0.0)
            selected_cpu = fb_cpus[0] if fb_cpus else None

        # Poin 15 (Revisi 3): Jika purpose == 'office' namun CPU yang terpilih tidak memiliki iGPU (Seri F),
        # realokasikan bobot anggaran agar GPU memiliki porsi resmi (16%) dan sisa komponen tidak Over Budget
        if purpose == "office" and selected_cpu and not cpu_has_igpu(selected_cpu):
            allocated_budgets = BudgetOptimizer.allocate_budget(
                request.max_budget,
                purpose,
                locked_prices=locked_prices,
                cpu_has_igpu_flag=False,
                home_power_watt=request.home_power_watt
            )

        # Tentukan Motherboard (Proteksi VRM Ketat untuk CPU TDP Efektif >= 95W / Seri K / X / i7 / i9 / Ryzen 7 / 9)
        is_enthusiast_cpu = _is_high_heat_no_box_cpu(selected_cpu)
        cpu_name_low = (selected_cpu.name or "").lower() if selected_cpu else ""
        sel_cpu_eff_tdp = PowerManager.get_effective_cpu_tdp(selected_cpu) if selected_cpu else 65
        is_high_tier_cpu = bool(
            selected_cpu and (
                sel_cpu_eff_tdp >= 95
                or is_enthusiast_cpu
                or (selected_cpu.price or 0) > 210
                or any(k in cpu_name_low for k in ["core i7", "core i9", "ultra 7", "ultra 9", "ryzen 7", "ryzen 9"])
            )
        )
        if locked_mobo:
            selected_mobo = locked_mobo
        else:
            mobo_filters: Dict[str, Any] = {
                "socket": selected_cpu.socket if selected_cpu else None,
                "needs_wifi": request.needs_wifi,
                "disallow_enthusiast_chipset": (purpose == "office" or not is_enthusiast_cpu),
                "require_mid_tier_chipset": is_high_tier_cpu,
                "case_type": locked_case.type if locked_case else None
            }
            if locked_ram and locked_ram.speed_type:
                mobo_filters["ddr_type"] = locked_ram.speed_type
            elif (
                purpose in ("gaming", "editing")
                and request.max_budget < 820.0
                and selected_cpu
                and (selected_cpu.socket or "").upper() == "LGA1700"
            ):
                mobo_filters["ddr_type"] = "DDR4"

            # Poin 21: Batasi harga Motherboard secara proporsional sesuai kelas CPU & soket
            wifi_allowance = 18.0 if request.needs_wifi else 0.0
            if selected_cpu and selected_cpu.price and (request.max_budget < 1200 or purpose == "office"):
                cpu_sock_up = (selected_cpu.socket or "").upper()
                if purpose == "office":
                    min_cap = (125.0 if cpu_sock_up in ("AM5", "LGA1851") else 95.0) + wifi_allowance
                    mobo_filters["max_price_cap"] = max(min_cap, float(selected_cpu.price) * 0.72 + wifi_allowance)
                elif is_high_tier_cpu:
                    min_cap = 160.0 + wifi_allowance
                    mobo_filters["max_price_cap"] = max(min_cap, float(selected_cpu.price) * 0.95 + wifi_allowance)
                elif cpu_sock_up in ("AM5", "LGA1851"):
                    min_cap = 145.0 + wifi_allowance
                    mobo_filters["max_price_cap"] = max(min_cap, float(selected_cpu.price) * 0.95 + wifi_allowance)
                else:
                    min_cap = 105.0 + wifi_allowance
                    mobo_filters["max_price_cap"] = max(min_cap, float(selected_cpu.price) * 0.95 + wifi_allowance)

            mobo_budget = allocated_budgets.get("motherboard", 110.0) + wifi_allowance
            selected_mobo = BudgetOptimizer.find_best_in_budget(
                "motherboard",
                mobo_budget,
                mobo_filters,
                db,
                purpose=purpose
            )
            if not selected_mobo and mobo_filters.get("ddr_type"):
                # Jika RAM terkunci bertabrakan generasi dengan soket CPU terkunci (misal AM5 + DDR4),
                # tetap pilihkan Motherboard sesuai soket CPU agar slot Motherboard tidak kosong (konflik dicatat di audit akhir)
                mobo_filters.pop("ddr_type", None)
                selected_mobo = BudgetOptimizer.find_best_in_budget(
                    "motherboard",
                    mobo_budget,
                    mobo_filters,
                    db,
                    purpose=purpose
                )

        if not selected_mobo and selected_cpu:
            fb_mobos = [
                m for m in snap.real_by_cat.get("motherboard", ())
                if m.socket == selected_cpu.socket
                and (not (locked_ram and locked_ram.speed_type) or m.ddr_type == locked_ram.speed_type)
                and (not (locked_case and locked_case.type) or BudgetOptimizer.passes_case_compatible_mobo(m.form_factor, locked_case.type))
            ]
            if not fb_mobos:
                fb_mobos = [
                    m for m in snap.real_by_cat.get("motherboard", ())
                    if m.socket == selected_cpu.socket
                ]
            fb_mobos.sort(key=lambda m: m.price or 0.0)
            if is_high_tier_cpu:
                fb_mid = [m for m in fb_mobos if BudgetOptimizer.passes_mid_tier_mobo(m.name)]
                selected_mobo = fb_mid[0] if fb_mid else None
            if not selected_mobo:
                selected_mobo = fb_mobos[0] if fb_mobos else None

        # ---------------------------------------------------------------------
        # Langkah 4: Seleksi RAM (Sesuai Dukungan DDR Motherboard & Batas MHz Chipset - Poin 7 Revisi 5)
        # ---------------------------------------------------------------------
        if locked_ram:
            selected_ram = locked_ram
        else:
            target_ddr = (selected_mobo.ddr_type if selected_mobo else "DDR4") or "DDR4"
            ram_budget = allocated_budgets.get("ram", 80.0)
            is_apu_build = bool(
                purpose == "office"
                or request.home_power_watt <= 450
                or (selected_cpu and re.search(r"ryzen.*\d{4}g\w*\b", (selected_cpu.name or "").lower()))
            )
            ram_filters = {
                "speed_type": target_ddr,
                "mobo_name": selected_mobo.name if selected_mobo else "",
                "mobo_socket": selected_mobo.socket if selected_mobo else "",
                "is_apu_build": is_apu_build,
                "min_total_gb": 32 if (purpose == "editing" or (purpose == "gaming" and request.max_budget >= 900 and target_ddr != "DDR3")) else 16
            }
            selected_ram = BudgetOptimizer.find_best_in_budget(
                "ram",
                ram_budget,
                ram_filters,
                db,
                purpose=purpose
            )

        if not selected_ram:
            target_ddr = (selected_mobo.ddr_type if selected_mobo else "DDR4") or "DDR4"
            fb_rams = [
                r for r in snap.real_by_cat.get("memory", ())
                if r.speed_type == target_ddr
                and (purpose != "office" or (r.total_gb or 0) <= 32)
            ]
            fb_rams.sort(key=lambda r: r.price or 0.0)
            selected_ram = fb_rams[0] if fb_rams else None

        # ---------------------------------------------------------------------
        # Langkah 5: Seleksi Kartu Grafis (GPU / VGA)
        # Poin 1: Jika selected_cpu tidak memiliki iGPU (Seri F / KF / Non-G),
        # maka sistem WAJIB menyertakan VGA eksternal apa pun tujuan rakitannya!
        # ---------------------------------------------------------------------
        selected_gpu = None
        base_system_tdp = 50
        cpu_tdp = PowerManager.get_effective_cpu_tdp(selected_cpu) if selected_cpu else 65
        has_igpu = cpu_has_igpu(selected_cpu)
        # Maksimum TDP sistem agar beban puncak (total_tdp * 1.25) <= power_ceiling & sesuai kapasitas aman PSU terkunci (Poin 6)
        max_safe_system_tdp = min(int(power_ceiling / 1.25), locked_psu_max_tdp)
        max_allowed_gpu_tdp = max(0, max_safe_system_tdp - cpu_tdp - base_system_tdp)

        # Poin 6.1 (Revisi 5): Pemasangan Seimbang (Era-Appropriate Pairing)
        # Jika CPU adalah 2-Core atau bersoket lawas (LGA1155, LGA1150, LGA1156, LGA775, FM2+, AM3+),
        # batasi pencarian VGA ke kelas Entry/Budget Gaming (maksimal $165 USD) agar tidak bottleneck ekstrem.
        legacy_ddr3_socks = {"LGA1155", "LGA1150", "LGA1156", "LGA775", "FM2+", "FM2", "AM3+", "AM3"}
        is_legacy_or_dual_core_cpu = bool(
            selected_cpu and (
                (selected_cpu.core_count or 4) <= 2
                or (selected_cpu.socket or "").upper().strip() in legacy_ddr3_socks
            )
        )
        locked_case_safe_gpu_len = (
            max(150.0, float(locked_case.max_gpu_length) - 10.0)
            if (locked_case and locked_case.max_gpu_length)
            else None
        )

        if locked_gpu:
            selected_gpu = locked_gpu
        elif not has_igpu:
            # Poin 1: CPU tanpa iGPU WAJIB dipasangkan dengan VGA eksternal agar layar menyala
            gpu_filters = {}
            gpu_brand = getattr(request, "preferred_gpu_brand", None)
            if gpu_brand and gpu_brand.lower() not in ["all", "bebas", ""]:
                gpu_filters["brand"] = gpu_brand
            elif request.preferred_brand and request.preferred_brand.lower() == "nvidia":
                gpu_filters["brand"] = "nvidia"

            if locked_case_safe_gpu_len:
                gpu_filters["max_length"] = locked_case_safe_gpu_len

            gpu_filters["max_tdp"] = max(75, max_allowed_gpu_tdp)
            gpu_filters["disallow_intel_arc"] = is_legacy_or_dual_core_cpu
            eff_gpu_budget = allocated_budgets.get("gpu", 0.0)
            if eff_gpu_budget <= 0:
                eff_gpu_budget = max(95.0, request.max_budget * 0.22)
            if is_legacy_or_dual_core_cpu:
                gpu_filters["strict_max_price"] = 165.0
                eff_gpu_budget = min(eff_gpu_budget, 165.0)

            selected_gpu = BudgetOptimizer.find_best_in_budget(
                "gpu",
                eff_gpu_budget,
                gpu_filters,
                db,
                purpose=purpose
            )
            if not selected_gpu:
                # Fallback mutlak agar tidak pernah None ketika CPU tanpa iGPU
                max_g_tdp = max(75, max_allowed_gpu_tdp)
                fb_gpus = [
                    g for g in snap.real_by_cat.get("video_card", ())
                    if PowerManager.get_effective_gpu_tdp(g) <= max_g_tdp
                    and (g.memory or 0) >= 2
                    and (not is_legacy_or_dual_core_cpu or ("arc" not in (g.chipset or "").lower() and "arc" not in (g.name or "").lower()))
                    and (not locked_case_safe_gpu_len or (g.length or 0.0) <= locked_case_safe_gpu_len)
                ]
                fb_gpus.sort(key=lambda g: g.price or 0.0)
                selected_gpu = fb_gpus[0] if fb_gpus else None
        elif request.home_power_watt <= 450:
            # Rumah 450VA menggunakan APU/iGPU demi keamanan lonjakan arus listrik
            selected_gpu = None
        elif purpose == "office" and has_igpu:
            selected_gpu = None
        else:
            gpu_filters = {}
            gpu_brand = getattr(request, "preferred_gpu_brand", None)
            if gpu_brand and gpu_brand.lower() not in ["all", "bebas", ""]:
                gpu_filters["brand"] = gpu_brand
            elif request.preferred_brand and request.preferred_brand.lower() == "nvidia":
                gpu_filters["brand"] = "nvidia"

            if locked_case_safe_gpu_len:
                gpu_filters["max_length"] = locked_case_safe_gpu_len

            gpu_filters["max_tdp"] = max(75, max_allowed_gpu_tdp)
            gpu_filters["disallow_intel_arc"] = is_legacy_or_dual_core_cpu
            eff_gpu_budget = allocated_budgets.get("gpu", 300.0)
            if is_legacy_or_dual_core_cpu:
                gpu_filters["strict_max_price"] = 165.0
                eff_gpu_budget = min(eff_gpu_budget, 165.0)

            selected_gpu = BudgetOptimizer.find_best_in_budget(
                "gpu",
                eff_gpu_budget,
                gpu_filters,
                db,
                purpose=purpose
            )

        # ---------------------------------------------------------------------
        # Poin 28: Aturan Pakar Pencegahan Bottleneck Ekstrem CPU & GPU
        # Jangan pasangkan GPU kelas atas (harga > $400 atau TDP >= 200W)
        # dengan CPU entry-level 4-core. Minimal wajib 6-Core.
        # ---------------------------------------------------------------------
        if (
            not locked_cpu
            and request.home_power_watt > 450
            and selected_cpu
            and selected_gpu
            and (selected_cpu.core_count or 4) < 6
            and ((selected_gpu.price or 0) > 380 or PowerManager.get_effective_gpu_tdp(selected_gpu) >= 200)
        ):
            max_up_price = max((selected_cpu.price or 100) + 85.0, request.max_budget * 0.28)
            pref_b = (request.preferred_brand or "").lower()
            better_cpus = [
                c for c in snap.real_by_cat.get("cpu", ())
                if c.socket == selected_cpu.socket
                and (c.core_count or 0) >= 6
                and (c.price or 0.0) <= max_up_price
                and not re.search(r"\b\d{4}g(?:e|t)?\b", (c.name or "").lower())
                and (pref_b != "amd" or "ryzen" in (c.name or "").lower())
                and (pref_b != "intel" or "core" in (c.name or "").lower())
            ]
            if better_cpus:
                better_cpus.sort(
                    key=lambda c: (BudgetOptimizer.get_cpu_arch_bonus(c), c.core_count or 6, -(c.price or 0)),
                    reverse=True
                )
                selected_cpu = better_cpus[0]
                cpu_tdp = PowerManager.get_effective_cpu_tdp(selected_cpu)

        # ---------------------------------------------------------------------
        # Langkah 6: Hitung Total TDP Sistem & Penyesuaian Daya Rumah
        # ---------------------------------------------------------------------
        gpu_tdp = PowerManager.get_effective_gpu_tdp(selected_gpu) if selected_gpu else 0
        total_system_tdp = cpu_tdp + gpu_tdp + base_system_tdp
        estimated_peak_load = int(round(total_system_tdp * 1.25))

        power_warning = None
        if estimated_peak_load > power_ceiling:
            power_warning = (
                f"Estimasi beban puncak sistem sebesar {estimated_peak_load}W melampaui batas aman daya rumah {power_ceiling}W. "
                f"Sistem menyesuaikan pilihan kartu grafis dan prosesor ke varian yang lebih hemat daya."
            )
            if not locked_gpu and selected_gpu:
                safer_gpu_tdp = max(75, max_safe_system_tdp - cpu_tdp - base_system_tdp)
                cur_g_price = selected_gpu.price or 300.0
                gpu_brand = (getattr(request, "preferred_gpu_brand", None) or "").lower()
                alt_gpus = [
                    g for g in snap.real_by_cat.get("video_card", ())
                    if (g.price or 0.0) <= cur_g_price
                    and PowerManager.get_effective_gpu_tdp(g) <= safer_gpu_tdp
                    and BudgetOptimizer.passes_modern_gpu(g, purpose, selected_gpu.price or 200.0)
                    and (not is_legacy_or_dual_core_cpu or ("arc" not in (g.chipset or "").lower() and "arc" not in (g.name or "").lower()))
                    and (not locked_case_safe_gpu_len or (g.length or 0.0) <= locked_case_safe_gpu_len)
                    and (gpu_brand != "nvidia" or "geforce" in (g.chipset or "").lower())
                    and (gpu_brand != "amd" or "radeon" in (g.chipset or "").lower())
                ]
                if alt_gpus:
                    alt_gpus.sort(key=BudgetOptimizer.get_gpu_tier_bonus, reverse=True)
                    selected_gpu = alt_gpus[0]
                    gpu_tdp = PowerManager.get_effective_gpu_tdp(selected_gpu)
                    total_system_tdp = cpu_tdp + gpu_tdp + base_system_tdp

        min_psu_watt = PowerManager.calculate_minimum_psu_wattage(total_system_tdp)
        recommended_psu_tier = PowerManager.get_recommended_psu_tier(total_system_tdp)

        # Pilih PSU (Poin 4: Wajib bersertifikasi 80+ Bronze/Gold/Platinum/Titanium;
        # pada listrik 450VA kunci maksimal 550W kecuali bila pengguna memaksa mengunci GPU berdaya tinggi)
        if locked_psu:
            selected_psu = locked_psu
        else:
            if request.home_power_watt <= 450 and min_psu_watt <= 550:
                psu_filters = {
                    "min_wattage": max(450, min_psu_watt),
                    "max_wattage": 550
                }
            else:
                psu_filters = {
                    "min_wattage": max(450, min_psu_watt),
                    "max_wattage": max(650, recommended_psu_tier + 150)
                }
            selected_psu = BudgetOptimizer.find_best_in_budget(
                "psu",
                allocated_budgets.get("psu", 65.0),
                psu_filters,
                db
            )

        if not selected_psu:
            fb_psus = [
                p for p in snap.real_by_cat.get("power_supply", ())
                if (p.wattage or 0) >= min_psu_watt
                and ((request.home_power_watt > 450 or min_psu_watt > 550) or (p.wattage or 0) <= 550)
                and BudgetOptimizer.passes_certified_psu(p)
                and BudgetOptimizer.passes_atx_psu(p, allow_sfx=False)
            ]
            fb_psus.sort(key=lambda p: (p.wattage or 0, p.price or 0.0))
            selected_psu = fb_psus[0] if fb_psus else None

        # ---------------------------------------------------------------------
        # Langkah 7: Seleksi Storage (Termasuk Dual-Drive untuk 'both') & Cooler
        # ---------------------------------------------------------------------
        secondary_storage: Optional[Storage] = None
        storage_needs_norm = (request.storage_needs or "both").lower().strip()

        if locked_storage:
            selected_storage = locked_storage
        else:
            storage_budget = allocated_budgets.get("storage", 75.0)
            # Kalibrasi Pakar Revisi 9: Untuk Gaming >= $1000 + 'both', utamakan SSD NVMe 2TB tunggal
            # agar game AAA modern bebas stutter tanpa HDD mekanik; selain itu bagi NVMe + Secondary Drive.
            if storage_needs_norm == "both" and purpose == "gaming" and request.max_budget >= 1000:
                nvme_2tb_budget = max(95.0, storage_budget * 1.25)
                selected_storage = BudgetOptimizer.find_best_in_budget(
                    "storage",
                    nvme_2tb_budget,
                    {"storage_needs": "large"},
                    db,
                    purpose=purpose
                )
                if not selected_storage or (selected_storage.capacity or 0) < 1500:
                    primary_budget = max(45.0, storage_budget * 0.60)
                    secondary_budget = max(35.0, storage_budget * 0.45)
                    selected_storage = BudgetOptimizer.find_best_in_budget(
                        "storage",
                        primary_budget,
                        {"storage_needs": "fast"},
                        db,
                        purpose=purpose
                    )
                    secondary_storage = BudgetOptimizer.find_secondary_storage(secondary_budget, db)
            elif storage_needs_norm == "both" and request.max_budget >= 700 and purpose != "office":
                primary_budget = max(45.0, storage_budget * 0.60)
                secondary_budget = max(35.0, storage_budget * 0.45)
                selected_storage = BudgetOptimizer.find_best_in_budget(
                    "storage",
                    primary_budget,
                    {"storage_needs": "fast"},
                    db,
                    purpose=purpose
                )
                secondary_storage = BudgetOptimizer.find_secondary_storage(secondary_budget, db)
            else:
                storage_filters = {"storage_needs": storage_needs_norm}
                selected_storage = BudgetOptimizer.find_best_in_budget(
                    "storage",
                    storage_budget,
                    storage_filters,
                    db,
                    purpose=purpose
                )

        if not selected_storage:
            fb_sts = [
                s for s in snap.real_by_cat.get("storage", ())
                if (s.type or "").upper() == "SSD" and BudgetOptimizer.passes_storage_cap(s, purpose)
            ]
            fb_sts.sort(key=lambda s: s.price or 0.0)
            selected_storage = fb_sts[0] if fb_sts else None

        # Poin 5 & Poin 19: Aturan Tanpa Cooler Ekstra untuk PC Office & CPU Hemat Daya
        use_stock_box_cooler = False
        is_high_heat_cpu = _is_high_heat_no_box_cpu(selected_cpu)
        if locked_cooler:
            selected_cooler = locked_cooler
        elif (purpose == "office" and not is_high_heat_cpu) or (cpu_tdp <= 65 and not is_high_heat_cpu and request.max_budget < 650):
            selected_cooler = None
            use_stock_box_cooler = True
        else:
            min_required_cooler_tdp = int(round(cpu_tdp * 1.3)) if is_high_heat_cpu else cpu_tdp
            cooler_filters: Dict[str, Any] = {
                "min_tdp": min_required_cooler_tdp,
                "cpu_socket": selected_cpu.socket if selected_cpu else None,
                "allow_any_type_fallback": bool(cpu_tdp >= 120 or is_high_heat_cpu)
            }
            if locked_case:
                cooler_filters["max_size"] = _get_case_max_radiator_size(locked_case)
            cooler_budget = allocated_budgets.get("cooler", 35.0)
            if cpu_tdp <= 65 and not is_high_heat_cpu and request.max_budget < 850:
                cooler_filters["cooler_type"] = "air"
                cooler_filters["max_price_cap"] = 22.0
                cooler_budget = min(cooler_budget, 20.0)
            elif cpu_tdp >= 120 and request.max_budget > 1200:
                # Izinkan Dual-Tower Air kelas atas (Peerless Assassin / AK620) maupun Liquid AIO 240/360
                cooler_filters["allow_any_type_fallback"] = True
                cooler_budget = max(cooler_budget, 42.0)
            elif is_high_heat_cpu:
                cooler_budget = max(cooler_budget, 38.0)
            else:
                cooler_filters["cooler_type"] = "air"

            selected_cooler = BudgetOptimizer.find_best_in_budget(
                "cooler",
                cooler_budget,
                cooler_filters,
                db
            )
            if not selected_cooler:
                case_rad_cap = _get_case_max_radiator_size(locked_case) if locked_case else None
                sock_req = selected_cpu.socket if selected_cpu else None
                fb_c_real = [
                    c for c in snap.real_by_cat.get("cpu_cooler", ())
                    if BudgetOptimizer.passes_cooler_socket(c, sock_req)
                    and (case_rad_cap is None or c.size is None or c.size <= case_rad_cap)
                ]
                tdp_ok = [c for c in fb_c_real if (c.tdp_rating or 0) >= min_required_cooler_tdp]
                if tdp_ok:
                    tdp_ok.sort(key=lambda c: c.price or 0.0)
                    selected_cooler = tdp_ok[0]
                elif fb_c_real:
                    fb_c_real.sort(key=lambda c: (-(c.tdp_rating or 0), c.price or 0.0))
                    selected_cooler = fb_c_real[0]
                else:
                    fb_c_all = [
                        c for c in snap.priced_by_cat.get("cpu_cooler", ())
                        if BudgetOptimizer.passes_cooler_socket(c, sock_req)
                        and (case_rad_cap is None or c.size is None or c.size <= case_rad_cap)
                    ]
                    fb_c_all.sort(key=lambda c: (-(c.tdp_rating or 0), c.price or 0.0))
                    selected_cooler = fb_c_all[0] if fb_c_all else None

        # ---------------------------------------------------------------------
        # Langkah 8: Seleksi Casing (Sesuai Form Factor Motherboard, Panjang GPU & Radiator AIO)
        # ---------------------------------------------------------------------
        if locked_case:
            selected_case = locked_case
        else:
            gpu_len = selected_gpu.length if selected_gpu and selected_gpu.length else 280.0
            case_filters: Dict[str, Any] = {
                "min_gpu_length": gpu_len,
                "mobo_form_factor": selected_mobo.form_factor if selected_mobo else "ATX",
                "system_tdp": total_system_tdp,
            }
            if selected_cooler and (selected_cooler.cooler_type or "").lower() == "liquid" and selected_cooler.size:
                case_filters["min_radiator_size"] = int(selected_cooler.size)
            selected_case = BudgetOptimizer.find_best_in_budget(
                "case",
                allocated_budgets.get("case", 55.0),
                case_filters,
                db
            )

        if not selected_case:
            priced_cases = list(snap.priced_by_cat.get("case", ()))
            priced_cases.sort(key=lambda c: c.price or 0.0)
            selected_case = priced_cases[0] if priced_cases else None

        # Periksa apakah butuh Wireless Card tambahan (gunakan kartu Wi-Fi modern PCIe Wi-Fi 6/5)
        selected_wifi_card = None
        if request.needs_wifi and selected_mobo and not selected_mobo.has_wifi:
            selected_wifi_card = BudgetOptimizer.find_best_wireless_card(db)

        # ---------------------------------------------------------------------
        # Langkah 9A: Penyesuaian Anggaran (Budget Downgrade Loop jika Over-Budget)
        # Poin 12: Komponen berstatus 'Sudah Punya' (owned_keys) memiliki harga efektif $0.0
        # ---------------------------------------------------------------------
        def comp_effective_price(comp: Any, key: str) -> float:
            if comp is None or key in owned_keys:
                return 0.0
            return float(comp.price or 0.0)

        def get_active_components_with_keys():
            return [
                (c, k) for c, k in [
                    (selected_cpu, "cpu"),
                    (selected_mobo, "motherboard"),
                    (selected_ram, "ram"),
                    (selected_gpu, "gpu"),
                    (selected_psu, "psu"),
                    (selected_storage, "storage"),
                    (secondary_storage, "storage"),
                    (selected_cooler, "cooler"),
                    (selected_case, "case"),
                    (selected_wifi_card, "wireless"),
                ]
                if c is not None
            ]

        def calculate_current_total():
            return sum(comp_effective_price(c, k) for c, k in get_active_components_with_keys())

        current_total = calculate_current_total()
        case_max_gpu_len = (
            locked_case_safe_gpu_len
            if locked_case_safe_gpu_len is not None
            else max(150.0, ((selected_case.max_gpu_length or 320.0) if selected_case else 320.0) - 10.0)
        )

        downgrade_attempts = 0
        while current_total > request.max_budget and downgrade_attempts < 6:
            downgrade_attempts += 1

            # Langkah 1 Smart Downgrade: Lepas secondary_storage terlebih dahulu (cukup SSD NVMe utama)
            if secondary_storage is not None:
                secondary_storage = None
                current_total = calculate_current_total()
                if current_total <= request.max_budget:
                    break

            excess = current_total - request.max_budget

            # Langkah 2 Smart Downgrade: Jika RAM > 32GB (mis. 64GB), turunkan ke 32GB terlebih dahulu
            # (jangan pernah turunkan di bawah 16GB untuk Gaming/Editing kecuali anggaran mikro < $280)
            if current_total > request.max_budget and not locked_ram and selected_ram and (selected_ram.total_gb or 16) > 32:
                target_ddr = (selected_mobo.ddr_type if selected_mobo else selected_ram.speed_type) or "DDR4"
                max_r32_price = (selected_ram.price or 120.0) - 2.0
                ram32_candidates = [
                    r for r in snap.real_by_cat.get("memory", ())
                    if r.speed_type == target_ddr
                    and (r.total_gb or 0) == 32
                    and (r.price or 0.0) < max_r32_price
                ]
                if ram32_candidates:
                    ram32_candidates.sort(
                        key=lambda r: (
                            1 if (r.modules_count or 1) == 2 else 0,
                            -(r.price or 0.0) if excess > 35.0 else (r.price or 0.0)
                        ),
                        reverse=True
                    )
                    selected_ram = ram32_candidates[0]
                    current_total = calculate_current_total()
                    excess = current_total - request.max_budget
                    if current_total <= request.max_budget:
                        break

            # Langkah 3 Smart Downgrade: Pangkas Casing / RAM / Motherboard / Storage / PSU yang melebihi alokasinya
            # (berlaku baik saat excess <= 35 maupun excess > 35 sebelum memangkas GPU/CPU inti)
            can_downgrade_gpu = bool(not locked_gpu and selected_gpu and (selected_gpu.price or 0) > (45 if purpose == "office" else 95))
            can_downgrade_cpu = bool(not locked_cpu and selected_cpu and (selected_cpu.price or 0) > 68)
            non_core_over_alloc = any([
                bool(not locked_case and selected_case and (selected_case.price or 0) > max(38.0, allocated_budgets.get("case", 45.0))),
                bool(not locked_ram and selected_ram and (selected_ram.price or 0) > max(28.0, allocated_budgets.get("ram", 55.0))),
                bool(not locked_mobo and selected_mobo and (selected_mobo.price or 0) > max(62.0, allocated_budgets.get("motherboard", 85.0))),
                bool(not locked_storage and selected_storage and (selected_storage.price or 0) > max(35.0, allocated_budgets.get("storage", 60.0))),
                bool(not locked_psu and selected_psu and (selected_psu.price or 0) > max(44.0, allocated_budgets.get("psu", 60.0))),
            ])

            if excess <= 35.0 or non_core_over_alloc or (not can_downgrade_gpu and not can_downgrade_cpu):
                trimmed_non_core = False
                if not locked_case and selected_case and (selected_case.price or 0) > 35.0:
                    gpu_len_req = ((selected_gpu.length or 240.0) + 10.0) if selected_gpu else 220.0
                    max_c_price = (selected_case.price or 60.0) - 2.0
                    mobo_ff = (selected_mobo.form_factor or "").lower().strip() if selected_mobo else ""
                    rad_req = (
                        int(selected_cooler.size)
                        if (selected_cooler and (selected_cooler.cooler_type or "").lower() == "liquid" and selected_cooler.size)
                        else 0
                    )
                    case_cands = []
                    for c in snap.real_by_cat.get("case", ()):
                        if (c.price or 0.0) >= max_c_price or (c.max_gpu_length or 0.0) < gpu_len_req:
                            continue
                        ct = (c.type or "").lower()
                        if mobo_ff:
                            if ("eatx" in mobo_ff or "e-atx" in mobo_ff) and "full tower" not in ct:
                                continue
                            elif mobo_ff == "atx" and ("atx" not in ct or "micro" in ct or "mini" in ct):
                                continue
                            elif "micro" in mobo_ff and ("mini-itx" in ct or "mini itx" in ct):
                                continue
                        if rad_req >= 360 and any(bad in ct for bad in ("mini tower", "microatx mini", "mini itx", "mini-itx", "htpc")):
                            continue
                        elif rad_req >= 280 and any(bad in ct for bad in ("mini itx", "mini-itx", "htpc")):
                            continue
                        case_cands.append(c)
                    if total_system_tdp >= 175:
                        airflow_cases = [c for c in case_cands if not BudgetOptimizer.is_solid_front_oven_case(c.name)]
                        if airflow_cases:
                            case_cands = airflow_cases
                    cheaper_case = None
                    if case_cands:
                        case_cands.sort(key=lambda c: c.price or 0.0, reverse=(excess <= 35.0))
                        cheaper_case = case_cands[0]
                    if cheaper_case:
                        selected_case = cheaper_case
                        case_max_gpu_len = max(150.0, (selected_case.max_gpu_length or 320.0) - 10.0)
                        current_total = calculate_current_total()
                        excess = current_total - request.max_budget
                        trimmed_non_core = True

                if current_total > request.max_budget and not locked_ram and selected_ram and (selected_ram.price or 0) > 12.0:
                    target_ddr = (selected_mobo.ddr_type if selected_mobo else "DDR4") or "DDR4"
                    min_gb = 8 if ((purpose in ["gaming", "editing"] and request.max_budget < 280.0) or (is_legacy_or_dual_core_cpu and request.max_budget < 280.0)) else 16
                    max_r_price = (selected_ram.price or 60.0) - 2.0
                    ram_cands = [
                        r for r in snap.real_by_cat.get("memory", ())
                        if r.speed_type == target_ddr
                        and (r.total_gb or 0) >= min_gb
                        and (r.price or 0.0) < max_r_price
                        and (target_ddr != "DDR4" or (r.speed_mhz or 0) >= 2666)
                        and (purpose != "office" or (r.total_gb or 0) <= 32)
                    ]
                    cheaper_ram = None
                    if ram_cands:
                        ram_cands.sort(
                            key=lambda r: (
                                1 if (r.modules_count or 1) == 2 else 0,
                                1 if ((target_ddr == "DDR4" and (r.speed_mhz or 0) >= 3200) or (target_ddr == "DDR5" and (r.speed_mhz or 0) >= 5600)) else 0,
                                (r.price or 0.0) if excess <= 35.0 else -(r.price or 0.0),
                            ),
                            reverse=True
                        )
                        cheaper_ram = ram_cands[0]
                    if cheaper_ram:
                        selected_ram = cheaper_ram
                        current_total = calculate_current_total()
                        excess = current_total - request.max_budget
                        trimmed_non_core = True

                if current_total > request.max_budget and not locked_mobo and selected_mobo and (selected_mobo.price or 0) > 52.0:
                    req_sock = selected_cpu.socket if selected_cpu else None
                    req_ddr = selected_ram.speed_type if selected_ram else "DDR4"
                    max_m_price = (selected_mobo.price or 100.0) - 3.0
                    case_ct = (locked_case or selected_case).type if (locked_case or selected_case) else None
                    need_mid = bool(
                        selected_cpu and (
                            PowerManager.get_effective_cpu_tdp(selected_cpu) >= 95
                            or _is_high_heat_no_box_cpu(selected_cpu)
                            or (selected_cpu.price or 0) > 210
                            or any(k in (selected_cpu.name or "").lower() for k in ["core i7", "core i9", "ultra 7", "ultra 9", "ryzen 7", "ryzen 9"])
                        )
                    )
                    no_enthusiast = purpose == "office" or not _is_high_heat_no_box_cpu(selected_cpu)
                    mobo_cands = [
                        m for m in snap.real_by_cat.get("motherboard", ())
                        if m.socket == req_sock
                        and m.ddr_type == req_ddr
                        and (m.price or 0.0) < max_m_price
                        and BudgetOptimizer.passes_case_compatible_mobo(m.form_factor, case_ct)
                        and (not no_enthusiast or BudgetOptimizer.passes_non_enthusiast_mobo(m.name))
                        and (not need_mid or BudgetOptimizer.passes_mid_tier_mobo(m.name))
                        and (not request.needs_wifi or bool(m.has_wifi))
                    ]
                    cheaper_mobo = None
                    if mobo_cands:
                        mobo_cands.sort(key=lambda m: m.price or 0.0, reverse=(excess <= 35.0))
                        cheaper_mobo = mobo_cands[0]
                    if cheaper_mobo:
                        selected_mobo = cheaper_mobo
                        current_total = calculate_current_total()
                        excess = current_total - request.max_budget
                        trimmed_non_core = True

                if current_total > request.max_budget and not locked_storage and selected_storage and (selected_storage.price or 0) > 22.0:
                    min_ssd_cap = 240 if request.max_budget < 280.0 else 500
                    max_s_price = (selected_storage.price or 55.0) - 2.0
                    st_cands = [
                        s for s in snap.real_by_cat.get("storage", ())
                        if (s.type or "").upper() == "SSD"
                        and (s.capacity or 0) >= min_ssd_cap
                        and (s.price or 0.0) < max_s_price
                        and BudgetOptimizer.passes_storage_cap(s, purpose)
                    ]
                    pcie_st = [s for s in st_cands if "pcie" in (s.interface or "").lower()]
                    cheaper_st = None
                    if pcie_st:
                        pcie_st.sort(key=lambda s: s.price or 0.0)
                        cheaper_st = pcie_st[0]
                    elif st_cands:
                        st_cands.sort(key=lambda s: s.price or 0.0)
                        cheaper_st = st_cands[0]
                    if cheaper_st:
                        selected_storage = cheaper_st
                        current_total = calculate_current_total()
                        excess = current_total - request.max_budget
                        trimmed_non_core = True

                if current_total > request.max_budget and not locked_psu and selected_psu and (selected_psu.price or 0) > 40.0:
                    cur_req_tdp = (PowerManager.get_effective_cpu_tdp(selected_cpu) if selected_cpu else 65) + (PowerManager.get_effective_gpu_tdp(selected_gpu) if selected_gpu else 0) + base_system_tdp
                    min_req_psu_w = max(450, PowerManager.calculate_minimum_psu_wattage(cur_req_tdp))
                    max_psu_w = 550 if (request.home_power_watt <= 900 and min_req_psu_w <= 550) else 1000
                    max_p_price = (selected_psu.price or 65.0) - 2.0
                    psu_cands = [
                        p for p in snap.real_by_cat.get("power_supply", ())
                        if min_req_psu_w <= (p.wattage or 0) <= max_psu_w
                        and (p.price or 0.0) < max_p_price
                        and BudgetOptimizer.passes_certified_psu(p)
                        and BudgetOptimizer.passes_atx_psu(p, allow_sfx=False)
                    ]
                    psu_cands.sort(key=lambda p: p.price or 0.0)
                    psu_cands = psu_cands[:20]
                    cheaper_psu = None
                    if psu_cands:
                        psu_cands.sort(
                            key=lambda p: (
                                (20.0 if is_popular_id_market_component("psu", p.name) else 0.0)
                                + (10.0 if "gold" in (p.efficiency or "").lower() else 0.0)
                                - ((p.price or 0.0) * 0.6)
                            ),
                            reverse=True
                        )
                        cheaper_psu = psu_cands[0]
                    if cheaper_psu:
                        selected_psu = cheaper_psu
                        current_total = calculate_current_total()
                        excess = current_total - request.max_budget
                        trimmed_non_core = True

                if current_total <= request.max_budget:
                    break

            # Langkah 4 Smart Downgrade: Turunkan GPU (Prioritas 1) atau CPU (Prioritas 2)
            min_gpu_floor = 45.0 if purpose == "office" else (62.0 if is_legacy_or_dual_core_cpu else 85.0)
            if not locked_gpu and selected_gpu and (selected_gpu.price or 0) > min_gpu_floor:
                target_gpu_price = max(min_gpu_floor - 5.0, (selected_gpu.price or 250.0) - max(excess, (selected_gpu.price or 250.0) * 0.15))
                cur_cpu_tdp = PowerManager.get_effective_cpu_tdp(selected_cpu) if selected_cpu else 65
                allowed_tdp = max(75, max_safe_system_tdp - cur_cpu_tdp - base_system_tdp)
                gpu_brand = (getattr(request, "preferred_gpu_brand", None) or "").lower()

                candidates_gpu = [
                    g for g in snap.real_by_cat.get("video_card", ())
                    if (g.price or 0.0) <= target_gpu_price
                    and (g.length or 0.0) <= case_max_gpu_len
                    and PowerManager.get_effective_gpu_tdp(g) <= allowed_tdp
                    and BudgetOptimizer.passes_modern_gpu(g, purpose, target_gpu_price)
                    and (not is_legacy_or_dual_core_cpu or ("arc" not in (g.chipset or "").lower() and "arc" not in (g.name or "").lower()))
                    and (gpu_brand != "nvidia" or "geforce" in (g.chipset or "").lower())
                    and (gpu_brand != "amd" or "radeon" in (g.chipset or "").lower())
                ]
                if not candidates_gpu:
                    cur_g_price_lim = (selected_gpu.price or 150.0) - 5.0
                    step_gpus = [
                        g for g in snap.real_by_cat.get("video_card", ())
                        if (g.price or 0.0) < cur_g_price_lim
                        and (g.length or 0.0) <= case_max_gpu_len
                        and PowerManager.get_effective_gpu_tdp(g) <= allowed_tdp
                        and BudgetOptimizer.passes_modern_gpu(g, purpose, target_gpu_price)
                        and (not is_legacy_or_dual_core_cpu or ("arc" not in (g.chipset or "").lower() and "arc" not in (g.name or "").lower()))
                        and (gpu_brand != "nvidia" or "geforce" in (g.chipset or "").lower())
                        and (gpu_brand != "amd" or "radeon" in (g.chipset or "").lower())
                    ]
                    step_gpus.sort(key=lambda g: g.price or 0.0)
                    candidates_gpu = step_gpus[:5]

                if candidates_gpu:
                    def _gpu_down_score(g: VideoCard) -> float:
                        g_txt = f"{g.chipset or ''} {g.name or ''}".lower()
                        c_bon = 20.0 if (purpose == "editing" and not gpu_brand and "rtx" in g_txt) else 0.0
                        arc_pen = -20.0 if re.search(r"\barc\s+a\d{3}", g_txt) else 0.0
                        return BudgetOptimizer.get_gpu_tier_bonus(g) + c_bon + arc_pen + ((g.memory or 4) * 1.5)
                    candidates_gpu.sort(key=_gpu_down_score, reverse=True)
                    selected_gpu = candidates_gpu[0]
                    current_total = calculate_current_total()
                    continue

            # Prioritas 2: Turunkan CPU ke varian lebih terjangkau dengan socket sama (utamakan seri -F / non-G bila ada VGA)
            if not locked_cpu and selected_cpu and (selected_cpu.price or 0) > 68:
                target_cpu_price = max(55.0, (selected_cpu.price or 150.0) - max(excess, (selected_cpu.price or 150.0) * 0.15))
                min_req_cores = 6 if (selected_gpu and ((selected_gpu.price or 0) > 380 or PowerManager.get_effective_gpu_tdp(selected_gpu) >= 200)) else 4
                mobo_is_entry = _is_entry_level_vrm_mobo(selected_mobo)
                candidates_cpu = [
                    c for c in snap.real_by_cat.get("cpu", ())
                    if c.socket == selected_cpu.socket
                    and (c.core_count or 0) >= min_req_cores
                    and (c.price or 0.0) <= target_cpu_price
                    and (selected_gpu is not None or cpu_has_igpu(c))
                    and not any(bad in (c.name or "").lower() for bad in ["celeron", "pentium", "a10-", "a8-", "a6-", "athlon x4"])
                    and (not mobo_is_entry or (PowerManager.get_effective_cpu_tdp(c) <= 65 and not _is_disallowed_high_power_or_k_cpu(c)))
                    and (
                        request.home_power_watt > 450
                        or (
                            PowerManager.get_effective_cpu_tdp(c) <= 65
                            and (c.core_count or 4) <= 8
                            and not _is_disallowed_high_power_or_k_cpu(c)
                        )
                    )
                ]
                if candidates_cpu:
                    def _cpu_down_key(c: CPU):
                        cn = (c.name or "").lower()
                        is_g = "ryzen" in cn and bool(re.search(r"\b\d{4}g(?:e|t)?\b", cn))
                        non_igpu_val = 12.0 if (selected_gpu is not None and not is_g and not cpu_has_igpu(c)) else (-18.0 if (selected_gpu is not None and is_g) else 0.0)
                        return (
                            BudgetOptimizer.get_cpu_arch_bonus(c) + non_igpu_val,
                            c.core_count or 4,
                            c.boost_clock or 3.5,
                        )
                    candidates_cpu.sort(key=_cpu_down_key, reverse=True)
                    selected_cpu = candidates_cpu[0]
                    current_total = calculate_current_total()
                    continue

            break

        # ---------------------------------------------------------------------
        # Langkah 9B: Budget Upgrade Loop jika Sisa Anggaran > $35 (Poin 21, 4, 5 Revisi 8)
        # ---------------------------------------------------------------------
        upgrade_attempts = 0
        psu_max_watt = (selected_psu.wattage or 550) if selected_psu else 550
        max_tdp_by_psu = int(psu_max_watt / 1.30)
        effective_max_system_tdp = min(max_safe_system_tdp, max_tdp_by_psu)
        is_entry_vrm_mobo = _is_entry_level_vrm_mobo(selected_mobo)

        while (request.max_budget - current_total) > 35.0 and upgrade_attempts < 2:
            upgrade_attempts += 1
            remaining_slack = request.max_budget - current_total
            upgraded = False

            # Coba upgrade GPU terlebih dahulu (untuk Gaming / Editing pada listrik > 450VA)
            if not locked_gpu and selected_gpu and purpose in ["gaming", "editing"] and request.home_power_watt > 450:
                def _eff_gpu_rank(g_obj: VideoCard) -> float:
                    gt = f"{g_obj.chipset or ''} {g_obj.name or ''}".lower()
                    gp_brand = (getattr(request, "preferred_gpu_brand", None) or "").lower()
                    c_bon = 22.0 if (purpose == "editing" and not gp_brand and "rtx" in gt) else 0.0
                    arc_pen = -22.0 if re.search(r"\barc\s+a\d{3}", gt) else 0.0
                    vw = 1.6 if purpose == "editing" else 0.5
                    return BudgetOptimizer.get_gpu_tier_bonus(g_obj) + c_bon + arc_pen + ((g_obj.memory or 8) * vw)

                cur_rank = _eff_gpu_rank(selected_gpu)
                cur_cpu_tdp = PowerManager.get_effective_cpu_tdp(selected_cpu) if selected_cpu else 65
                allowed_gpu_tdp = max(75, effective_max_system_tdp - cur_cpu_tdp - base_system_tdp)
                max_new_gpu_price = (selected_gpu.price or 0.0) + remaining_slack
                if is_legacy_or_dual_core_cpu:
                    max_new_gpu_price = min(max_new_gpu_price, 165.0)

                cur_g_price = selected_gpu.price or 0.0
                gpu_brand = (getattr(request, "preferred_gpu_brand", None) or "").lower()
                better_gpus = [
                    g for g in snap.real_by_cat.get("video_card", ())
                    if cur_g_price < (g.price or 0.0) <= max_new_gpu_price
                    and (g.length or 0.0) <= case_max_gpu_len
                    and PowerManager.get_effective_gpu_tdp(g) <= allowed_gpu_tdp
                    and BudgetOptimizer.passes_modern_gpu(g, purpose, max_new_gpu_price)
                    and (not is_legacy_or_dual_core_cpu or ("arc" not in (g.chipset or "").lower() and "arc" not in (g.name or "").lower()))
                    and (gpu_brand != "nvidia" or "geforce" in (g.chipset or "").lower())
                    and (gpu_brand != "amd" or "radeon" in (g.chipset or "").lower())
                    and _eff_gpu_rank(g) > cur_rank + 2.0
                ]
                if better_gpus:
                    better_gpus.sort(
                        key=lambda g: (_eff_gpu_rank(g), -(g.price or 0)),
                        reverse=True
                    )
                    candidate_gpu = better_gpus[0]
                    if (selected_cpu.core_count or 4) >= 6 or ((candidate_gpu.price or 0) <= 380 and PowerManager.get_effective_gpu_tdp(candidate_gpu) < 200):
                        selected_gpu = candidate_gpu
                        current_total = calculate_current_total()
                        upgraded = True

            # Coba upgrade CPU jika masih ada sisa anggaran > $35 (kecuali Office APU yang sudah modern >= 6-core agar tidak mubazir)
            remaining_slack = request.max_budget - current_total
            office_already_optimal = bool(purpose == "office" and selected_cpu and (selected_cpu.core_count or 4) >= 6 and BudgetOptimizer.get_cpu_arch_bonus(selected_cpu) >= 28.0)
            if not locked_cpu and selected_cpu and remaining_slack > 35.0 and not office_already_optimal:
                cur_arch = BudgetOptimizer.get_cpu_arch_bonus(selected_cpu)
                cur_cores = selected_cpu.core_count or 4
                cur_clock = selected_cpu.boost_clock or selected_cpu.core_clock or 3.5
                cur_gpu_tdp = PowerManager.get_effective_gpu_tdp(selected_gpu) if selected_gpu else 0
                allowed_cpu_tdp = min(
                    (selected_cooler.tdp_rating or 150) if selected_cooler else 150,
                    max(65, effective_max_system_tdp - cur_gpu_tdp - base_system_tdp)
                )
                if request.home_power_watt <= 450 or purpose == "office" or is_entry_vrm_mobo:
                    allowed_cpu_tdp = min(allowed_cpu_tdp, 65)
                max_new_cpu_price = (selected_cpu.price or 0.0) + remaining_slack
                cur_c_price = selected_cpu.price or 0.0
                cur_is_ryzen_g = "ryzen" in (selected_cpu.name or "").lower() and any(
                    gt in (selected_cpu.name or "").lower() for gt in ["8700g", "8600g", "8500g", "5700g", "5600g", "5600gt", "4600g"]
                )
                better_cpus = []
                for c in snap.real_by_cat.get("cpu", ()):
                    if (
                        c.socket != selected_cpu.socket
                        or (c.price or 0.0) <= cur_c_price
                        or (c.price or 0.0) > max_new_cpu_price
                        or (c.tdp or 0) > allowed_cpu_tdp
                    ):
                        continue
                    c_eff_tdp = PowerManager.get_effective_cpu_tdp(c)
                    if c_eff_tdp > allowed_cpu_tdp:
                        continue
                    if (request.home_power_watt <= 450 or is_entry_vrm_mobo) and (_is_disallowed_high_power_or_k_cpu(c) or c_eff_tdp >= 95):
                        continue
                    if request.home_power_watt <= 450 and (c.core_count or 4) > 8:
                        continue
                    c_low = (c.name or "").lower()
                    # Jangan pernah meng-upgrade ke APU Ryzen seri G apabila sudah ada VGA diskrit!
                    if selected_gpu is not None and "ryzen" in c_low and re.search(r"\b\d{4}g(?:e|t)?\b", c_low):
                        continue
                    cand_needs_cooler = _is_high_heat_no_box_cpu(c) or c_eff_tdp >= 105
                    if cand_needs_cooler and selected_cooler is None and not locked_cooler:
                        if ((c.price or 0.0) - cur_c_price) > (remaining_slack - 38.0):
                            continue
                    if not (selected_gpu is not None or cpu_has_igpu(c)):
                        continue
                    if (selected_gpu is None and cur_is_ryzen_g) and not any(
                        gt in c_low for gt in ["8700g", "8600g", "8500g", "5700g", "5600g", "5600gt"]
                    ):
                        continue
                    if purpose == "gaming" and BudgetOptimizer.get_cpu_arch_bonus(c) < cur_arch:
                        continue
                    # Untuk Gaming, jangan mengganti 8-core X3D single-CCD (7800X3D / 9800X3D) ke 12/16-core dual-CCD yang lebih mahal
                    if purpose == "gaming" and any(x in (selected_cpu.name or "").lower() for x in ["9800x3d", "7800x3d"]) and "9800x3d" not in c_low:
                        continue
                    # Pada anggaran < $1150, hindari mengganti CPU seri -F ke varian non-F kembarnya yang cuma menambah iGPU
                    if (
                        selected_gpu is not None
                        and request.max_budget < 1150.0
                        and (c.core_count or 4) == cur_cores
                        and BudgetOptimizer.get_cpu_arch_bonus(c) == cur_arch
                        and abs((c.boost_clock or 0) - cur_clock) <= 0.15
                    ):
                        continue
                    if (
                        BudgetOptimizer.get_cpu_arch_bonus(c) > cur_arch
                        or (c.core_count or 4) > cur_cores
                        or ((c.core_count or 4) == cur_cores and (c.boost_clock or 0) > cur_clock + 0.2)
                    ):
                        better_cpus.append(c)

                if better_cpus:
                    def _cpu_up_key(c: CPU):
                        cn = (c.name or "").lower()
                        qs_bonus = (
                            6.0
                            if (
                                purpose == "editing"
                                and request.max_budget >= 1200.0
                                and ("intel" in cn or "lga" in (c.socket or "").lower())
                                and cpu_has_igpu(c)
                            )
                            else 0.0
                        )
                        val_f_bonus = 8.0 if (selected_gpu is not None and not cpu_has_igpu(c)) else 0.0
                        return (
                            BudgetOptimizer.get_cpu_arch_bonus(c) + qs_bonus + val_f_bonus,
                            c.core_count or 6,
                            c.boost_clock or 4.0,
                            -(c.price or 0),
                        )
                    better_cpus.sort(key=_cpu_up_key, reverse=True)
                    selected_cpu = better_cpus[0]
                    current_total = calculate_current_total()
                    upgraded = True

            if not upgraded:
                break

        # Upgrade RAM jika masih rendah (< 16GB untuk semua tujuan, atau < 32GB untuk Editing) & ada sisa anggaran
        remaining_slack = request.max_budget - current_total
        if not locked_ram and selected_ram and remaining_slack > 25.0:
            cur_ram_gb = selected_ram.total_gb or 8
            target_up_gb = None
            if cur_ram_gb < 16:
                target_up_gb = 16
            elif purpose == "editing" and cur_ram_gb < 32 and remaining_slack > 45.0:
                target_up_gb = 32

            if target_up_gb:
                ram_ddr = (selected_mobo.ddr_type if selected_mobo else selected_ram.speed_type) or "DDR4"
                if ram_ddr != "DDR3" or target_up_gb <= 16:
                    max_new_ram_price = (selected_ram.price or 0.0) + remaining_slack
                    up_rams = [
                        r for r in snap.real_by_cat.get("memory", ())
                        if r.speed_type == ram_ddr
                        and (r.total_gb or 0) == target_up_gb
                        and (r.price or 0.0) <= max_new_ram_price
                        and (ram_ddr != "DDR4" or (r.speed_mhz or 0) >= 2666)
                        and (purpose != "office" or (r.total_gb or 0) <= 32)
                    ]
                    if up_rams:
                        up_rams.sort(
                            key=lambda r: (
                                1 if (r.modules_count or 1) == 2 else 0,
                                1 if (ram_ddr == "DDR4" and 3200 <= (r.speed_mhz or 0) <= 3600) else 0,
                                min(r.speed_mhz or 3200, 6400),
                                -(r.price or 0.0),
                            ),
                            reverse=True
                        )
                        selected_ram = up_rams[0]
                        current_total = calculate_current_total()

        # ---------------------------------------------------------------------
        # Task 6 (Revisi 6) & Poin 2 (Revisi 7) & Poin 5 (Revisi 8):
        # Evaluasi Ulang CPU Cooler Setelah Budget Upgrade Loop (menyesuaikan kapasitas radiator Casing)
        # ---------------------------------------------------------------------
        final_cpu_tdp_check = PowerManager.get_effective_cpu_tdp(selected_cpu) if selected_cpu else 65
        is_upgraded_high_heat = _is_high_heat_no_box_cpu(selected_cpu) or final_cpu_tdp_check >= 105
        need_aftermarket_cooler = (
            selected_cpu is not None
            and (is_upgraded_high_heat or final_cpu_tdp_check > 65)
        )
        case_max_rad = _get_case_max_radiator_size(selected_case)
        if not locked_cooler and need_aftermarket_cooler:
            min_req_cooler_tdp = int(round(final_cpu_tdp_check * 1.3)) if is_upgraded_high_heat else final_cpu_tdp_check
            min_accept_tdp = min_req_cooler_tdp if is_upgraded_high_heat else final_cpu_tdp_check
            if selected_cooler is None or (selected_cooler.tdp_rating or 0) < min_accept_tdp:
                use_stock_box_cooler = False
                up_cooler_budget = max(35.0 if is_upgraded_high_heat else 28.0, allocated_budgets.get("cooler", 35.0))
                cooler_pick = BudgetOptimizer.find_best_in_budget(
                    "cooler",
                    up_cooler_budget,
                    {
                        "min_tdp": min_req_cooler_tdp,
                        "cooler_type": "air",
                        "max_size": case_max_rad,
                        "allow_any_type_fallback": bool(final_cpu_tdp_check >= 120 or is_upgraded_high_heat),
                        "cpu_socket": selected_cpu.socket if selected_cpu else None
                    },
                    db
                )
                if (
                    (not cooler_pick or (cooler_pick.tdp_rating or 0) < min_req_cooler_tdp)
                    and (final_cpu_tdp_check >= 120 or is_upgraded_high_heat)
                ):
                    any_type_pick = BudgetOptimizer.find_best_in_budget(
                        "cooler",
                        up_cooler_budget,
                        {
                            "min_tdp": min_req_cooler_tdp,
                            "max_size": case_max_rad,
                            "cpu_socket": selected_cpu.socket if selected_cpu else None
                        },
                        db
                    )
                    if any_type_pick and (cooler_pick is None or (any_type_pick.tdp_rating or 0) >= (cooler_pick.tdp_rating or 0)):
                        cooler_pick = any_type_pick
                if not cooler_pick:
                    sock_req = selected_cpu.socket if selected_cpu else None
                    fb_up_real = [
                        c for c in snap.real_by_cat.get("cpu_cooler", ())
                        if BudgetOptimizer.passes_cooler_socket(c, sock_req)
                        and (c.size is None or c.size <= case_max_rad)
                    ]
                    tdp_ok = [c for c in fb_up_real if (c.tdp_rating or 0) >= min_req_cooler_tdp]
                    if tdp_ok:
                        tdp_ok.sort(key=lambda c: c.price or 0.0)
                        cooler_pick = tdp_ok[0]
                    elif fb_up_real:
                        fb_up_real.sort(key=lambda c: (-(c.tdp_rating or 0), c.price or 0.0))
                        cooler_pick = fb_up_real[0]
                    else:
                        fb_up_all = [
                            c for c in snap.priced_by_cat.get("cpu_cooler", ())
                            if BudgetOptimizer.passes_cooler_socket(c, sock_req)
                            and (c.size is None or c.size <= case_max_rad)
                        ]
                        fb_up_all.sort(key=lambda c: (-(c.tdp_rating or 0), c.price or 0.0))
                        cooler_pick = fb_up_all[0] if fb_up_all else None
                if cooler_pick:
                    selected_cooler = cooler_pick
                    current_total = calculate_current_total()

        # Sinkronisasi akhir ukuran radiator liquid cooler vs Casing
        if selected_cooler and selected_case and not locked_case:
            ok_rad, _ = CompatibilityEngine.check_cooler_case(selected_cooler, selected_case)
            if not ok_rad and selected_cooler.size:
                alt_case = BudgetOptimizer.find_best_in_budget(
                    "case",
                    max(float(selected_case.price or 55.0), allocated_budgets.get("case", 55.0)),
                    {
                        "min_gpu_length": selected_gpu.length if selected_gpu and selected_gpu.length else 280.0,
                        "mobo_form_factor": selected_mobo.form_factor if selected_mobo else "ATX",
                        "min_radiator_size": int(selected_cooler.size),
                    },
                    db
                )
                if alt_case:
                    selected_case = alt_case
                    current_total = calculate_current_total()

        # ---------------------------------------------------------------------
        # Hitung Ulang Total Harga, TDP, dan Validasi PSU Akhir (Poin 24)
        # ---------------------------------------------------------------------
        final_total_price = round(calculate_current_total(), 2)
        final_cpu_tdp = PowerManager.get_effective_cpu_tdp(selected_cpu) if selected_cpu else 65
        final_gpu_tdp = PowerManager.get_effective_gpu_tdp(selected_gpu) if selected_gpu else 0
        final_total_tdp = final_cpu_tdp + final_gpu_tdp + base_system_tdp

        min_psu_watt = PowerManager.calculate_minimum_psu_wattage(final_total_tdp)
        recommended_psu_tier = PowerManager.get_recommended_psu_tier(final_total_tdp)

        # Jika setelah perubahan komponen kapasitas PSU kurang dari min_psu_watt, sesuaikan PSU
        if not locked_psu and selected_psu and (selected_psu.wattage or 0) < min_psu_watt:
            up_psus = [
                p for p in snap.real_by_cat.get("power_supply", ())
                if (p.wattage or 0) >= min_psu_watt
                and ((request.home_power_watt > 450 or min_psu_watt > 550) or (p.wattage or 0) <= 550)
                and BudgetOptimizer.passes_certified_psu(p)
                and BudgetOptimizer.passes_atx_psu(p, allow_sfx=False)
            ]
            if up_psus:
                up_psus.sort(
                    key=lambda p: (
                        (20.0 if is_popular_id_market_component("psu", p.name) else 0.0)
                        - ((p.price or 0.0) * 0.6)
                    ),
                    reverse=True
                )
                selected_psu = up_psus[0]
                final_total_price = round(calculate_current_total(), 2)

        selected_psu_watt = selected_psu.wattage if selected_psu else recommended_psu_tier

        psu_validation = PowerManager.validate_psu(
            final_total_tdp,
            selected_psu_watt,
            power_ceiling
        )
        if psu_validation.get("warning"):
            power_warning = psu_validation["warning"]
        elif int(round(final_total_tdp * 1.25)) <= power_ceiling:
            power_warning = None

        # ---------------------------------------------------------------------
        # Langkah 10: Buat Penjelasan Bahasa Indonesia untuk Setiap Komponen
        # ---------------------------------------------------------------------
        recommended_components: List[RecommendedComponent] = []

        def build_component_explanation(key: str, comp_name: str, generated_desc: str) -> str:
            if key in owned_keys:
                return (
                    f"Komponen milik sendiri {comp_name} tetap dipertahankan tanpa tambahan biaya "
                    f"dan sesuai dengan batas daya rumah {power_ceiling}W."
                )
            return generated_desc

        if selected_cpu:
            cpu_sock_up = (selected_cpu.socket or "").upper().strip()
            cpu_cores_val = selected_cpu.core_count or 4
            is_legacy_or_entry_cpu = (
                cpu_sock_up in {"LGA1155", "LGA1150", "LGA1156", "LGA775", "LGA1151", "FM2+", "FM2", "AM3+", "AM3"}
                or cpu_cores_val <= 4
            )
            clock_display_str = (
                f"boost hingga {selected_cpu.boost_clock} GHz"
                if selected_cpu.boost_clock
                else f"kecepatan dasar {selected_cpu.core_clock or 3.5} GHz"
            )
            cpu_has_igpu_final = cpu_has_igpu(selected_cpu)
            non_igpu_consultant_note = (
                " Varian prosesor tanpa grafis terintegrasi ini dipilih agar anggaran lebih efisien untuk kekuatan inti dan kartu grafis diskrit."
                if (selected_gpu is not None and not cpu_has_igpu_final and "cpu" not in owned_keys and not locked_cpu)
                else ""
            )
            if is_legacy_or_entry_cpu:
                cpu_explanation_body = (
                    f"{selected_cpu.name} memiliki {cpu_cores_val} core, {clock_display_str}, dan TDP efektif {final_cpu_tdp}W.{non_igpu_consultant_note} "
                    f"Dipilih untuk menjaga efisiensi anggaran pada pekerjaan harian serta game ringan, dan sebaiknya dipasangkan dengan kartu grafis kelas dasar hingga menengah bawah."
                )
            else:
                cpu_explanation_body = (
                    f"{selected_cpu.name} hadir dengan {cpu_cores_val} core, {clock_display_str}, soket {selected_cpu.socket}, serta TDP efektif {final_cpu_tdp}W.{non_igpu_consultant_note} "
                    + (
                        "Spesifikasi ini sesuai untuk beban game modern dan dipadukan secara proporsional dengan kartu grafis pada kelas anggaran Anda."
                        if purpose == "gaming" else
                        "Jumlah core tersebut mendukung pemrosesan paralel untuk penyuntingan video, pengolahan desain grafis, dan render 3D."
                        if purpose == "editing" else
                        "Konsumsi dayanya terukur untuk mendukung aplikasi perkantoran, peramban multi-tab, dan pemakaian harian."
                    )
                )

            recommended_components.append(RecommendedComponent(
                component_type="CPU",
                id=selected_cpu.id,
                name=selected_cpu.name,
                price=comp_effective_price(selected_cpu, "cpu"),
                specs={
                    "cores": selected_cpu.core_count,
                    "clock": f"{selected_cpu.core_clock or 3.5} GHz",
                    "boost": f"{selected_cpu.boost_clock or selected_cpu.core_clock or 3.5} GHz",
                    "socket": selected_cpu.socket,
                    "tdp": f"{final_cpu_tdp}W",
                    "is_owned": "cpu" in owned_keys
                },
                explanation=build_component_explanation("cpu", selected_cpu.name, cpu_explanation_body)
            ))

        if selected_mobo:
            slots_info = f" dengan {selected_mobo.memory_slots} slot memori" if selected_mobo.memory_slots else ""
            mobo_desc = (
                f"{selected_mobo.name} menggunakan soket {selected_mobo.socket}, mendukung memori {selected_mobo.ddr_type}{slots_info}, "
                f"dan berukuran {selected_mobo.form_factor}. "
                + ("Unit ini sudah menyertakan modul Wi-Fi bawaan." if selected_mobo.has_wifi else
                   "Konektivitas jaringan menggunakan port kabel LAN bawaan.")
            )
            recommended_components.append(RecommendedComponent(
                component_type="Motherboard",
                id=selected_mobo.id,
                name=selected_mobo.name,
                price=comp_effective_price(selected_mobo, "motherboard"),
                specs={
                    "socket": selected_mobo.socket,
                    "form_factor": selected_mobo.form_factor,
                    "ddr_type": selected_mobo.ddr_type,
                    "has_wifi": selected_mobo.has_wifi,
                    "ram_slots": selected_mobo.memory_slots,
                    "is_owned": "motherboard" in owned_keys
                },
                explanation=build_component_explanation("motherboard", selected_mobo.name, mobo_desc)
            ))

        if selected_ram:
            channel_str = "dual-channel" if (selected_ram.modules_count or 1) >= 2 else "single-channel"
            ram_desc = (
                f"{selected_ram.name} menyediakan kapasitas total {selected_ram.total_gb} GB bertipe {selected_ram.speed_type}-{selected_ram.speed_mhz} MHz "
                f"dalam konfigurasi {channel_str} yang sesuai dengan dukungan generasi memori motherboard."
            )
            recommended_components.append(RecommendedComponent(
                component_type="Memory (RAM)",
                id=selected_ram.id,
                name=selected_ram.name,
                price=comp_effective_price(selected_ram, "ram"),
                specs={
                    "speed_type": selected_ram.speed_type,
                    "speed_mhz": f"{selected_ram.speed_mhz} MHz",
                    "capacity": f"{selected_ram.total_gb} GB",
                    "modules": f"{selected_ram.modules_count}x{selected_ram.module_size_gb}GB",
                    "is_owned": "ram" in owned_keys
                },
                explanation=build_component_explanation("ram", selected_ram.name, ram_desc)
            ))

        if selected_gpu:
            gpu_chipset_str = (selected_gpu.chipset or "").strip()
            gpu_raw_name = (selected_gpu.name or "Video Card").strip()
            # Poin 10 Revisi 4: Pastikan tidak ada tanda kurung chipset ganda pada nama maupun penjelasan VGA
            gpu_raw_name = re.sub(
                r"\(\s*([^)]+?)\s*\)\s*\(\s*\1\s*\)",
                r"(\1)",
                gpu_raw_name,
                flags=re.IGNORECASE
            ).strip()
            gpu_full_name = (
                f"{gpu_raw_name} ({gpu_chipset_str})"
                if gpu_chipset_str and gpu_chipset_str.lower() not in gpu_raw_name.lower()
                else gpu_raw_name
            )
            gpu_len_info = f", panjang fisik {selected_gpu.length} mm," if selected_gpu.length else ""
            is_rtx_card = "rtx" in gpu_full_name.lower()
            gpu_desc = (
                f"{gpu_full_name} memiliki memori {selected_gpu.memory} GB VRAM{gpu_len_info} dan TDP efektif {final_gpu_tdp}W. "
                + (
                    f"Kartu grafis ini disertakan karena prosesor {selected_cpu.name} tidak memiliki grafis terintegrasi untuk menampilkan output ke monitor."
                    if not cpu_has_igpu(selected_cpu) and purpose == "office" else
                    f"Mendukung akselerasi perangkat keras untuk aplikasi desain, penyuntingan video, dan olah 3D dalam batas daya rumah {power_ceiling}W."
                    if purpose == "editing" and is_rtx_card else
                    f"Dipilih sesuai alokasi anggaran grafis serta batas ruang casing dan daya rumah {power_ceiling}W."
                )
            )
            recommended_components.append(RecommendedComponent(
                component_type="Video Card (GPU)",
                id=selected_gpu.id,
                name=gpu_full_name,
                price=comp_effective_price(selected_gpu, "gpu"),
                specs={
                    "chipset": selected_gpu.chipset,
                    "memory": f"{selected_gpu.memory} GB VRAM",
                    "length": f"{selected_gpu.length} mm",
                    "tdp": f"{final_gpu_tdp}W",
                    "is_owned": "gpu" in owned_keys
                },
                explanation=build_component_explanation("gpu", gpu_full_name, gpu_desc)
            ))

        if selected_psu:
            raw_eff = (selected_psu.efficiency or "80+").strip()
            psu_eff_label = raw_eff if "80" in raw_eff else f"80+ {raw_eff.title()}"
            psu_desc = (
                f"{selected_psu.name} berkapasitas {selected_psu.wattage}W dengan sertifikasi {psu_eff_label} "
                f"dipilih untuk menyuplai estimasi daya sistem {final_total_tdp}W beserta ruang cadangan daya minimum {min_psu_watt}W."
            )
            recommended_components.append(RecommendedComponent(
                component_type="Power Supply (PSU)",
                id=selected_psu.id,
                name=selected_psu.name,
                price=comp_effective_price(selected_psu, "psu"),
                specs={
                    "wattage": f"{selected_psu.wattage}W",
                    "efficiency": selected_psu.efficiency,
                    "modular": selected_psu.modular,
                    "is_owned": "psu" in owned_keys
                },
                explanation=build_component_explanation("psu", selected_psu.name, psu_desc)
            ))

        # Poin 20 & Poin 26: Penjelasan Storage dinamis + dukungan Dual-Drive
        if selected_storage:
            if secondary_storage:
                combined_price = 0.0 if "storage" in owned_keys else round((selected_storage.price or 0.0) + (secondary_storage.price or 0.0), 2)
                total_cap_gb = (selected_storage.capacity or 0) + (secondary_storage.capacity or 0)
                sec_type_label = "SSD" if (secondary_storage.type or "").upper() == "SSD" else "HDD"
                dual_storage_name = f"{selected_storage.name} {selected_storage.capacity}GB NVMe + {secondary_storage.name} {secondary_storage.capacity}GB {sec_type_label}"
                dual_storage_desc = (
                    f"Konfigurasi dua media penyimpanan: SSD NVMe {selected_storage.name} berkapasitas {selected_storage.capacity} GB "
                    f"untuk sistem operasi dan aplikasi utama, dipadukan dengan {secondary_storage.name} "
                    f"berkapasitas {secondary_storage.capacity} GB bertipe {sec_type_label} untuk penyimpanan data tambahan."
                )
                recommended_components.append(RecommendedComponent(
                    component_type="Storage",
                    id=selected_storage.id,
                    name=dual_storage_name,
                    price=combined_price,
                    specs={
                        "capacity": f"{total_cap_gb} GB",
                        "type": f"Dual-Drive: NVMe SSD + {sec_type_label}",
                        "interface": f"{selected_storage.interface or 'PCIe NVMe'} + {secondary_storage.interface or 'SATA'}",
                        "is_owned": "storage" in owned_keys
                    },
                    explanation=build_component_explanation("storage", dual_storage_name, dual_storage_desc)
                ))
            else:
                iface_str = (selected_storage.interface or "").upper()
                is_nvme = "PCIE" in iface_str or "NVME" in iface_str or "M.2" in (selected_storage.form_factor or "").upper()
                storage_desc = (
                    f"SSD NVMe {selected_storage.name} berkapasitas {selected_storage.capacity} GB dengan antarmuka {selected_storage.interface} "
                    f"dipilih untuk mempercepat waktu muat sistem operasi, aplikasi, dan berkas kerja dibanding penyimpanan SATA atau mekanik."
                    if is_nvme else
                    f"SSD {selected_storage.name} berkapasitas {selected_storage.capacity} GB dengan antarmuka {selected_storage.interface or 'SATA'} "
                    f"dipilih sebagai media penyimpanan sistem yang lebih responsif dibandingkan hardisk mekanik."
                )
                recommended_components.append(RecommendedComponent(
                    component_type="Storage",
                    id=selected_storage.id,
                    name=selected_storage.name,
                    price=comp_effective_price(selected_storage, "storage"),
                    specs={
                        "capacity": f"{selected_storage.capacity} GB",
                        "type": "NVMe SSD" if is_nvme else (selected_storage.type or "SSD"),
                        "interface": selected_storage.interface,
                        "is_owned": "storage" in owned_keys
                    },
                    explanation=build_component_explanation("storage", selected_storage.name, storage_desc)
                ))

        # Poin 5: Tampilkan Pendingin Bawaan Prosesor gratis jika use_stock_box_cooler aktif
        if selected_cooler:
            cooler_type_label = "pendingin cair AIO" if selected_cooler.cooler_type == "liquid" else "pendingin udara"
            cooler_desc = (
                f"{selected_cooler.name} berjenis {cooler_type_label} memiliki rating pelepasan panas hingga {selected_cooler.tdp_rating}W, "
                f"mencukupi kebutuhan termal prosesor dengan TDP efektif {final_cpu_tdp}W."
            )
            recommended_components.append(RecommendedComponent(
                component_type="CPU Cooler",
                id=selected_cooler.id,
                name=selected_cooler.name,
                price=comp_effective_price(selected_cooler, "cooler"),
                specs={
                    "type": selected_cooler.cooler_type,
                    "tdp_rating": f"{selected_cooler.tdp_rating}W",
                    "size": f"{selected_cooler.size}mm" if selected_cooler.size else "Air standard",
                    "is_owned": "cooler" in owned_keys
                },
                explanation=build_component_explanation("cooler", selected_cooler.name, cooler_desc)
            ))
        elif use_stock_box_cooler:
            recommended_components.append(RecommendedComponent(
                component_type="CPU Cooler",
                id=None,
                name="Pendingin Bawaan Prosesor",
                price=0.0,
                specs={
                    "type": "Pendingin Bawaan Pabrik",
                    "tdp_rating": "65W",
                    "size": "Standard Box",
                    "is_stock_cooler": True
                },
                explanation=(
                    f"Menggunakan unit pendingin bawaan yang disertakan dalam kemasan ritel prosesor {selected_cpu.name if selected_cpu else ''}. "
                    f"Kapasitas pendinginan bawaan mencukupi untuk prosesor berdaya {final_cpu_tdp}W pada penggunaan standar tanpa biaya tambahan."
                )
            ))

        if selected_case:
            case_desc = (
                f"Casing {selected_case.name} bertipe {selected_case.type} mendukung ukuran motherboard "
                f"{selected_mobo.form_factor if selected_mobo else 'ATX'} "
                f"serta ruang kartu grafis hingga panjang {selected_case.max_gpu_length} mm."
            )
            recommended_components.append(RecommendedComponent(
                component_type="Case",
                id=selected_case.id,
                name=selected_case.name,
                price=comp_effective_price(selected_case, "case"),
                specs={
                    "type": selected_case.type,
                    "max_gpu_length": f"{selected_case.max_gpu_length} mm",
                    "is_owned": "case" in owned_keys
                },
                explanation=build_component_explanation("case", selected_case.name, case_desc)
            ))

        if selected_wifi_card:
            recommended_components.append(RecommendedComponent(
                component_type="Wireless Adapter",
                id=selected_wifi_card.id,
                name=selected_wifi_card.name,
                price=selected_wifi_card.price or 0.0,
                specs={
                    "protocol": selected_wifi_card.protocol,
                    "interface": selected_wifi_card.interface
                },
                explanation=(
                    f"Adaptor nirkabel {selected_wifi_card.name} berprotokol {selected_wifi_card.protocol} "
                    f"melengkapi kebutuhan koneksi Wi-Fi karena motherboard terpilih belum memiliki modul nirkabel bawaan."
                )
            ))

        # ---------------------------------------------------------------------
        # Langkah 11: Analisis Daya & Diagnosis Pesan
        # ---------------------------------------------------------------------
        power_analysis = PowerAnalysis(
            home_power_watt=request.home_power_watt,
            has_heavy_appliances=request.has_heavy_appliances,
            deduction_percentage=deduction_pct,
            power_ceiling_watt=power_ceiling,
            total_system_tdp=final_total_tdp,
            recommended_psu_wattage=min_psu_watt,
            selected_psu_wattage=selected_psu_watt,
            is_safe=psu_validation["is_safe"],
            power_warning=power_warning
        )

        diagnosis_messages = [
            f"Batas aman daya PC pada instalasi {request.home_power_watt} VA adalah {power_ceiling}W setelah menyisihkan cadangan {deduction_pct}% untuk perangkat rumah lainnya.",
            f"Estimasi konsumsi daya dasar sistem sebesar {final_total_tdp}W dengan perkiraan beban puncak {int(round(final_total_tdp * 1.25))}W; kapasitas PSU minimum yang disarankan adalah {min_psu_watt}W.",
            f"Power supply berkapasitas {selected_psu_watt}W " + (
                "memenuhi kebutuhan beban puncak sistem dan berada dalam batas daya rumah."
                if psu_validation["is_safe"] else
                "memerlukan penyesuaian terhadap kebutuhan daya sistem atau kapasitas daya rumah."
            )
        ]

        if unresolved_lock_labels:
            diagnosis_messages.append(
                f"Catatan Input: Komponen terkunci pada kategori {', '.join(unresolved_lock_labels)} tidak ditemukan di katalog sehingga dipilihkan secara otomatis."
            )

        # Audit Akhir 8-Titik Kompatibilitas Fisik, Termal, VRM, dan Kelayakan Anggaran
        hard_compat_errors: List[str] = []
        consultant_warnings: List[str] = []

        if selected_cpu:
            ok_igpu, msg_igpu = CompatibilityEngine.check_cpu_igpu_gpu(selected_cpu, selected_gpu)
            if not ok_igpu:
                hard_compat_errors.append(msg_igpu)
        if selected_cpu and selected_mobo:
            ok_sock, msg_sock = CompatibilityEngine.check_cpu_motherboard(selected_cpu, selected_mobo)
            if not ok_sock:
                hard_compat_errors.append(msg_sock)
            ok_vrm, msg_vrm = CompatibilityEngine.check_vrm_cpu_motherboard(selected_cpu, selected_mobo)
            if not ok_vrm:
                consultant_warnings.append(msg_vrm)
        if selected_ram and selected_mobo:
            ok_ram, msg_ram = CompatibilityEngine.check_ram_motherboard(selected_ram, selected_mobo)
            if not ok_ram:
                hard_compat_errors.append(msg_ram)
        if selected_mobo and selected_case:
            ok_mc, msg_mc = CompatibilityEngine.check_motherboard_case(selected_mobo, selected_case)
            if not ok_mc:
                hard_compat_errors.append(msg_mc)
        if selected_gpu and selected_case:
            ok_gc, msg_gc = CompatibilityEngine.check_gpu_case(selected_gpu, selected_case)
            if not ok_gc:
                hard_compat_errors.append(msg_gc)
        if selected_cooler and selected_case:
            ok_cc, msg_cc = CompatibilityEngine.check_cooler_case(selected_cooler, selected_case)
            if not ok_cc:
                consultant_warnings.append(msg_cc)
        if selected_cooler and selected_cpu:
            ok_ct, msg_ct = CompatibilityEngine.check_cooler_cpu(selected_cooler, selected_cpu)
            if not ok_ct:
                consultant_warnings.append(msg_ct)

        idr_rate = float(snap.settings.get("usd_to_idr", 18000.0) or 18000.0)
        if final_total_price > request.max_budget * 1.05:
            min_idr_est = int(round(final_total_price * idr_rate / 100000.0)) * 100000
            budget_idr_est = int(round(request.max_budget * idr_rate / 100000.0)) * 100000
            consultant_warnings.append(
                f"Anggaran yang dimasukkan sekitar Rp {budget_idr_est:,} berada di bawah batas biaya realistis komponen modern yang kompatibel. "
                f"Dibutuhkan anggaran sekitar Rp {min_idr_est:,} untuk menebus konfigurasi layak pakai ini tanpa mengorbankan keamanan daya.".replace(",", ".")
            )
        elif purpose == "office" and final_total_price < request.max_budget * 0.72 and not locked_gpu:
            saved_idr = int(round((request.max_budget - final_total_price) * idr_rate / 100000.0)) * 100000
            diagnosis_messages.append(
                f"Efisiensi Konsultan: Untuk beban kerja Office harian, spesifikasi ini sudah sangat memadai tanpa pemborosan komponen berlebih, sehingga menghemat anggaran sekitar Rp {saved_idr:,}.".replace(",", ".")
            )

        if locked_psu and (locked_psu.wattage or 0) <= 500 and request.max_budget >= 900:
            diagnosis_messages.append(
                f"Catatan Konsultan: Kapasitas PSU terkunci sebesar {locked_psu.wattage}W membatasi pemilihan prosesor dan kartu grafis ke kelas hemat daya agar sistem tidak mati mendadak."
            )

        if request.home_power_watt <= 450 and (request.max_budget > 700 or locked_gpu is not None):
            diagnosis_messages.append(
                "Catatan Kelistrikan: Kapasitas listrik 450 VA membatasi pilihan pada komponen hemat daya tanpa kartu grafis diskrit berdaya tinggi. Pertimbangkan peningkatan daya listrik ke 900 VA atau 1300 VA jika membutuhkan komponen kelas menengah ke atas."
            )

        if power_warning:
            diagnosis_messages.append(f"Catatan Daya: {power_warning}")

        for err_msg in hard_compat_errors:
            diagnosis_messages.append(f"Konflik Komponen Terkunci: {err_msg}")
        for warn_msg in consultant_warnings:
            diagnosis_messages.append(f"Catatan Konsultan: {warn_msg}")

        if hard_compat_errors:
            compatibility_status = "Tidak Kompatibel"
        elif not psu_validation["is_safe"] or consultant_warnings:
            compatibility_status = "Peringatan"
        else:
            compatibility_status = "Optimal"

        summary = (
            f"Rakitan PC untuk kebutuhan {purpose} dengan estimasi harga dasar ${final_total_price}, "
            f"menggunakan {selected_cpu.name if selected_cpu else 'CPU'} dan "
            f"{selected_gpu.name if selected_gpu else 'grafis terintegrasi'}, "
            f"serta estimasi konsumsi daya {final_total_tdp}W untuk instalasi listrik {request.home_power_watt} VA."
        )

        resp = RecommendationResponse(
            components=recommended_components,
            total_price=final_total_price,
            total_tdp=final_total_tdp,
            power_analysis=power_analysis,
            compatibility_status=compatibility_status,
            diagnosis_messages=diagnosis_messages,
            summary=summary
        )
        CatalogCache.set_recommend_cached(cache_key, resp)
        return resp.model_copy(deep=True)

    @classmethod
    def diagnose_build(cls, request: DiagnosisRequest, db: Optional[Session] = None) -> DiagnosisResponse:
        """
        Melakukan pemeriksaan kompatibilitas menyeluruh dan evaluasi daya
        terhadap kombinasi komponen yang dipilih sendiri oleh pengguna.
        """
        snap = CatalogCache.get_snapshot(db)

        def get_by_id(model_cls, comp_id: Optional[int]):
            if not comp_id:
                return None
            cat_key = MODEL_TO_CAT.get(model_cls)
            found = snap.by_id.get(cat_key, {}).get(comp_id) if cat_key else None
            if found is not None:
                return found
            if db is not None:
                return db.query(model_cls).filter(model_cls.id == comp_id).first()
            local_db = SessionLocal()
            try:
                return local_db.query(model_cls).filter(model_cls.id == comp_id).first()
            finally:
                local_db.close()

        cpu = get_by_id(CPU, request.cpu_id)
        mobo = get_by_id(Motherboard, request.motherboard_id)
        ram = get_by_id(Memory, request.ram_id)
        gpu = get_by_id(VideoCard, request.gpu_id)
        psu = get_by_id(PowerSupply, request.psu_id)
        case = get_by_id(Case, request.case_id)
        cooler = get_by_id(CPUCooler, request.cooler_id)
        storage = get_by_id(Storage, request.storage_id)

        issues: List[DiagnosisIssue] = []

        # Poin 1: Periksa ketersediaan pengolah grafis (iGPU vs VGA eksternal)
        if cpu:
            ok_igpu, msg_igpu = CompatibilityEngine.check_cpu_igpu_gpu(cpu, gpu)
            if not ok_igpu:
                issues.append(DiagnosisIssue(type="error", component_a="CPU", component_b="Video Card", message=msg_igpu))

        if cpu and mobo:
            ok, msg = CompatibilityEngine.check_cpu_motherboard(cpu, mobo)
            if not ok:
                issues.append(DiagnosisIssue(type="error", component_a="CPU", component_b="Motherboard", message=msg))
            else:
                ok_vrm, msg_vrm = CompatibilityEngine.check_vrm_cpu_motherboard(cpu, mobo)
                if not ok_vrm:
                    issues.append(DiagnosisIssue(type="warning", component_a="CPU", component_b="Motherboard", message=msg_vrm))

        if mobo and ram:
            ok, msg = CompatibilityEngine.check_ram_motherboard(ram, mobo)
            if not ok:
                issues.append(DiagnosisIssue(type="error", component_a="RAM", component_b="Motherboard", message=msg))

        if gpu and case:
            ok, msg = CompatibilityEngine.check_gpu_case(gpu, case)
            if not ok:
                issues.append(DiagnosisIssue(type="error", component_a="Video Card", component_b="Case", message=msg))

        if mobo and case:
            ok, msg = CompatibilityEngine.check_motherboard_case(mobo, case)
            if not ok:
                issues.append(DiagnosisIssue(type="error", component_a="Motherboard", component_b="Case", message=msg))

        if cooler and case:
            ok, msg = CompatibilityEngine.check_cooler_case(cooler, case)
            if not ok:
                issues.append(DiagnosisIssue(type="warning", component_a="CPU Cooler", component_b="Case", message=msg))

        if cooler and cpu:
            ok, msg = CompatibilityEngine.check_cooler_cpu(cooler, cpu)
            if not ok:
                issues.append(DiagnosisIssue(type="warning", component_a="CPU Cooler", component_b="CPU", message=msg))

        all_comps = [cpu, mobo, ram, gpu, psu, case, cooler, storage]
        total_price = sum((c.price or 0.0) for c in all_comps if c)
        cpu_tdp = PowerManager.get_effective_cpu_tdp(cpu) if cpu else 0
        gpu_tdp = PowerManager.get_effective_gpu_tdp(gpu) if gpu else 0
        total_tdp = cpu_tdp + gpu_tdp + (50 if any(all_comps) else 0)

        power_analysis = None
        if request.home_power_watt:
            power_ceiling = PowerManager.calculate_power_ceiling(
                request.home_power_watt,
                request.has_heavy_appliances or False
            )
            deduction_pct = PowerManager.get_deduction_percentage(
                request.has_heavy_appliances or False,
                request.home_power_watt
            )
            min_psu_watt = PowerManager.calculate_minimum_psu_wattage(total_tdp)
            psu_watt = (psu.wattage or min_psu_watt) if psu else min_psu_watt

            val = PowerManager.validate_psu(total_tdp, psu_watt, power_ceiling)
            if val.get("warning"):
                issues.append(DiagnosisIssue(
                    type="error" if not val["is_safe"] else "warning",
                    component_a="Power Supply",
                    component_b="Listrik Rumah",
                    message=val["warning"]
                ))

            power_analysis = PowerAnalysis(
                home_power_watt=request.home_power_watt,
                has_heavy_appliances=request.has_heavy_appliances or False,
                deduction_percentage=deduction_pct,
                power_ceiling_watt=power_ceiling,
                total_system_tdp=total_tdp,
                recommended_psu_wattage=min_psu_watt,
                selected_psu_wattage=psu_watt,
                is_safe=val["is_safe"],
                power_warning=val.get("warning")
            )
        elif psu and total_tdp > 0:
            min_psu_watt = PowerManager.calculate_minimum_psu_wattage(total_tdp)
            if (psu.wattage or 0) < min_psu_watt:
                issues.append(DiagnosisIssue(
                    type="error",
                    component_a="Power Supply",
                    component_b="System TDP",
                    message=f"Kapasitas PSU {psu.wattage}W kurang dari batas minimum {min_psu_watt}W untuk menopang konsumsi daya sistem {total_tdp}W beserta cadangan daya 30%."
                ))

        is_compatible = not any(i.type == "error" for i in issues)

        components_dict = {
            "cpu": cpu.name if cpu else None,
            "motherboard": mobo.name if mobo else None,
            "ram": ram.name if ram else None,
            "gpu": gpu.name if gpu else None,
            "psu": psu.name if psu else None,
            "case": case.name if case else None,
            "cooler": cooler.name if cooler else None,
            "storage": storage.name if storage else None,
        }

        return DiagnosisResponse(
            is_compatible=is_compatible,
            total_price=round(total_price, 2),
            total_tdp=total_tdp,
            power_analysis=power_analysis,
            issues=issues,
            components=components_dict
        )

    @classmethod
    def _resolve_component(cls, model_class, val: Optional[Union[int, str]], db: Optional[Session] = None):
        if val is None:
            return None
        snap = CatalogCache.get_snapshot(db)
        cat_key = MODEL_TO_CAT.get(model_class)

        def _query_fallback(fn):
            if db is not None:
                return fn(db)
            local_db = SessionLocal()
            try:
                return fn(local_db)
            finally:
                local_db.close()

        if isinstance(val, int):
            found = snap.by_id.get(cat_key, {}).get(val) if cat_key else None
            if found is not None:
                return found
            return _query_fallback(lambda s: s.query(model_class).filter(model_class.id == val).first())

        if isinstance(val, str):
            val_clean = val.strip()
            if not val_clean:
                return None
            if val_clean.isdigit():
                tid = int(val_clean)
                found = snap.by_id.get(cat_key, {}).get(tid) if cat_key else None
                if found is not None:
                    return found
                return _query_fallback(lambda s: s.query(model_class).filter(model_class.id == tid).first())

            val_low = val_clean.lower()
            exact_bucket = snap.by_name_lower.get(cat_key, {}).get(val_low) if cat_key else None
            if exact_bucket:
                return exact_bucket[0]

            if cat_key:
                sub_matches = [
                    obj for obj in snap.priced_by_cat.get(cat_key, ())
                    if val_low in (obj.name or "").lower()
                ]
                if sub_matches:
                    sub_matches.sort(
                        key=lambda obj: (0 if is_real_retail_price(obj.price) else 1, len(obj.name or ""), obj.id)
                    )
                    return sub_matches[0]

            return _query_fallback(lambda s: s.query(model_class).filter(model_class.name.ilike(f"%{val_clean}%")).first())
        return None
