import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { 
  RotateCcw, 
  Share2, 
  Zap, 
  CheckCircle2, 
  AlertTriangle, 
  ArrowLeftRight, 
  Check, 
  X, 
  Layers, 
  Cpu, 
  Box, 
  HardDrive, 
  Wind,
  Wifi,
  Download,
  Info,
  Sliders
} from 'lucide-react';
import PowerIndicator from '../components/PowerIndicator';
import BudgetBar from '../components/BudgetBar';
import DiagnosisCard from '../components/DiagnosisCard';
import { 
  MOCK_DATABASE, 
  getUsdToIdr,
  formatExchangeRate,
  SECOND_HAND_DEPRECIATION,
  formatRupiah, 
  getRecommendation, 
  getComponents, 
  getDiagnosis, 
  normalizeComponent 
} from '../api/api';
import './Result.css';

const TYPE_ICONS = {
  cpu: Cpu,
  motherboard: Layers,
  vga: Zap,
  ram: Box,
  psu: Zap,
  storage: HardDrive,
  casing: Box,
  cooler: Wind,
  wireless: Wifi
};

const TYPE_LABELS = {
  cpu: 'Prosesor',
  motherboard: 'Motherboard',
  vga: 'Kartu Grafis',
  ram: 'Memori RAM',
  psu: 'Power Supply',
  storage: 'Penyimpanan',
  casing: 'Casing PC',
  cooler: 'Pendingin CPU',
  wireless: 'Adaptor Wi-Fi'
};

// Poin 16: Generator penjelasan dinamis ketika pengguna mengganti komponen lewat modal "Ganti"
const generateUpdatedExplanation = (swapType, comp, purpose, newEstPower, maxSafePower, currentComponents) => {
  const purposeLower = String(purpose || 'gaming').toLowerCase();
  const peakLoad = Math.round(newEstPower * 1.25);

  if (swapType === 'cpu') {
    const cores = Number(comp.cores || 4);
    const sock = String(comp.socket || 'Standar').toUpperCase();
    const rawBoost = comp.boost_clock || comp.speed || comp.core_clock || '3.5 GHz';
    const cleanClock = String(rawBoost).includes('None') ? `${comp.core_clock || 3.5} GHz` : rawBoost;
    const isLegacyOrEntry =
      cores <= 4 ||
      ['LGA1155', 'LGA1150', 'LGA1156', 'LGA775', 'LGA1151', 'FM2+', 'FM2', 'AM3+', 'AM3'].some(s => sock.includes(s));
    if (isLegacyOrEntry) {
      return `${comp.name} memiliki ${cores} core, kecepatan ${cleanClock}, soket ${comp.socket || 'standar'}, dan TDP ${comp.tdp || 65}W. Dipilih untuk menekan total biaya pada komputasi harian bersama motherboard ${currentComponents.motherboard?.name || 'terpilih'}, dengan estimasi beban puncak sistem ${peakLoad}W di bawah batas daya rumah ${maxSafePower}W.`;
    }
    return `${comp.name} hadir dengan ${cores} core, kecepatan hingga ${cleanClock}, soket ${comp.socket || 'standar'}, serta TDP ${comp.tdp || 65}W. Sesuai dengan soket pada ${currentComponents.motherboard?.name || 'motherboard terpilih'} dan menjaga estimasi beban puncak ${peakLoad}W di bawah batas daya rumah ${maxSafePower}W.`;
  }
  if (swapType === 'motherboard') {
    return `${comp.name} menggunakan soket ${comp.socket || currentComponents.cpu?.socket || 'standar'} dengan dukungan memori ${comp.ram_type || comp.ddr_type || 'DDR4'} dan ukuran ${comp.form_factor || 'ATX'}. ${comp.has_wifi ? 'Unit ini sudah menyertakan modul Wi-Fi bawaan.' : 'Konektivitas jaringan menggunakan port kabel LAN bawaan.'}`;
  }
  if (swapType === 'ram') {
    return `${comp.name} berkapasitas ${comp.capacity || '16 GB'} bertipe ${comp.type || 'DDR4'} ${comp.speed || '3200 MHz'} dengan konfigurasi ${comp.modules || 'dual-channel'}, sesuai dengan spesifikasi slot memori pada ${currentComponents.motherboard?.name || 'motherboard'}.`;
  }
  if (swapType === 'vga') {
    const psuWatt = currentComponents.psu?.wattage || 550;
    return `${comp.name} memiliki memori ${comp.vram || '8 GB'} VRAM, TDP ${comp.tdp || 120}W, dan panjang fisik ${comp.length_mm || 240} mm untuk kebutuhan ${purpose || 'sistem Anda'}. Dimensinya muat di dalam casing ${currentComponents.casing?.name || 'terpilih'}, sesuai kapasitas PSU ${psuWatt}W, dan estimasi beban puncak ${peakLoad}W berada di bawah batas daya rumah ${maxSafePower}W.`;
  }
  if (swapType === 'psu') {
    return `${comp.name} berkapasitas ${comp.wattage || 550}W dengan sertifikasi ${comp.efficiency || '80+ Bronze'} tipe ${comp.modular_text || 'Non-Modular'} menyediakan ruang cadangan daya di atas konsumsi dasar ${newEstPower}W dan estimasi beban puncak ${peakLoad}W.`;
  }
  if (swapType === 'storage') {
    return `${comp.name} berkapasitas ${comp.capacity || '512 GB'} bertipe ${comp.type || 'SSD NVMe'} dipilih sebagai media penyimpanan utama untuk kebutuhan ${purposeLower}.`;
  }
  if (swapType === 'casing') {
    return `Casing ${comp.name} bertipe ${comp.form_factor || comp.type || 'Mid Tower'} mendukung ukuran motherboard ${currentComponents.motherboard?.form_factor || 'ATX'} serta ruang kartu grafis hingga ${comp.max_gpu_length || 320} mm.`;
  }
  if (swapType === 'cooler') {
    return `${comp.name} berjenis ${comp.cooler_category_label || comp.type || 'pendingin udara'} memiliki rating pelepasan panas ${comp.tdp_rating || 150}W untuk menopang suhu kerja prosesor ${currentComponents.cpu?.name || ''}.`;
  }
  return `Komponen ${comp.name} dipilih pengguna dan sesuai dengan spesifikasi komponen lainnya dalam rakitan ini.`;
};

const Result = () => {
  const location = useLocation();
  const navigate = useNavigate();

  const [recommendation, setRecommendation] = useState(null);
  const [loading, setLoading] = useState(true);

  // Swap Modal State
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [swapType, setSwapType] = useState(null);
  const [swapCheaperOnly, setSwapCheaperOnly] = useState(false);
  const [swapCandidates, setSwapCandidates] = useState([]);
  const [loadingSwap, setLoadingSwap] = useState(false);

  // Poin 10 (Revisi 3): State Simulasi Perbandingan Harga Second-Hand vs Baru
  const [secondHandConfig, setSecondHandConfig] = useState(() => {
    const fromState = location.state?.builderParams?.second_hand_sim;
    if (fromState && typeof fromState === 'object') return fromState;
    try {
      const saved = sessionStorage.getItem('mr_second_hand_sim');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      // ignore
    }
    return {
      enabled: false,
      mode: 'new', // 'new' | 'custom' | 'full_second'
      selectedCategories: {
        cpu: true,
        vga: true,
        ram: true,
        motherboard: false,
        casing: true,
        cooler: false,
        storage: false,
        psu: false
      }
    };
  });

  const updateSecondHandConfig = (updater) => {
    setSecondHandConfig((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      try {
        sessionStorage.setItem('mr_second_hand_sim', JSON.stringify(next));
      } catch (e) {
        // ignore
      }
      return next;
    });
  };

  // Toast Notification & Live Exchange Rate Tick
  const [toastMessage, setToastMessage] = useState('');
  const [, setRateTick] = useState(0);

  useEffect(() => {
    const onRateUpdate = () => setRateTick((t) => t + 1);
    window.addEventListener('mr-exchange-rate-updated', onRateUpdate);
    return () => window.removeEventListener('mr-exchange-rate-updated', onRateUpdate);
  }, []);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 4000);
  };

  useEffect(() => {
    if (swapModalOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [swapModalOpen]);

  useEffect(() => {
    if (location.state?.recommendation) {
      setRecommendation(location.state.recommendation);
      setLoading(false);
      return;
    }

    const saved = sessionStorage.getItem('mr_last_recommendation');
    if (saved) {
      try {
        setRecommendation(JSON.parse(saved));
        setLoading(false);
        return;
      } catch (e) {
        console.error(e);
      }
    }

    const fetchDefault = async () => {
      try {
        const defaultRec = await getRecommendation({
          home_power: 900,
          heavy_appliances: false,
          purpose: 'Gaming',
          storage_need: 'speed',
          budget: 800
        });
        setRecommendation(defaultRec);
      } catch (e) {
        console.error('Failed to load recommendation fallback:', e);
      } finally {
        setLoading(false);
      }
    };
    fetchDefault();
  }, [location.state]);

  if (loading) {
    return (
      <div className="container result-loading-screen">
        <div className="spinner"></div>
        <h2>Menyusun Konfigurasi PC...</h2>
        <p>Memeriksa kecocokan soket, dimensi fisik, anggaran, dan kapasitas daya listrik rumah.</p>
      </div>
    );
  }

  if (!recommendation) {
    return (
      <div className="container result-loading-screen">
        <h2>Rekomendasi Belum Tersedia</h2>
        <p>Silakan gunakan halaman Rakit PC untuk menyusun konfigurasi sesuai kebutuhan Anda.</p>
        <button className="btn btn-primary" onClick={() => navigate('/builder')}>
          Mulai Rakit PC
        </button>
      </div>
    );
  }

  const {
    purpose,
    target_budget,
    total_price,
    estimated_power,
    home_power,
    max_safe_power,
    power_status,
    power_warning_text,
    components = {},
    explanations = {},
    diagnosis = {}
  } = recommendation;

  // Poin 17 & Poin 20: Hitung akurat Beban Kerja Normal (TDP Sistem) & Beban Puncak (+25%)
  const cpuTdpNow = Number(components.cpu?.tdp || 65);
  const gpuTdpNow = Number(components.vga?.tdp || 0);
  const accurateEstimatedPower = components.cpu ? (cpuTdpNow + gpuTdpNow + 50) : Number(estimated_power || 250);
  const estimatedPeakPower = Math.round(accurateEstimatedPower * 1.25);

  // Poin 16 & Poin 22: Filter kandidat pengganti secara ketat (kompatibilitas + daya PSU + daya rumah + deduplikasi nama)
  const filterCompatibleCandidates = (typeKey, rawList) => {
    const curCpu = components.cpu;
    const curMobo = components.motherboard;
    const curRam = components.ram;
    const curGpu = components.vga;
    const curPsu = components.psu;
    const curCase = components.casing;
    const curCooler = components.cooler;
    const purposeLower = String(purpose || 'gaming').toLowerCase();

    const seenNames = new Set();

    const filtered = rawList.filter((item) => {
      if (!item || Number(item.price || 0) <= 0) return false;

      // Poin 22: Deduplikasi nama produk agar tidak ada item kembar di modal Ganti
      const normNameKey = `${String(item.name || '').trim().toLowerCase()}|${String(item.chipset || '').trim().toLowerCase()}`;
      if (seenNames.has(normNameKey)) return false;

      if (typeKey === 'cpu') {
        if (curMobo?.socket && item.socket && String(item.socket).toUpperCase() !== String(curMobo.socket).toUpperCase()) {
          return false;
        }
        if (curCpu?.brand && item.brand && String(item.brand).toLowerCase() !== String(curCpu.brand).toLowerCase()) {
          return false;
        }
        // Jika sistem saat ini tanpa VGA eksternal (APU), jangan tawarkan CPU seri F/Non-iGPU kecuali ada VGA
        if (!curGpu && item.has_igpu === false) {
          return false;
        }
        seenNames.add(normNameKey);
        return true;
      }

      if (typeKey === 'motherboard') {
        if (curCpu?.socket && item.socket && String(item.socket).toUpperCase() !== String(curCpu.socket).toUpperCase()) {
          return false;
        }
        const curRamType = String(curRam?.type || curRam?.speed_type || '').toUpperCase();
        const itemRamType = String(item.ram_type || item.ddr_type || '').toUpperCase();
        if (curRamType && itemRamType && curRamType !== itemRamType) {
          return false;
        }
        seenNames.add(normNameKey);
        return true;
      }

      if (typeKey === 'ram') {
        const moboDdr = String(curMobo?.ram_type || curMobo?.ddr_type || '').toUpperCase();
        const itemDdr = String(item.type || item.speed_type || '').toUpperCase();
        if (moboDdr && itemDdr && moboDdr !== itemDdr) {
          return false;
        }
        if ((purposeLower === 'editing' || purposeLower === 'gaming') && (moboDdr === 'DDR4' || moboDdr === 'DDR5')) {
          const itemMhz = Number(item.speed_mhz || parseInt(String(item.speed || '').replace(/[^0-9]/g, ''), 10) || 0);
          if (moboDdr === 'DDR4' && itemMhz > 0 && itemMhz < 2666) {
            return false;
          }
        }
        seenNames.add(normNameKey);
        return true;
      }

      if (typeKey === 'vga') {
        const maxCaseLen = Number(curCase?.max_gpu_length || 330);
        const gpuLen = Number(item.length_mm || item.length || 240);
        if (gpuLen > maxCaseLen) return false;

        // Poin 16: Untuk Gaming/Editing, blokir VGA display adapter kuno (< 4GB VRAM atau GT 710/730/210/610/1030)
        const vramNum = parseInt(String(item.vram || item.memory || '0').replace(/[^0-9]/g, ''), 10) || 0;
        const fullText = `${item.name || ''} ${item.chipset || ''}`.toLowerCase();
        if (purposeLower === 'gaming' || purposeLower === 'editing') {
          if (vramNum < 4) return false;
          if (/gt\s*(710|730|210|610|1030)/i.test(fullText)) return false;
        }

        const cpuTdp = Number(curCpu?.tdp || 65);
        const newSysTdp = cpuTdp + Number(item.tdp || 120) + 50;
        const maxPeakAllowed = Number(max_safe_power || 450);
        const psuCap = Number(curPsu?.wattage || 550);

        // Wajib aman bagi kapasitas PSU saat ini (1.30x) & batas aman listrik rumah (1.25x)
        if (Math.round(newSysTdp * 1.25) > maxPeakAllowed) return false;
        if (Math.round(newSysTdp * 1.30) > psuCap) return false;
        seenNames.add(normNameKey);
        return true;
      }

      if (typeKey === 'psu') {
        // Poin 16: Wajib bersertifikasi 80+ resmi (Bronze / Gold / Platinum / Titanium)
        const effText = String(item.efficiency || '').toLowerCase();
        const hasValid80Plus = ['bronze', 'gold', 'platinum', 'titanium'].some(cert => effText.includes(cert));
        if (!hasValid80Plus) return false;

        const minReqWatt = Math.round(accurateEstimatedPower * 1.30);
        const maxAllowedWattByHome = Math.max(650, Number(max_safe_power || 450) + 150);
        const itemWatt = Number(item.wattage || 0);
        if (itemWatt < minReqWatt) return false;
        if (itemWatt > maxAllowedWattByHome) return false;
        seenNames.add(normNameKey);
        return true;
      }

      if (typeKey === 'storage') {
        const isSsd = String(item.raw_storage_type || item.type || '').toUpperCase().includes('SSD');
        if (!isSsd) return false;
        seenNames.add(normNameKey);
        return true;
      }

      if (typeKey === 'casing') {
        const gpuLen = Number(curGpu?.length_mm || curGpu?.length || 240);
        if (Number(item.max_gpu_length || 320) < gpuLen + 10) return false;
        const moboFf = String(curMobo?.form_factor || 'ATX').toLowerCase();
        const caseType = String(item.type || '').toLowerCase();
        if (moboFf === 'atx' && (caseType.includes('micro') || caseType.includes('mini'))) {
          return false;
        }
        if (moboFf.includes('micro') && (caseType.includes('itx') || caseType.includes('htpc'))) {
          return false;
        }
        if (curCooler?.cooler_type === 'liquid' && curCooler?.size) {
          const radSize = Number(curCooler.size);
          if (radSize >= 360 && (caseType.includes('mini') || caseType.includes('itx') || caseType.includes('htpc'))) {
            return false;
          }
          if (radSize >= 280 && (caseType.includes('itx') || caseType.includes('htpc'))) {
            return false;
          }
        }
        seenNames.add(normNameKey);
        return true;
      }

      if (typeKey === 'cooler') {
        const cpuTdp = Number(curCpu?.tdp || 65);
        if (Number(item.tdp_rating || item.tdp || 120) < cpuTdp) return false;
        if (item.cooler_type === 'liquid' && item.size && curCase?.type) {
          const caseType = String(curCase.type || '').toLowerCase();
          const radSize = Number(item.size);
          if (radSize >= 360 && (caseType.includes('mini') || caseType.includes('itx') || caseType.includes('htpc'))) {
            return false;
          }
          if (radSize >= 280 && (caseType.includes('itx') || caseType.includes('htpc'))) {
            return false;
          }
        }
        seenNames.add(normNameKey);
        return true;
      }

      seenNames.add(normNameKey);
      return true;
    });

    if (typeKey === 'ram') {
      const moboDdr = String(curMobo?.ram_type || curMobo?.ddr_type || '').toUpperCase();
      if ((purposeLower === 'editing' || purposeLower === 'gaming') && (moboDdr === 'DDR4' || moboDdr === 'DDR5')) {
        const getRamGb = (r) => Number(r.total_gb || parseInt(String(r.capacity || '0').replace(/[^0-9]/g, ''), 10) || 0);
        const preferred16Plus = filtered.filter((r) => getRamGb(r) >= 16);
        if (preferred16Plus.length > 0) {
          return preferred16Plus;
        }
      }
    }

    return filtered;
  };

  // Poin 9 (Revisi 3): Swap Component Handler dengan dukungan mode Khusus "Lebih Hemat" (cheaperOnly)
  const openSwapModal = async (type, options = {}) => {
    const cheaperOnly = Boolean(options.cheaperOnly);
    setSwapType(type);
    setSwapCheaperOnly(cheaperOnly);
    setSwapModalOpen(true);
    setLoadingSwap(true);

    const currentItem = components[type];
    const currentPriceUsd = Number(currentItem?.price || 0);

    try {
      const extraFilters = { page_size: 80 };
      if (type === 'cpu' && components.motherboard?.socket) {
        extraFilters.socket = components.motherboard.socket;
      }
      if (type === 'motherboard') {
        if (components.cpu?.socket) extraFilters.socket = components.cpu.socket;
        if (components.ram?.type) extraFilters.ddr_type = components.ram.type;
      }
      if (type === 'ram' && components.motherboard?.ram_type) {
        extraFilters.ddr_type = components.motherboard.ram_type;
      }

      const data = await getComponents(type, 1, '', cheaperOnly ? 'price_asc' : 'popularity', extraFilters);
      const rawItems = data.items?.length ? data.items : (MOCK_DATABASE[type] || []).map(i => normalizeComponent(i, type));
      let compatible = filterCompatibleCandidates(type, rawItems);

      if (cheaperOnly && currentPriceUsd > 0) {
        // Poin 9: Hanya tampilkan kandidat yang kompatibel dan memiliki harga LEBIH RENDAH dari komponen saat ini
        compatible = compatible
          .filter(c => Number(c.price || 0) > 0 && Number(c.price) < currentPriceUsd && String(c.id) !== String(currentItem?.id))
          .sort((a, b) => Number(b.price) - Number(a.price)); // Urutkan dari kualitas terdekat di bawah harga saat ini hingga paling hemat
      } else if (currentItem && !compatible.some(c => String(c.id) === String(currentItem.id))) {
        // Pastikan komponen yang sedang dipakai tetap tampil di daftar paling atas pada mode normal
        compatible = [currentItem, ...compatible];
      }

      setSwapCandidates(compatible.slice(0, 30));
    } catch (e) {
      let fallback = filterCompatibleCandidates(
        type,
        (MOCK_DATABASE[type] || []).map(i => normalizeComponent(i, type))
      );
      if (cheaperOnly && currentPriceUsd > 0) {
        fallback = fallback.filter(c => Number(c.price || 0) > 0 && Number(c.price) < currentPriceUsd);
      }
      setSwapCandidates(fallback);
    } finally {
      setLoadingSwap(false);
    }
  };

  // Poin 10 (Revisi 3): Kalkulasi Simulasi Perbandingan Harga Baru vs Barang Second Layak Pakai
  const currentRate = getUsdToIdr();
  const secondHandSummary = (() => {
    let totalNewIdr = 0;
    let totalSimulatedIdr = 0;
    const perPart = {};

    for (const [key, item] of Object.entries(components || {})) {
      if (!item || item.is_owned || item.is_stock_cooler) {
        perPart[key] = { isSecond: false, newIdr: 0, secondIdr: 0, savedIdr: 0, depPercent: 0 };
        continue;
      }
      const newIdr = item.price_idr || Math.round((Number(item.price) || 0) * currentRate);
      totalNewIdr += newIdr;

      const depRate = SECOND_HAND_DEPRECIATION[key]?.rate || 0;
      const isCategorySelected =
        key !== 'psu' &&
        secondHandConfig.mode !== 'new' &&
        (secondHandConfig.mode === 'full_second' || Boolean(secondHandConfig.selectedCategories?.[key]));

      if (secondHandConfig.enabled && isCategorySelected && depRate > 0) {
        const secondIdr = Math.round((newIdr * (1 - depRate)) / 5000) * 5000;
        const savedIdr = Math.max(0, newIdr - secondIdr);
        totalSimulatedIdr += secondIdr;
        perPart[key] = {
          isSecond: true,
          newIdr,
          secondIdr,
          savedIdr,
          depPercent: Math.round(depRate * 100),
          note: SECOND_HAND_DEPRECIATION[key]?.note || ''
        };
      } else {
        totalSimulatedIdr += newIdr;
        perPart[key] = { isSecond: false, newIdr, secondIdr: newIdr, savedIdr: 0, depPercent: 0 };
      }
    }

    return {
      totalNewIdr,
      totalSimulatedIdr,
      totalSecondPriceUsd: Number((totalSimulatedIdr / currentRate).toFixed(2)),
      totalSavedIdr: Math.max(0, totalNewIdr - totalSimulatedIdr),
      perPart
    };
  })();

  const isSecondHandModeActive = Boolean(
    secondHandConfig?.enabled &&
    secondHandConfig?.mode !== 'new' &&
    secondHandSummary.totalSavedIdr > 0
  );
  const effectiveBudgetBarCostUsd = isSecondHandModeActive
    ? secondHandSummary.totalSecondPriceUsd
    : total_price;

  const handleSelectAlternative = async (newComp) => {
    const normalizedComp = normalizeComponent(newComp, swapType);
    const updatedComponents = { ...components, [swapType]: normalizedComp };

    // Recalculate total price (menghormati komponen yang berstatus is_owned = Rp 0)
    const newTotal = Number(
      Object.values(updatedComponents)
        .filter(Boolean)
        .reduce((sum, item) => sum + (item.is_owned ? 0 : (Number(item.price) || 0)), 0)
        .toFixed(2)
    );

    // Recalculate power
    const cpuTdp = Number(updatedComponents.cpu?.tdp || 65);
    const gpuTdp = Number(updatedComponents.vga?.tdp || 0);
    const newEstPower = cpuTdp + gpuTdp + 50;
    const newPeakLoad = Math.round(newEstPower * 1.25);
    const safeCeiling = Number(max_safe_power || 450);
    const psuWatt = Number(updatedComponents.psu?.wattage || 550);
    const minPsuReq = Math.round(newEstPower * 1.30);

    // Poin 16: Perbarui teks penjelasan (Alasan Pemilihan) secara dinamis sesuai komponen baru!
    const updatedExplanations = {
      ...explanations,
      [swapType]: generateUpdatedExplanation(
        swapType,
        normalizedComp,
        purpose,
        newEstPower,
        safeCeiling,
        updatedComponents
      )
    };

    let updatedDiagnosis = { ...diagnosis };
    let diagRes = null;
    const hasHeavyAppliancesVal = Boolean(
      recommendation?.has_heavy_appliances ?? location.state?.builderParams?.heavy_appliances ?? false
    );
    try {
      const diagReq = {
        cpu_id: typeof updatedComponents.cpu?.id === 'number' ? updatedComponents.cpu.id : null,
        motherboard_id: typeof updatedComponents.motherboard?.id === 'number' ? updatedComponents.motherboard.id : null,
        ram_id: typeof updatedComponents.ram?.id === 'number' ? updatedComponents.ram.id : null,
        gpu_id: typeof updatedComponents.vga?.id === 'number' ? updatedComponents.vga.id : null,
        psu_id: typeof updatedComponents.psu?.id === 'number' ? updatedComponents.psu.id : null,
        case_id: typeof updatedComponents.casing?.id === 'number' ? updatedComponents.casing.id : null,
        cooler_id: typeof updatedComponents.cooler?.id === 'number' ? updatedComponents.cooler.id : null,
        storage_id: typeof updatedComponents.storage?.id === 'number' ? updatedComponents.storage.id : null,
        home_power_watt: Number(home_power || 900),
        has_heavy_appliances: hasHeavyAppliancesVal
      };
      diagRes = await getDiagnosis(diagReq);
    } catch (e) {
      // Fallback local validation
    }

    const effectiveEstPower = Number(diagRes?.total_tdp || newEstPower);
    const effectiveMinPsuReq = Number(diagRes?.power_analysis?.recommended_psu_wattage || minPsuReq);
    const effectiveSafeCeiling = Number(diagRes?.power_analysis?.power_ceiling_watt || safeCeiling);
    const effectivePeakLoad = Math.round(effectiveEstPower * 1.25);

    const socketOk = !updatedComponents.cpu?.socket || !updatedComponents.motherboard?.socket ||
      String(updatedComponents.cpu.socket).toUpperCase() === String(updatedComponents.motherboard.socket).toUpperCase();
    const ramOk = !updatedComponents.ram?.type || !updatedComponents.motherboard?.ram_type ||
      String(updatedComponents.ram.type).toUpperCase() === String(updatedComponents.motherboard.ram_type).toUpperCase();
    const coolerTdpVal = Number(updatedComponents.cooler?.tdp_rating || 120);
    const coolerOk = !updatedComponents.cooler || !updatedComponents.cpu || coolerTdpVal >= cpuTdp;
    const moboFf = String(updatedComponents.motherboard?.form_factor || '').toLowerCase();
    const caseTypeStr = String(updatedComponents.casing?.type || updatedComponents.casing?.form_factor || '').toLowerCase();
    const gpuLenVal = Number(updatedComponents.vga?.length_mm || updatedComponents.vga?.length || 0);
    const caseMaxGpu = Number(updatedComponents.casing?.max_gpu_length || 320);
    const moboFitsCase =
      !moboFf ||
      !caseTypeStr ||
      !(
        (moboFf === 'atx' && (caseTypeStr.includes('micro') || caseTypeStr.includes('mini'))) ||
        (moboFf.includes('micro') && (caseTypeStr.includes('itx') || caseTypeStr.includes('htpc')))
      );
    const gpuFitsCase = !gpuLenVal || !updatedComponents.casing || (gpuLenVal + 10 <= caseMaxGpu);
    const caseOk = moboFitsCase && gpuFitsCase;
    const psuOk = psuWatt >= effectiveMinPsuReq;
    const plnOk = diagRes?.power_analysis?.is_safe !== undefined
      ? Boolean(diagRes.power_analysis.is_safe)
      : (effectivePeakLoad <= effectiveSafeCeiling);

    const serverIssues = Array.isArray(diagRes?.issues) ? diagRes.issues : [];
    const coolerIssue = serverIssues.find((iss) => String(iss.component_a || '').toLowerCase().includes('cooler'));

    updatedDiagnosis = {
      socket_match: {
        status: socketOk ? 'pass' : 'error',
        label: 'Kecocokan Soket CPU dan Motherboard',
        message: socketOk
          ? `Soket ${updatedComponents.cpu?.socket || 'standar'} pada ${updatedComponents.cpu?.name} sesuai dengan soket pada ${updatedComponents.motherboard?.name}.`
          : `Soket tidak sesuai antara ${updatedComponents.cpu?.name} dan ${updatedComponents.motherboard?.name}.`
      },
      ram_support: {
        status: ramOk ? 'pass' : 'error',
        label: 'Kesesuaian Generasi Memori RAM',
        message: ramOk
          ? `Memori ${updatedComponents.ram?.type} sesuai dengan slot memori ${updatedComponents.motherboard?.ram_type} pada motherboard.`
          : `Generasi memori RAM tidak sesuai dengan slot pada motherboard.`
      },
      cooler_tdp: {
        status: (coolerOk && !coolerIssue) ? 'pass' : 'warning',
        label: 'Kapasitas Termal Pendingin CPU',
        message: coolerIssue
          ? coolerIssue.message
          : (coolerOk
              ? `${updatedComponents.cooler?.name || 'Pendingin standar'} dengan rating ${coolerTdpVal}W mencukupi TDP efektif prosesor ${updatedComponents.cpu?.name || ''} sebesar ${cpuTdp}W.`
              : `Rating termal ${updatedComponents.cooler?.name} sebesar ${coolerTdpVal}W berada di bawah TDP prosesor sebesar ${cpuTdp}W.`)
      },
      psu_wattage: {
        status: psuOk ? 'pass' : 'warning',
        label: 'Kapasitas Daya Power Supply',
        message: `Power supply ${psuWatt}W mencukupi konsumsi sistem ${effectiveEstPower}W dengan batas minimum yang disarankan sebesar ${effectiveMinPsuReq}W.`
      },
      power_household: {
        status: plnOk ? 'pass' : 'error',
        label: 'Kesesuaian Daya Listrik Rumah',
        message: diagRes?.power_analysis?.power_warning || (plnOk
          ? `Konsumsi dasar ${effectiveEstPower}W dan estimasi beban puncak ${effectivePeakLoad}W berada di bawah batas daya rumah ${effectiveSafeCeiling}W pada instalasi ${home_power} VA.`
          : `Estimasi beban puncak ${effectivePeakLoad}W melampaui batas aman daya rumah ${effectiveSafeCeiling}W.`)
      },
      case_form_factor: {
        status: caseOk ? 'pass' : 'error',
        label: 'Kesesuaian Dimensi Casing dan Komponen',
        message: caseOk
          ? `Casing ${updatedComponents.casing?.name || 'terpilih'} mendukung motherboard ${updatedComponents.motherboard?.form_factor || 'ATX'} beserta ruang kartu grafis.`
          : `Ukuran casing ${updatedComponents.casing?.name} tidak sesuai dengan dimensi motherboard atau kartu grafis.`
      }
    };

    if (updatedComponents.cpu && updatedComponents.vga && Number(updatedComponents.cpu.cores || 4) <= 4 && Number(updatedComponents.vga.price || 0) > 250) {
      updatedDiagnosis.cpu_gpu_balance = {
        status: 'warning',
        label: 'Proporsi Prosesor dan Kartu Grafis',
        message: `Prosesor ${updatedComponents.cpu.name} dengan ${updatedComponents.cpu.cores} core dipadukan dengan kartu grafis ${updatedComponents.vga.name}, sehingga kinerja pada aplikasi berat prosesor dapat terbatas.`
      };
    }

    const newPowerStatus = !plnOk ? 'danger' : (effectiveSafeCeiling - effectivePeakLoad < 50 ? 'warning' : 'safe');

    const updated = {
      ...recommendation,
      components: updatedComponents,
      explanations: updatedExplanations,
      total_price: newTotal,
      total_price_idr: Math.round(newTotal * getUsdToIdr()),
      estimated_power: effectiveEstPower,
      has_heavy_appliances: hasHeavyAppliancesVal,
      power_status: newPowerStatus,
      diagnosis: updatedDiagnosis
    };

    setRecommendation(updated);
    sessionStorage.setItem('mr_last_recommendation', JSON.stringify(updated));
    setSwapModalOpen(false);
    showToast(`Komponen ${TYPE_LABELS[swapType]} berhasil diganti ke ${normalizedComp.name} & alasan pemilihan diperbarui!`);
  };

  // Poin 15: Fungsionalkan tombol "Bagikan" menggunakan ekspor Laporan PDF & Web Share
  const handleSharePdfBuild = async () => {
    const prevTitle = document.title;
    const cleanPurpose = String(purpose || 'PC').replace(/\s+/g, '-');
    document.title = `Laporan-Rakitan-MR-Komputer-${cleanPurpose}`;

    const rateNow = getUsdToIdr();
    const partLines = Object.entries(components)
      .filter(([, item]) => Boolean(item))
      .map(([key, item]) => `- ${TYPE_LABELS[key] || key}: ${item.name} — ${formatRupiah(item.price_idr || Math.round((item.price || 0) * rateNow))}`)
      .join('\n');

    const shareSummary = [
      `LAPORAN REKOMENDASI RAKITAN PC — MR-KOMPUTER — ${purpose}`,
      `Total Estimasi: ${formatRupiah((total_price || 0) * rateNow)} • Setara $${total_price} USD`,
      `Instalasi Listrik: ${home_power} VA • Batas Aman Daya PC: ${max_safe_power}W`,
      `Konsumsi Dasar: ${accurateEstimatedPower}W | Estimasi Beban Puncak: ${estimatedPeakPower}W`,
      ``,
      `Komponen Terpilih:`,
      partLines
    ].join('\n');

    if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(shareSummary);
      } catch (err) {
        // Ignore clipboard error
      }
    }

    if (navigator.share) {
      try {
        await navigator.share({
          title: `Laporan Rakitan PC MR-Komputer (${purpose})`,
          text: shareSummary
        });
      } catch (err) {
        // User cancelled share sheet or fallback to PDF print
      }
    }

    showToast('Pilih "Save as PDF / Simpan sebagai PDF" pada dialog cetak untuk membagikan file PDF rakitan Anda!');
    setTimeout(() => {
      window.print();
      document.title = prevTitle;
    }, 250);
  };

  const handleDownloadPdf = () => {
    const prevTitle = document.title;
    const cleanPurpose = String(purpose || 'PC').replace(/\s+/g, '-');
    document.title = `Laporan-Rakitan-MR-Komputer-${cleanPurpose}`;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 500);
  };

  return (
    <div className="result-page fade-in">
      <div className="container">
        {/* Print-Only Formal Header for PDF Report */}
        <div className="print-only-report-header">
          <h1>LAPORAN REKOMENDASI RAKITAN PC — MR-KOMPUTER</h1>
          <p>Sistem Pendukung Keputusan Rakit PC Berbasis Kompatibilitas & Daya Listrik Rumah</p>
          <div className="print-meta-summary">
            <span><strong>Keperluan:</strong> {purpose}</span>
            <span><strong>Daya Rumah:</strong> {home_power} VA • Batas Aman PC {max_safe_power}W</span>
            <span><strong>Konsumsi Dasar:</strong> {accurateEstimatedPower}W • Beban Puncak {estimatedPeakPower}W</span>
            <span><strong>Total Estimasi Biaya:</strong> {formatRupiah((total_price || 0) * getUsdToIdr())} • Setara ${total_price} USD</span>
          </div>
        </div>

        {/* Header Title & Actions (Poin 15: Tombol Simpan dihapus, Bagikan difungsikan sebagai Bagikan PDF) */}
        <div className="result-header">
          <div>
            <div className="result-badge-row">
              <span className="badge badge-primary">Hasil Rekomendasi MR-Komputer</span>
              <span className="badge badge-success">Keperluan: {purpose}</span>
            </div>
            <h1 className="result-title">Rekomendasi Konfigurasi PC Anda</h1>
            <p className="result-subtitle">
              Konfigurasi berikut disusun berdasarkan kecocokan spesifikasi antar-komponen, alokasi anggaran, dan batas kapasitas daya listrik rumah Anda.
            </p>
          </div>

          <div className="result-top-actions no-print">
            <button className="btn btn-primary" onClick={handleDownloadPdf}>
              <Download size={16} />
              <span>Unduh PDF</span>
            </button>
            <button className="btn btn-outline" onClick={handleSharePdfBuild}>
              <Share2 size={16} />
              <span>Bagikan PDF</span>
            </button>
            <button className="btn btn-outline" onClick={() => navigate('/builder?edit=true&step=3')}>
              <Sliders size={16} />
              <span>Ubah Kriteria</span>
            </button>
            <button className="btn btn-outline" onClick={() => navigate('/builder')}>
              <RotateCcw size={16} />
              <span>Rakit Ulang</span>
            </button>
          </div>
        </div>

        {/* Power Safety & Budget Metric Grid */}
        <div className="result-metric-grid">
          <div className="metric-col">
            <PowerIndicator 
              estimatedWatts={accurateEstimatedPower}
              peakWatts={estimatedPeakPower}
              homePower={home_power}
              maxSafeWatts={max_safe_power}
              title="Analisis Beban Daya Listrik Rumah"
            />
          </div>

          <div className="metric-col">
            <BudgetBar 
              totalCost={effectiveBudgetBarCostUsd}
              targetBudget={target_budget}
              components={components}
              onOpenSwap={openSwapModal}
              isSecondHandActive={isSecondHandModeActive}
            />
          </div>
        </div>

        {/* Warning Text Banner if power status warning or danger */}
        {power_warning_text && (
          <div className={`power-alert-banner alert-${power_status}`}>
            {power_status === 'danger' ? (
              <AlertTriangle className="alert-icon" size={24} />
            ) : (
              <CheckCircle2 className="alert-icon" size={24} />
            )}
            <div className="alert-content">
              <strong>Status Kelistrikan Sistem:</strong>
              <p>{power_warning_text}</p>
            </div>
          </div>
        )}

        {/* Poin 10 (Revisi 3): Panel Ringkasan & Toggle Simulasi Harga Komponen Baru vs Bekas */}
        <div className="result-secondhand-panel card no-print">
          <div className="result-sh-header">
            <div>
              <div className="result-sh-title-row">
                <span className="badge badge-primary">Simulasi Biaya</span>
                <h3>Simulasi Perbandingan Harga Komponen Baru dan Bekas</h3>
              </div>
              <p className="result-sh-sub">
                Bandingkan estimasi anggaran apabila sebagian komponen dibeli dalam kondisi bekas di pasar sekunder. <strong>Power supply tetap dikunci baru</strong> untuk menjaga kestabilan suplai arus listrik ke seluruh komponen.
              </p>
            </div>

            <div className="result-sh-mode-buttons">
              <button
                type="button"
                className={`sh-mode-btn ${!secondHandConfig.enabled || secondHandConfig.mode === 'new' ? 'active' : ''}`}
                onClick={() => updateSecondHandConfig(prev => ({ ...prev, enabled: false, mode: 'new' }))}
              >
                Semua Baru
              </button>
              <button
                type="button"
                className={`sh-mode-btn ${secondHandConfig.enabled && secondHandConfig.mode === 'custom' ? 'active' : ''}`}
                onClick={() => updateSecondHandConfig(prev => ({ ...prev, enabled: true, mode: 'custom' }))}
              >
                Kombinasi Baru & Bekas
              </button>
              <button
                type="button"
                className={`sh-mode-btn ${secondHandConfig.enabled && secondHandConfig.mode === 'full_second' ? 'active' : ''}`}
                onClick={() => updateSecondHandConfig(prev => ({ ...prev, enabled: true, mode: 'full_second' }))}
              >
                Maksimalkan Opsi Bekas
              </button>
            </div>
          </div>

          {secondHandConfig.enabled && secondHandConfig.mode !== 'new' && (
            <div className="result-sh-body fade-in">
              {secondHandConfig.mode === 'custom' && (
                <div className="result-sh-chips-row">
                  {[
                    { key: 'cpu', label: 'Prosesor -22%' },
                    { key: 'vga', label: 'Kartu Grafis -28%' },
                    { key: 'ram', label: 'Memori RAM -20%' },
                    { key: 'motherboard', label: 'Motherboard -25%' },
                    { key: 'casing', label: 'Casing -30%' },
                    { key: 'cooler', label: 'Pendingin -30%' },
                    { key: 'storage', label: 'SSD -25% • Kesehatan ≥95%' }
                  ].map((cat) => {
                    const checked = Boolean(secondHandConfig.selectedCategories?.[cat.key]);
                    return (
                      <label key={cat.key} className={`sh-cat-chip ${checked ? 'checked' : ''}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            updateSecondHandConfig((prev) => ({
                              ...prev,
                              selectedCategories: {
                                ...prev.selectedCategories,
                                [cat.key]: e.target.checked
                              }
                            }))
                          }
                        />
                        <span>{cat.label}</span>
                      </label>
                    );
                  })}
                  <span className="sh-psu-locked-chip" title="Unit power supply bekas berisiko mengalami penurunan kualitas kapasitor yang dapat mengganggu stabilitas komponen lain">
                    🔒 PSU Wajib Baru
                  </span>
                </div>
              )}

              <div className="result-sh-comparison-cards">
                <div className="sh-comp-box new-box">
                  <span className="sh-comp-label">Total Harga Komponen Baru</span>
                  <strong className="sh-comp-value">{formatRupiah(secondHandSummary.totalNewIdr)}</strong>
                </div>
                <div className="sh-comp-box second-box">
                  <span className="sh-comp-label">Estimasi dengan Opsi Bekas</span>
                  <strong className="sh-comp-value text-emerald">{formatRupiah(secondHandSummary.totalSimulatedIdr)}</strong>
                </div>
                <div className="sh-comp-box saved-box">
                  <span className="sh-comp-label">Potensi Selisih Penghematan</span>
                  <strong className="sh-comp-value badge-saved-highlight">
                    Hemat {formatRupiah(secondHandSummary.totalSavedIdr)}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Main Content: Components List & Diagnosis */}
        <div className="result-body-grid">
          {/* Left Column: Component List */}
          <div className="components-list-container">
            <div className="list-header-row">
              <h2 className="list-heading">Daftar Komponen Terpilih</h2>
              <span className="list-subtext no-print">Klik tombol Ganti jika ingin melihat alternatif kompatibel</span>
            </div>

            <div className="components-cards-stack">
              {Object.entries(components).map(([typeKey, item]) => {
                if (!item) return null;
                const Icon = TYPE_ICONS[typeKey] || Cpu;
                const typeName = TYPE_LABELS[typeKey] || typeKey.toUpperCase();
                const explanation = explanations[typeKey];
                const itemIdr = item.is_owned ? 0 : (item.price_idr || Math.round((item.price || 0) * currentRate));
                const shInfo = secondHandSummary.perPart[typeKey];

                return (
                  <div key={typeKey} className="result-component-card card">
                    <div className="comp-card-main">
                      <div className="comp-icon-box">
                        <Icon size={22} />
                      </div>

                      <div className="comp-details-col">
                        <div className="comp-badge-group">
                          <span className="badge badge-primary">{typeName}</span>
                          {item.brand && <span className="comp-brand">{item.brand}</span>}
                          {item.tdp && <span className="spec-chip">TDP: {item.tdp}W</span>}
                          {item.is_owned && <span className="badge badge-success">Sudah Dimiliki</span>}
                          {shInfo?.isSecond && (
                            <span className="badge badge-secondhand">
                              Estimasi Bekas -{shInfo.depPercent}%
                            </span>
                          )}
                          {secondHandConfig.enabled && secondHandConfig.mode !== 'new' && typeKey === 'psu' && (
                            <span className="badge badge-psu-new">
                              🔒 Wajib Baru
                            </span>
                          )}
                        </div>

                        <h3 className="comp-name">{item.name}</h3>

                        {/* Quick Spec list */}
                        <div className="comp-specs-chips">
                          {item.socket && <span className="spec-chip">Socket: {item.socket}</span>}
                          {item.cores && <span className="spec-chip">{item.cores}C / {item.threads}T</span>}
                          {item.vram && <span className="spec-chip">VRAM: {item.vram}</span>}
                          {item.capacity && <span className="spec-chip">{item.capacity}</span>}
                          {item.speed && <span className="spec-chip">{item.speed}</span>}
                          {item.wattage && <span className="spec-chip">{item.wattage} Watt</span>}
                          {item.efficiency && <span className="spec-chip">{item.efficiency}</span>}
                          {item.form_factor && <span className="spec-chip">{item.form_factor}</span>}
                          {item.cooler_category_label && <span className="spec-chip">{item.cooler_category_label}</span>}
                        </div>

                        {/* Explanation text */}
                        {explanation && (
                          <div className="comp-explanation-box">
                            <strong>Alasan Pemilihan:</strong> {explanation}
                          </div>
                        )}
                      </div>

                      <div className="comp-price-actions-col">
                        <div className="comp-price-block">
                          {shInfo?.isSecond ? (
                            <>
                              <span className="comp-usd text-emerald">
                                {formatRupiah(shInfo.secondIdr)}
                              </span>
                              <span className="comp-idr comp-new-strike">
                                Baru: {formatRupiah(itemIdr)}
                              </span>
                              <span className="comp-saved-mini">
                                Hemat {formatRupiah(shInfo.savedIdr)}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="comp-usd">
                                {item.is_owned || item.is_stock_cooler ? 'Tanpa Biaya' : formatRupiah(itemIdr)}
                              </span>
                              <span className="comp-idr">
                                {item.is_owned ? 'Milik Sendiri' : item.is_stock_cooler ? 'Termasuk Paket Prosesor' : `≈ $${item.price || 0} USD`}
                              </span>
                            </>
                          )}
                        </div>

                        <button 
                          className="btn btn-outline btn-swap no-print"
                          onClick={() => openSwapModal(typeKey, { cheaperOnly: false })}
                          title="Lihat komponen alternatif yang kompatibel"
                        >
                          <ArrowLeftRight size={14} />
                          <span>Ganti</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Build Summary & Full Diagnosis */}
          <div className="result-sidebar-container">
            {/* Summary Card */}
            <div className="build-summary-card card">
              <h3 className="summary-card-title">Ringkasan Konfigurasi PC</h3>

              <div className="summary-rows">
                <div className="summary-row">
                  <span>Total Estimasi Baru</span>
                  <strong className="summary-usd-val">
                    {formatRupiah((total_price || 0) * currentRate)}
                  </strong>
                </div>
                {secondHandConfig.enabled && secondHandConfig.mode !== 'new' && (
                  <div className="summary-row">
                    <span>Estimasi Opsi Bekas</span>
                    <strong className="summary-usd-val" style={{ color: '#10b981' }}>
                      {formatRupiah(secondHandSummary.totalSimulatedIdr)}
                    </strong>
                  </div>
                )}
                <div className="summary-row">
                  <span>Nilai Dasar USD</span>
                  <strong className="summary-idr-val">
                    ≈ ${total_price} USD
                  </strong>
                </div>
                <div className="summary-row">
                  <span>Konsumsi Daya Dasar</span>
                  <strong className="summary-power-val">{accurateEstimatedPower} Watt</strong>
                </div>
                <div className="summary-row">
                  <span>Estimasi Beban Puncak</span>
                  <strong className="summary-power-val">{estimatedPeakPower} Watt</strong>
                </div>
                <div className="summary-row">
                  <span>Power Supply Terpilih</span>
                  <strong>{components.psu?.wattage || 550}W • {components.psu?.efficiency || '80+ Bronze'}</strong>
                </div>
                <div className="summary-row">
                  <span>Batas Aman Daya PC</span>
                  <strong>{max_safe_power} Watt</strong>
                </div>
              </div>

              <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '1.25rem', lineHeight: 1.45 }}>
                <Info size={13} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                Harga mengacu pada estimasi pasar dengan kurs 1 USD = {formatExchangeRate(currentRate)} • Pembaruan katalog Oktober 2026
              </p>

              {/* Poin 15: Hapus tombol Simpan Racikan Ini, ganti dengan Bagikan PDF & Unduh PDF */}
              <div className="summary-actions no-print">
                <button className="btn btn-primary w-full" onClick={handleDownloadPdf}>
                  <Download size={16} /> Unduh PDF Rakitan Ini
                </button>
                <button className="btn btn-outline w-full" onClick={handleSharePdfBuild}>
                  <Share2 size={16} /> Bagikan Laporan PDF
                </button>
                <button className="btn btn-outline w-full" onClick={() => navigate('/builder')}>
                  <RotateCcw size={16} /> Rakit Ulang di Wizard
                </button>
              </div>
            </div>

            {/* Diagnosis Section */}
            <div className="diagnosis-container-wrapper">
              <DiagnosisCard 
                checks={diagnosis} 
                explanations={explanations} 
                isOverallCompatible={power_status !== 'danger'}
              />
            </div>
          </div>
        </div>
      </div>

      {/* SWAP ALTERNATIVE MODAL (Rendered via Portal to document.body) */}
      {swapModalOpen && ReactDOM.createPortal(
        <div className="swap-modal-backdrop" onClick={() => setSwapModalOpen(false)}>
          <div className="swap-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="swap-modal-header">
              <div>
                <h3 className="swap-modal-title">
                  {swapCheaperOnly
                    ? `Pilih Pengganti Lebih Hemat — ${TYPE_LABELS[swapType]}`
                    : `Pilih Alternatif ${TYPE_LABELS[swapType]} yang Kompatibel`}
                </h3>
                <p className="swap-modal-sub">
                  {swapCheaperOnly
                    ? `Menampilkan opsi ${TYPE_LABELS[swapType]} dengan harga di bawah komponen saat ini yang tetap sesuai dengan soket, kapasitas PSU ${components.psu?.wattage || 550}W, dan batas daya rumah ${max_safe_power}W.`
                    : `Daftar ini telah disaring agar sesuai dengan soket, dimensi fisik, kapasitas PSU ${components.psu?.wattage || 550}W, dan batas daya rumah ${max_safe_power}W.`}
                </p>
                {swapCheaperOnly && components[swapType] && (
                  <div className="swap-current-comparison-bar">
                    <span>Komponen Saat Ini: <strong>{components[swapType].name}</strong></span>
                    <span className="swap-current-price-pill">
                      Harga Saat Ini: {formatRupiah(components[swapType].price_idr || Math.round((components[swapType].price || 0) * currentRate))}
                    </span>
                  </div>
                )}
              </div>
              <button 
                className="btn-icon-close" 
                onClick={() => setSwapModalOpen(false)}
                aria-label="Tutup modal"
              >
                <X size={20} />
              </button>
            </div>

            <div className="swap-modal-list">
              {loadingSwap ? (
                <div style={{ textAlign: 'center', padding: '2rem' }}>
                  <div className="spinner"></div>
                  <p style={{ marginTop: '0.75rem' }}>Memfilter komponen yang kompatibel...</p>
                </div>
              ) : swapCandidates.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem' }}>
                  <p>
                    {swapCheaperOnly
                      ? `Komponen ${TYPE_LABELS[swapType]} yang terpasang saat ini sudah merupakan opsi kompatibel paling ekonomis di katalog.`
                      : 'Tidak ditemukan komponen alternatif lain yang memenuhi syarat kompatibilitas & batas daya ketat.'}
                  </p>
                  {swapCheaperOnly && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ marginTop: '0.85rem' }}
                      onClick={() => openSwapModal(swapType, { cheaperOnly: false })}
                    >
                      Lihat Semua Alternatif {TYPE_LABELS[swapType]}
                    </button>
                  )}
                </div>
              ) : (
                swapCandidates.map((alt) => {
                  const currentItem = components[swapType];
                  const isCurrent = String(currentItem?.id) === String(alt.id);
                  const currentIdr = currentItem?.price_idr || Math.round((currentItem?.price || 0) * currentRate);
                  const altIdr = alt.price_idr || Math.round((alt.price || 0) * currentRate);
                  const savedIdr = Math.max(0, currentIdr - altIdr);
                  return (
                    <div 
                      key={alt.id} 
                      className={`swap-item-card ${isCurrent ? 'is-active' : ''}`}
                      onClick={() => handleSelectAlternative(alt)}
                    >
                      <div className="swap-item-info">
                        <div className="swap-item-title-row">
                          <h4 className="swap-item-name">{alt.name}</h4>
                          {savedIdr > 0 && (
                            <span className="swap-saving-badge">
                              Hemat {formatRupiah(savedIdr)}
                            </span>
                          )}
                        </div>
                        <div className="swap-item-specs">
                          {alt.socket && <span>Socket: {alt.socket}</span>}
                          {alt.tdp && <span>TDP: {alt.tdp}W</span>}
                          {alt.capacity && <span>{alt.capacity}</span>}
                          {alt.vram && <span>VRAM: {alt.vram}</span>}
                          {alt.wattage && <span>{alt.wattage}W</span>}
                          {alt.efficiency && <span>{alt.efficiency}</span>}
                          {alt.type && <span>{alt.type}</span>}
                        </div>
                      </div>

                      <div className="swap-item-price-col">
                        <div style={{ textAlign: 'right' }}>
                          <span className="swap-price">{formatRupiah(altIdr)}</span>
                          <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            ≈ ${alt.price}
                          </span>
                        </div>
                        <button 
                          className={`btn btn-sm ${isCurrent ? 'btn-secondary' : 'btn-outline'}`}
                        >
                          {isCurrent ? <><Check size={14} /> Dipakai</> : 'Pilih Ini'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Toast */}
      {toastMessage && (
        <div className="app-toast success no-print">
          <CheckCircle2 size={18} />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
};

export default Result;
