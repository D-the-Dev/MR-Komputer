import re
from typing import Tuple, Optional
from models import CPU, Motherboard, Memory, VideoCard, Case, CPUCooler
from services.power_manager import PowerManager


def cpu_has_igpu(cpu: Optional[CPU]) -> bool:
    """
    Fungsi pakar untuk menentukan apakah prosesor memiliki grafis terintegrasi (iGPU).
    - Seri Intel/AMD berakhiran F atau KF (contoh: i3-12100F, i5-12400F, i7-14700KF, Ryzen 5 7500F, 8400F) PASTI False.
    - Prosesor AMD soket AM4 non-G/non-GE (misal Ryzen 5 3600, 5500, 5600, 5600X, 5700X, 5700X3D, 5800X, 5900X, 5950X) PASTI False.
    - Jika cpu.graphics bernilai None, kosong, atau 'none', maka False.
    """
    if not cpu:
        return False

    name = (cpu.name or "").strip()
    name_low = name.lower()
    if re.search(r"\b\d{3,5}k?f\b", name, re.IGNORECASE):
        return False

    sock_up = (getattr(cpu, "socket", None) or "").strip().upper()
    if sock_up == "AM4" and "ryzen" in name_low:
        if not re.search(r"\b\d{4}g(?:e|t)?\b", name_low):
            return False

    gfx = (cpu.graphics or "").strip()
    if not gfx or gfx.lower() in ["none", "null", "n/a", "false", "no"]:
        return False

    return True


class CompatibilityEngine:
    """
    Mesin aturan kompatibilitas perangkat keras PC.
    Memeriksa kecocokan soket, form factor, tipe memori (DDR), ukuran fisik (GPU & Case),
    ketersediaan pengolah grafis (iGPU vs VGA eksternal), serta kapasitas pendingin (Cooler TDP vs CPU TDP).
    """

    @staticmethod
    def cpu_has_igpu(cpu: Optional[CPU]) -> bool:
        return cpu_has_igpu(cpu)

    @staticmethod
    def check_cpu_igpu_gpu(cpu: Optional[CPU], gpu: Optional[VideoCard]) -> Tuple[bool, str]:
        """
        Poin 1: Periksa apakah sistem memiliki output tampilan layar (iGPU atau VGA eksternal).
        Jika gpu is None dan CPU tidak memiliki iGPU, kembalikan error kritis.
        """
        if not cpu:
            return True, "CPU belum dipilih"
        if gpu is not None:
            return True, f"Output grafis ditangani oleh kartu grafis {gpu.name}"
        if cpu_has_igpu(cpu):
            return True, f"Output grafis ditangani oleh grafis terintegrasi {cpu.graphics}"
        return (
            False,
            f"Prosesor {cpu.name} tidak memiliki grafis terintegrasi dan memerlukan kartu grafis terpisah agar layar dapat menampilkan gambar."
        )

    # Hirarki kompatibilitas Motherboard vs Case Form Factor
    FORM_FACTOR_HIERARCHY = {
        "full tower": ["eatx", "e-atx", "atx", "micro atx", "microatx", "mini itx", "mini-itx"],
        "mid tower": ["atx", "micro atx", "microatx", "mini itx", "mini-itx"],
        "mini tower": ["micro atx", "microatx", "mini itx", "mini-itx"],
        "microatx": ["micro atx", "microatx", "mini itx", "mini-itx"],
        "mini itx": ["mini itx", "mini-itx"],
    }

    @staticmethod
    def check_cpu_motherboard(cpu: CPU, motherboard: Motherboard) -> Tuple[bool, str]:
        """Periksa apakah soket CPU cocok dengan soket Motherboard."""
        if not cpu or not motherboard:
            return True, "Komponen tidak lengkap untuk divalidasi"

        cpu_socket = (cpu.socket or "").strip().upper()
        mobo_socket = (motherboard.socket or "").strip().upper()

        if not cpu_socket or not mobo_socket:
            return True, "Informasi soket tidak lengkap"

        if cpu_socket == mobo_socket:
            return True, f"Soket cocok: {cpu_socket}"
        else:
            return (
                False,
                f"Soket tidak kompatibel! CPU {cpu.name} menggunakan {cpu_socket}, "
                f"sedangkan motherboard {motherboard.name} menggunakan {mobo_socket}."
            )

    @staticmethod
    def check_ram_motherboard(ram: Memory, motherboard: Motherboard) -> Tuple[bool, str]:
        """Periksa apakah generasi RAM (DDR4 / DDR5) didukung oleh Motherboard."""
        if not ram or not motherboard:
            return True, "Komponen tidak lengkap untuk divalidasi"

        ram_type = (ram.speed_type or "").strip().upper()
        mobo_ddr = (motherboard.ddr_type or "").strip().upper()

        # Jika mobo_ddr belum terisi di field, deteksi dari socket dan nama (Poin 4 Revisi 5)
        if not mobo_ddr:
            mobo_name_upper = (motherboard.name or "").upper()
            mobo_socket_upper = (motherboard.socket or "").upper()
            if any(s in mobo_socket_upper for s in ["LGA1155", "LGA1150", "LGA1156", "LGA775", "AM3+", "AM3", "FM2+", "FM2"]):
                mobo_ddr = "DDR3"
            elif "AM5" in mobo_socket_upper or "LGA1851" in mobo_socket_upper:
                mobo_ddr = "DDR5"
            elif "AM4" in mobo_socket_upper or "LGA1200" in mobo_socket_upper or "LGA1151" in mobo_socket_upper:
                mobo_ddr = "DDR4"
            elif "LGA1700" in mobo_socket_upper:
                mobo_ddr = "DDR4" if "DDR4" in mobo_name_upper or " D4" in mobo_name_upper else "DDR5"
            else:
                mobo_ddr = "DDR4"

        if not ram_type:
            return True, "Tipe RAM tidak diketahui"

        if ram_type == mobo_ddr:
            return True, f"Tipe memori cocok: {ram_type}"
        else:
            return (
                False,
                f"Generasi memori tidak cocok! RAM {ram.name} bertipe {ram_type}, "
                f"tetapi motherboard {motherboard.name} membutuhkan {mobo_ddr}."
            )

    @staticmethod
    def check_gpu_case(gpu: VideoCard, case: Case) -> Tuple[bool, str]:
        """
        Poin 8 (Revisi 5): Periksa apakah panjang fisik VGA Card muat di dalam Casing PC
        dengan margin kelonggaran minimal 10 mm untuk kabel & sirkulasi udara.
        """
        if not gpu or not case:
            return True, "Komponen tidak lengkap untuk divalidasi"

        gpu_len = gpu.length or 240.0
        case_max_len = case.max_gpu_length or 320.0
        safe_max_len = case_max_len - 10.0

        if gpu_len <= safe_max_len:
            return True, f"Panjang kartu grafis {gpu_len} mm muat di dalam casing berkapasitas maksimum {case_max_len} mm dengan ruang sisa minimal 10 mm"
        else:
            return (
                False,
                f"Kartu grafis {gpu.name} sepanjang {gpu_len} mm melebihi batas ruang aman casing {case.name} yang mendukung panjang maksimum {case_max_len} mm dengan margin 10 mm."
            )

    @staticmethod
    def check_cooler_case(cooler: CPUCooler, case: Case) -> Tuple[bool, str]:
        """Periksa apakah ukuran radiator liquid cooler muat di casing."""
        if not cooler or not case:
            return True, "Komponen tidak lengkap untuk divalidasi"

        if cooler.cooler_type == "liquid" and cooler.size:
            case_type_lower = (case.type or "").lower()
            if cooler.size >= 360:
                if "mini" in case_type_lower or "itx" in case_type_lower:
                    return (
                        False,
                        f"Radiator pendingin cair 360mm {cooler.name} tidak muat pada casing ringkas {case.name}."
                    )
            elif cooler.size >= 280:
                if "itx" in case_type_lower:
                    return (
                        False,
                        f"Radiator pendingin cair {cooler.size}mm {cooler.name} tidak muat pada casing Mini-ITX {case.name}."
                    )

        return True, "Ukuran pendingin kompatibel dengan casing"

    @staticmethod
    def check_vrm_cpu_motherboard(cpu: CPU, motherboard: Motherboard) -> Tuple[bool, str]:
        """
        Evaluasi kesesuaian kelas VRM Motherboard terhadap beban daya efektif prosesor.
        Mencegah pemasangan prosesor kelas berat (-K/-KF, Core i7/i9, Ultra 7/9, Ryzen 9, atau TDP efektif >= 95W)
        pada motherboard chipset paling dasar (H610, H810, H510, H470, H410, H310, A520, A320, A620).
        """
        if not cpu or not motherboard:
            return True, "Komponen tidak lengkap untuk divalidasi"

        mobo_name = (motherboard.name or "").upper()
        is_entry_board = bool(re.search(r"\b(?:H810|H610|H510|H470|H410|H310|A620|A520|A320)", mobo_name))
        if not is_entry_board:
            return True, "Regulator daya motherboard memadai untuk prosesor terpilih"

        eff_tdp = PowerManager.get_effective_cpu_tdp(cpu)
        cpu_low = (cpu.name or "").lower()
        is_heavy_cpu = (
            eff_tdp >= 95
            or any(tag in cpu_low for tag in ["core i7", "core i9", "ultra 7", "ultra 9", "ryzen 9"])
            or bool(re.search(r"\b\d{3,5}(?:k|kf|ks)\b", cpu_low))
        )
        if is_heavy_cpu:
            return (
                False,
                f"Regulator daya VRM pada motherboard kelas dasar {motherboard.name} kurang ideal untuk menopang beban penuh "
                f"prosesor {cpu.name} berdaya efektif {eff_tdp}W dan berisiko menurunkan performa akibat panas VRM. "
                f"Disarankan menggunakan motherboard seri B atau Z/X yang memiliki heatsink VRM memadai."
            )
        return True, "Beban daya prosesor sesuai untuk regulator daya motherboard"

    @staticmethod
    def check_cooler_cpu(cooler: CPUCooler, cpu: CPU) -> Tuple[bool, str]:
        """Periksa apakah kapasitas disipasi daya pendingin (TDP rating) memadai untuk beban TDP efektif CPU."""
        if not cooler or not cpu:
            return True, "Komponen tidak lengkap untuk divalidasi"

        cpu_tdp = PowerManager.get_effective_cpu_tdp(cpu)
        cooler_tdp = cooler.tdp_rating or (150 if cooler.cooler_type == "air" else 240)

        if cooler_tdp >= cpu_tdp:
            return True, f"Kapasitas pendingin {cooler_tdp}W mencukupi kebutuhan TDP efektif prosesor sebesar {cpu_tdp}W"
        else:
            return (
                False,
                f"Kapasitas pendingin kurang memadai: prosesor {cpu.name} memiliki TDP efektif {cpu_tdp}W, sedangkan {cooler.name} memiliki rating {cooler_tdp}W sehingga suhu kerja berisiko tinggi."
            )

    @staticmethod
    def check_motherboard_case(motherboard: Motherboard, case: Case) -> Tuple[bool, str]:
        """Periksa apakah form factor Motherboard (ATX, Micro ATX, Mini ITX) muat di Casing."""
        if not motherboard or not case:
            return True, "Komponen tidak lengkap untuk divalidasi"

        mobo_form = (motherboard.form_factor or "ATX").lower().strip()
        case_type = (case.type or "ATX Mid Tower").lower().strip()

        # Cek apakah tipe case ada di hirarki
        matched_case_category = None
        for key in CompatibilityEngine.FORM_FACTOR_HIERARCHY:
            if key in case_type:
                matched_case_category = key
                break

        if not matched_case_category:
            matched_case_category = "mid tower"

        supported_forms = CompatibilityEngine.FORM_FACTOR_HIERARCHY[matched_case_category]

        # Normalisasi
        is_supported = any(form in mobo_form for form in supported_forms)
        if is_supported:
            return True, f"Form factor motherboard {motherboard.form_factor} sesuai dengan casing {case.type}"
        else:
            return (
                False,
                f"Motherboard form factor {motherboard.form_factor} tidak dapat dipasang "
                f"pada casing bertipe {case.type}."
            )
