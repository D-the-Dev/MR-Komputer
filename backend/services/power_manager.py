import re
from typing import Dict, Any


class PowerManager:
    """
    Modul perhitungan dan validasi batas daya listrik rumah (Power Ceiling)
    serta kecukupan daya Power Supply Unit (PSU) untuk sistem PC.
    """

    # Peta TDP efektif riil berdasarkan chipset GPU untuk menangkal data CSV yang kosong / placeholder 120W
    _GPU_REAL_TDP_RULES = [
        (["5090"], 575),
        (["4090"], 450),
        (["3090 ti"], 450),
        (["3090", "titan z"], 350),
        (["5080"], 360),
        (["7900 xtx", "7900xtx"], 355),
        (["6950 xt"], 335),
        (["4080 super", "4080", "3080 ti", "3080"], 320),
        (["7900 xt", "7900xt"], 315),
        (["9070 xt", "9070xt"], 304),
        (["5070 ti", "5070ti", "6900 xt", "6800 xt", "6800xt"], 300),
        (["4070 ti super", "4070 ti", "4070ti"], 285),
        (["firepro w9100"], 275),
        (["7800 xt", "7800xt"], 263),
        (["7900 gre"], 260),
        (["5070", "6800", "6750 xt", "2080 ti", "2080 super", "1080 ti", "titan x", "titan xp", "titan v"], 250),
        (["7700 xt", "7700xt"], 245),
        (["6700 xt", "6700xt"], 230),
        (["5700 xt", "arc a770", "arc a750"], 225),
        (["4070 super", "9070", "3070 ti", "3070", "2080", "2070 super"], 220),
        (["4070", "3060 ti", "3060ti"], 200),
        (["7600 xt", "7600xt", "arc b580"], 190),
        (["rx 580", "arc a580"], 185),
        (["5060 ti", "5060ti", "6650 xt"], 180),
        (["2070", "2060 super"], 175),
        (["3060"], 170),
        (["4060 ti", "4060ti", "9060 xt", "9060xt", "7600"], 165),
        (["6600 xt", "6600xt", "5600 xt", "2060"], 160),
        (["rx 570", "arc b570"], 150),
        (["5060"], 145),
        (["6600"], 132),
        (["5050", "3050", "5500 xt"], 130),
        (["1660 super", "1660 ti", "1660"], 125),
        (["4060"], 115),
        (["6500 xt"], 107),
        (["1650 super"], 100),
        (["1650", "arc a380", "arc a310"], 75),
        (["6400", "1050 ti", "1050", "rx 550"], 55),
    ]

    @staticmethod
    def get_effective_cpu_tdp(cpu: Any) -> int:
        """
        Mengembalikan beban kerja TDP efektif (sustained PL2 / PPT realistis) prosesor
        untuk menangkal jebakan nilai base TDP 65W PL1 pada CPU kelas menengah-atas modern
        (Core i9/i7/Ultra, seri -K/-KF/-KS, i5 14-core, serta Ryzen 9 / X / X3D).
        """
        if not cpu:
            return 65
        raw_tdp = int(getattr(cpu, "tdp", None) or 65)
        name_low = str(getattr(cpu, "name", "") or "").lower()
        cores = int(getattr(cpu, "core_count", None) or 0)
        is_k_sku = bool(re.search(r"\b\d{3,5}k(?:f|s)?\b", name_low))

        # Intel Core i9 / Ultra 9
        if "ultra 9" in name_low or re.search(r"\bi9[- ]1[234]\d{3}", name_low):
            return max(raw_tdp, 180 if is_k_sku else 150)

        # AMD Ryzen 9 16-core / X3D kelas puncak
        if any(r9 in name_low for r9 in ["9950x", "7950x", "threadripper"]):
            return max(raw_tdp, 170)
        if any(r9 in name_low for r9 in ["9900x", "7900x", "5950x", "5900x", "3950x", "3900x"]):
            return max(raw_tdp, 135)

        # Intel Core i7 / Ultra 7
        if "ultra 7" in name_low or re.search(r"\bi7[- ]1[234]\d{3}", name_low):
            return max(raw_tdp, 155 if is_k_sku else 125)

        # Intel Core i5 / Ultra 5 seri -K/-KF (12600K, 13600K, 14600K, Ultra 5 245K)
        if ("ultra 5" in name_low or re.search(r"\bi5[- ]1[234]\d{3}", name_low)) and is_k_sku:
            return max(raw_tdp, 135)

        # Intel Core i5 / Ultra 5 non-K 14-core (i5-13500, i5-14500, Ultra 5 235/245)
        if ("ultra 5" in name_low or re.search(r"\bi5[- ]1[34]\d{3}", name_low)) and cores >= 14:
            return max(raw_tdp, 95)

        # AMD Ryzen 7 X / X3D (9800X3D, 7800X3D, 7700X, 5800X, 5800X3D)
        if any(r7 in name_low for r7 in ["9800x3d", "7800x3d", "7700x", "9700x", "5800x"]):
            return max(raw_tdp, 105)

        # AMD Ryzen 5 X AM5 (7600X, 9600X)
        if any(r5 in name_low for r5 in ["7600x", "9600x"]):
            return max(raw_tdp, 95)

        return raw_tdp

    @classmethod
    def get_effective_gpu_tdp(cls, gpu: Any) -> int:
        """
        Mengembalikan beban kerja TDP efektif kartu grafis.
        Menangkal kasus nilai TDP kosong atau placeholder bawaan 120W pada GPU kelas atas
        (contoh: RX 7900 GRE, RX 6900 XT, GTX 1080 Ti) agar proteksi PSU & meteran PLN akurat.
        """
        if not gpu:
            return 0
        raw_tdp = int(getattr(gpu, "tdp", None) or 0)
        text = f"{getattr(gpu, 'chipset', '') or ''} {getattr(gpu, 'name', '') or ''}".lower()

        for keywords, expected_tdp in cls._GPU_REAL_TDP_RULES:
            if any(k in text for k in keywords):
                # Jika raw_tdp kosong atau tertahan di angka placeholder generik <= 125W padahal kartu kelas berat
                if raw_tdp <= 0 or (raw_tdp <= 125 and expected_tdp > 130):
                    return expected_tdp
                return max(raw_tdp, int(expected_tdp * 0.90))

        return raw_tdp if raw_tdp > 0 else 120

    @staticmethod
    def calculate_power_ceiling(home_power: int, has_heavy_appliances: bool) -> int:
        """
        Hitung batas atas daya listrik (Power Ceiling) yang aman untuk PC dalam Watt.
        Menyesuaikan kapasitas instalasi PLN rumah tangga di Indonesia (450VA, 900VA,
        1300VA, 2200VA, maupun di atasnya) serta beban peralatan elektronik berat lain.
        """
        if home_power <= 450:
            return 180 if has_heavy_appliances else 250
        elif home_power <= 900:
            return 350 if has_heavy_appliances else 450
        elif home_power <= 1300:
            return 550 if has_heavy_appliances else 700
        elif home_power <= 2200:
            return 900 if has_heavy_appliances else 1200
        else:
            deduction_ratio = 0.45 if has_heavy_appliances else 0.35
            return int(home_power * (1.0 - deduction_ratio))

    @staticmethod
    def get_deduction_percentage(has_heavy_appliances: bool, home_power: int = 1300) -> int:
        """Mengembalikan persentase potongan daya rumah untuk keperluan peralatan lain."""
        ceiling = PowerManager.calculate_power_ceiling(home_power, has_heavy_appliances)
        if home_power > 0:
            return max(20, min(80, int(round((1.0 - (ceiling / float(home_power))) * 100))))
        return 45 if has_heavy_appliances else 35

    @staticmethod
    def calculate_minimum_psu_wattage(total_tdp: int) -> int:
        """
        Hitung kebutuhan minimum watt PSU dengan buffer keamanan 30%
        dari total TDP komponen sistem.
        """
        return int(round(total_tdp * 1.30))

    @staticmethod
    def get_recommended_psu_tier(total_tdp: int) -> int:
        """
        Tentukan tier kapasitas watt PSU standar yang paling sesuai:
        450, 500, 550, 650, 750, 850, 1000, 1200 Watt.
        """
        min_required = PowerManager.calculate_minimum_psu_wattage(total_tdp)
        tiers = [450, 500, 550, 650, 750, 850, 1000, 1200, 1600]
        for tier in tiers:
            if tier >= min_required:
                return tier
        return tiers[-1]

    @staticmethod
    def validate_psu(total_tdp: int, psu_wattage: int, power_ceiling: int) -> Dict[str, Any]:
        """
        Validasi apakah PSU dan beban puncak sistem aman:
        1. PSU memiliki kapasitas >= Total TDP + 30% buffer
        2. Estimasi beban puncak sistem aktual (int(total_tdp * 1.25)) tidak melebihi
           power ceiling listrik rumah.
        """
        min_wattage = PowerManager.calculate_minimum_psu_wattage(total_tdp)
        estimated_peak_load = int(round(total_tdp * 1.25))
        is_sufficient = psu_wattage >= min_wattage
        is_within_ceiling = estimated_peak_load <= power_ceiling
        is_safe = is_sufficient and is_within_ceiling

        warnings = []
        if not is_sufficient:
            shortage = min_wattage - psu_wattage
            warnings.append(
                f"Kapasitas PSU {psu_wattage}W berada di bawah batas minimum {min_wattage}W untuk beban sistem {total_tdp}W dengan cadangan 30%. "
                f"Kekurangan daya sebesar {shortage}W berisiko memicu komputer mati mendadak saat beban penuh."
            )

        if not is_within_ceiling:
            excess = estimated_peak_load - power_ceiling
            warnings.append(
                f"Estimasi beban puncak sistem sebesar {estimated_peak_load}W melampaui batas aman daya rumah {power_ceiling}W sebesar {excess}W, "
                f"sehingga berisiko memutus aliran listrik meteran rumah saat komponen bekerja penuh."
            )

        warning_message = " | ".join(warnings) if warnings else None

        return {
            "is_safe": is_safe,
            "is_sufficient": is_sufficient,
            "is_within_ceiling": is_within_ceiling,
            "min_recommended_wattage": min_wattage,
            "estimated_peak_load": estimated_peak_load,
            "psu_wattage": psu_wattage,
            "power_ceiling": power_ceiling,
            "warning": warning_message
        }
