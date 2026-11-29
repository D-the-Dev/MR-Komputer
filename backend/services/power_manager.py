import re
from typing import Dict, Any, Optional


class PowerManager:
    """
    Modul perhitungan dan validasi batas daya listrik rumah (Power Ceiling)
    serta kecukupan daya Power Supply Unit (PSU) untuk sistem PC.
    """

    @staticmethod
    def get_effective_cpu_tdp(cpu: Any) -> int:
        """
        Mengembalikan beban kerja TDP efektif (riil) prosesor untuk menangkal jebakan
        nilai base TDP 65W PL1 pada CPU kelas tinggi non-K (misal Core Ultra 9 285,
        Ultra 7, Core i9/i7 Gen 12/13/14, atau i5-13500/14500 14-core).
        """
        if not cpu:
            return 65
        raw_tdp = int(getattr(cpu, "tdp", None) or 65)
        name_low = str(getattr(cpu, "name", "") or "").lower()
        cores = int(getattr(cpu, "core_count", None) or 0)

        if ("ultra 9" in name_low or re.search(r"\bi9[- ]1[234]\d{3}", name_low)) and raw_tdp < 125:
            return 150
        if ("ultra 7" in name_low or re.search(r"\bi7[- ]1[234]\d{3}", name_low)) and raw_tdp < 105:
            return 125
        if ("ultra 5" in name_low or re.search(r"\bi5[- ]1[34]\d{3}", name_low)) and cores >= 14 and raw_tdp < 95:
            return 95
        return raw_tdp

    @staticmethod
    def calculate_power_ceiling(home_power: int, has_heavy_appliances: bool) -> int:
        """
        Hitung batas atas daya listrik (Power Ceiling) yang aman untuk PC dalam Watt.
        Menyesuaikan kapasitas instalasi PLN rumah tangga di Indonesia (450VA, 900VA,
        1300VA, 2200VA, maupun kustom) serta beban peralatan elektronik berat lain.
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
           power ceiling listrik rumah (bukan membandingkan dengan label maksimum PSU,
           karena PC hemat daya 85W-150W yang memakai PSU 450W/550W hanya menarik daya
           sesuai beban aktual komponen dari stopkontak PLN).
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
