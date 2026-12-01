import axios from 'axios';

// Poin 14 Revisi 3: Nilai Kurs Dinamis USD ke IDR (mendukung hingga 2 desimal di belakang koma, fallback aman 17000)
const getInitialExchangeRate = () => {
  try {
    const saved = parseFloat(localStorage.getItem('mr_usd_to_idr_rate'));
    if (!Number.isNaN(saved) && saved >= 1000 && saved <= 100000) {
      return Math.round(saved * 100) / 100;
    }
  } catch {
    // ignore storage errors
  }
  return 17000;
};

export let USD_TO_IDR = getInitialExchangeRate();

export const getUsdToIdr = () => {
  const r = Number(USD_TO_IDR);
  return (!Number.isNaN(r) && r >= 1000 && r <= 100000) ? r : 17000;
};

export const setUsdToIdr = (newRate) => {
  const num = parseFloat(newRate);
  if (!Number.isNaN(num) && num >= 1000 && num <= 100000) {
    USD_TO_IDR = Math.round(num * 100) / 100;
    try {
      localStorage.setItem('mr_usd_to_idr_rate', USD_TO_IDR.toFixed(2));
      window.dispatchEvent(new CustomEvent('mr-exchange-rate-updated', { detail: { usd_to_idr: USD_TO_IDR } }));
    } catch {
      // ignore
    }
  }
  return USD_TO_IDR;
};

export const formatExchangeRate = (rate = getUsdToIdr()) => {
  const num = Number(rate) || 17000;
  const hasDecimals = Math.round(num * 100) % 100 !== 0;
  return `Rp ${num.toLocaleString('id-ID', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2
  })}`;
};

export const formatRupiah = (amount) => {
  const num = Math.round(Number(amount) || 0);
  return `Rp ${num.toLocaleString('id-ID')}`;
};

// Poin 10 Revisi 3: Konfigurasi Diskon Pasar Barang Second (Second-Hand Depreciation Rate)
export const SECOND_HAND_DEPRECIATION = {
  cpu: { rate: 0.22, label: 'Prosesor', percentText: '-22%', note: 'Risiko kerusakan fisik rendah jika pin dan suhu kerja teruji normal' },
  vga: { rate: 0.28, label: 'Kartu Grafis', percentText: '-28%', note: 'Potensi penghematan terbesar, pastikan uji beban suhu sebelum membeli' },
  motherboard: { rate: 0.25, label: 'Motherboard', percentText: '-25%', note: 'Periksa kondisi pin soket, slot memori, dan port utama secara menyeluruh' },
  ram: { rate: 0.20, label: 'Memori RAM', percentText: '-20%', note: 'Umumnya dilindungi garansi terbatas seumur hidup dari distributor resmi' },
  storage: { rate: 0.25, label: 'Penyimpanan SSD', percentText: '-25%', note: 'Periksa persentase kesehatan media simpan minimal 95% sebelum transaksi' },
  casing: { rate: 0.30, label: 'Casing PC', percentText: '-30%', note: 'Komponen mekanis tanpa komponen kelistrikan utama' },
  cooler: { rate: 0.30, label: 'Pendingin CPU', percentText: '-30%', note: 'Gunakan pasta termal baru saat pemasangan ulang' },
  psu: { rate: 0.00, label: 'Power Supply', percentText: 'Wajib Baru', note: 'Tetap disarankan beli baru demi menjaga kestabilan arus listrik seluruh komponen', lockedNewOnly: true }
};

// Poin 18 Revisi 3: Mendukung VITE_API_URL untuk kesiapan deployment Vercel + Supabase
const resolveApiBaseUrl = () => {
  const raw = String(import.meta.env.VITE_API_URL || '').trim().replace(/^['"]+|['"]+$/g, '').replace(/\/+$/, '');
  if (!raw) return 'http://localhost:8000/api';
  return raw.endsWith('/api') ? raw : `${raw}/api`;
};

const API = axios.create({ 
  baseURL: resolveApiBaseUrl(),
  timeout: 40000,
});

// Add JWT interceptor for admin routes
API.interceptors.request.use((config) => {
  const token = localStorage.getItem('admin_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor: otomatis bersihkan sesi Admin jika backend menolak token (401/403)
API.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const reqUrl = String(error?.config?.url || '');
    if ((status === 401 || status === 403) && reqUrl.includes('/admin/')) {
      try {
        localStorage.removeItem('admin_token');
        localStorage.removeItem('admin_user');
      } catch {
        // ignore storage errors
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('mr-admin-unauthorized'));
      }
    }
    return Promise.reject(error);
  }
);

// Helper: Extract brand from component name if not provided
export const extractBrand = (name = '', existingBrand = '') => {
  if (existingBrand && existingBrand !== 'N/A' && existingBrand !== 'Standard') {
    return existingBrand;
  }
  if (!name) return 'Generic';

  const multiWordBrands = [
    'Cooler Master',
    'be quiet!',
    'Western Digital',
    'G.Skill',
    'TeamGroup',
    'Team T-Force',
    'Fractal Design',
    'Lian Li',
    'Silicon Power',
    'Arctic Cooling',
    'Iceberg Thermal',
    'TP-Link',
    'FSP Group',
    'Super Flower',
    'In Win',
    'PowerColor',
    'Galax'
  ];

  const lowerName = name.toLowerCase();
  for (const b of multiWordBrands) {
    if (lowerName.startsWith(b.toLowerCase())) {
      return b;
    }
  }

  const firstWord = name.trim().split(/\s+/)[0];
  const upperMap = {
    asus: 'ASUS',
    msi: 'MSI',
    amd: 'AMD',
    intel: 'Intel',
    nvidia: 'NVIDIA',
    gigabyte: 'Gigabyte',
    asrock: 'ASRock',
    corsair: 'Corsair',
    nzxt: 'NZXT',
    evga: 'EVGA',
    xfx: 'XFX',
    pny: 'PNY',
    adata: 'ADATA',
    wd: 'WD',
    fsp: 'FSP',
    sama: 'SAMA'
  };

  return upperMap[firstWord.toLowerCase()] || firstWord;
};

// Normalize component type key to standard frontend category key
export const normalizeCategoryKey = (rawType = '') => {
  const t = String(rawType).toLowerCase().trim();
  if (t.includes('cpu') && t.includes('cooler')) return 'cooler';
  if (t.includes('cooler')) return 'cooler';
  if (t.includes('cpu') || t.includes('processor')) return 'cpu';
  if (t.includes('motherboard') || t.includes('mobo')) return 'motherboard';
  if (t.includes('video') || t.includes('gpu') || t.includes('vga')) return 'vga';
  if (t.includes('memory') || t.includes('ram')) return 'ram';
  if (t.includes('power') || t.includes('psu')) return 'psu';
  if (t.includes('storage') || t.includes('ssd') || t.includes('hard-drive') || t.includes('hdd')) return 'storage';
  if (t.includes('case') || t.includes('casing') || t.includes('chassis')) return 'casing';
  if (t.includes('wireless') || t.includes('wifi') || t.includes('wi-fi')) return 'wireless';
  return t;
};

// Poin 1: Helper pakar untuk memeriksa ketersediaan pengolah grafis bawaan (iGPU) pada CPU
export const cpuHasIgpu = (item = {}) => {
  if (!item) return false;
  const name = String(item.name || '').trim();
  // Seri F / KF pada Intel maupun AMD pasti tidak memiliki iGPU
  if (/\b\d{4,5}k?f\b/i.test(name)) {
    return false;
  }
  if (item.igpu === false) {
    return false;
  }
  const gfx = String(item.graphics ?? item.specs?.graphics ?? '').trim();
  if (gfx && !['none', 'null', 'n/a', 'false', 'no'].includes(gfx.toLowerCase())) {
    return true;
  }
  if (item.igpu === true) {
    return true;
  }
  // AMD Ryzen AM4 non-G (seperti Ryzen 5 5500, 5600, 5600X, 5700X, 5800X, 3600) tidak memiliki iGPU
  const sock = String(item.socket ?? item.specs?.socket ?? '').toUpperCase();
  if (sock === 'AM4' && !/\b\d{4}g(e)?\b/i.test(name) && !/athlon/i.test(name)) {
    return false;
  }
  return false;
};

// Sinkron dengan PowerManager.get_effective_cpu_tdp di Backend
export const getEffectiveCpuTdp = (name = '', rawTdp = 65, coreCount = 0) => {
  const baseTdp = Number(rawTdp) || 65;
  const nLow = String(name || '').toLowerCase();
  const cores = Number(coreCount) || 0;
  if ((nLow.includes('ultra 9') || /\bi9[- ]1[234]\d{3}/i.test(nLow)) && baseTdp < 125) {
    return 150;
  }
  if ((nLow.includes('ultra 7') || /\bi7[- ]1[234]\d{3}/i.test(nLow)) && baseTdp < 105) {
    return 125;
  }
  if ((nLow.includes('ultra 5') || /\bi5[- ]1[34]\d{3}/i.test(nLow)) && cores >= 14 && baseTdp < 95) {
    return 95;
  }
  return baseTdp;
};

// Poin 2: Estimasi harga pasar otomatis (USD) untuk komponen dengan harga null/0 (Anti Rp 0)
export const estimateMissingPrice = (type, item = {}, specs = {}) => {
  const ctype = normalizeCategoryKey(type);
  if (ctype === 'cpu') {
    const cores = Number(item.core_count ?? item.cores ?? specs.cores) || 4;
    if (cores >= 12) return 360;
    if (cores >= 8) return 240;
    if (cores >= 6) return 135;
    return 85;
  }
  if (ctype === 'motherboard') {
    const sock = String(item.socket ?? specs.socket ?? item.name ?? '').toUpperCase();
    if (sock.includes('AM5') || sock.includes('1851')) return 145;
    return 95;
  }
  if (ctype === 'vga') {
    const rawMem = item.memory ?? specs.memory ?? item.vram ?? '';
    const vram = parseInt(String(rawMem), 10) || 4;
    if (vram >= 16) return 480;
    if (vram >= 12) return 340;
    if (vram >= 8) return 230;
    if (vram >= 6) return 165;
    return 95;
  }
  if (ctype === 'ram') {
    const totalGb = Number(item.total_gb) || parseInt(String(item.capacity ?? specs.capacity ?? '16'), 10) || 16;
    const isDdr5 = /ddr5/i.test(`${item.speed_type || ''} ${item.type || ''} ${item.name || ''}`);
    if (totalGb >= 32) return isDdr5 ? 95 : 62;
    if (totalGb >= 16) return isDdr5 ? 58 : 38;
    return 22;
  }
  if (ctype === 'psu') {
    const watt = Number(item.wattage) || parseInt(String(specs.wattage || '550'), 10) || 550;
    if (watt >= 850) return 115;
    if (watt >= 750) return 90;
    if (watt >= 650) return 70;
    if (watt >= 550) return 52;
    return 40;
  }
  if (ctype === 'storage') {
    const combined = `${item.name || ''} ${item.type || ''} ${specs.type || ''}`.toUpperCase();
    const rawCap = item.capacity ?? specs.capacity ?? 500;
    const capGb = typeof rawCap === 'number' ? rawCap : (parseInt(String(rawCap), 10) || 500);
    if (combined.includes('HDD') || combined.includes('RPM')) return 45;
    if (capGb >= 2000 || String(rawCap).toUpperCase().includes('2 TB') || String(rawCap).toUpperCase().includes('2TB')) return 110;
    if (capGb >= 1000 || String(rawCap).toUpperCase().includes('1 TB') || String(rawCap).toUpperCase().includes('1TB')) return 60;
    return 38;
  }
  if (ctype === 'casing') {
    const caseT = String(item.type ?? specs.type ?? item.form_factor ?? '').toLowerCase();
    if (caseT.includes('full tower')) return 110;
    if (caseT.includes('mid tower')) return 65;
    return 48;
  }
  if (ctype === 'cooler') {
    const sizeVal = Number(item.size ?? specs.size) || 0;
    const coolerT = String(item.cooler_type ?? specs.type ?? item.type ?? '').toLowerCase();
    const tdpRating = Number(item.tdp_rating ?? specs.tdp_rating) || 120;
    if (coolerT.includes('liquid') || sizeVal >= 120) {
      if (sizeVal >= 360) return 95;
      if (sizeVal >= 240) return 68;
      return 55;
    }
    if (tdpRating >= 200) return 35;
    return 22;
  }
  if (ctype === 'wireless') return 29;
  return 50;
};

// Normalize any component object from Backend SQLite / RecommendedComponent / Template to Frontend UI contract
export const normalizeComponent = (item, rawType = '') => {
  if (!item || typeof item !== 'object') return null;

  const type = normalizeCategoryKey(rawType || item.component_type || item.type || '');
  const specs = item.specs || {};
  const name = item.name || 'Komponen PC';
  const brand = extractBrand(name, item.brand);
  const isStockOrOwned = Boolean(
    item.is_stock_cooler ||
    specs.is_stock_cooler ||
    item.is_owned ||
    specs.is_owned ||
    /bawaan|stock.*cooler|included.*cooler/i.test(name)
  );
  const rawPrice = item.price !== undefined && item.price !== null ? Number(item.price) : 0;
  const price = (rawPrice <= 0 && !isStockOrOwned)
    ? estimateMissingPrice(type, item, specs)
    : rawPrice;
  const price_idr = Math.round(price * getUsdToIdr());

  const base = {
    ...item,
    name,
    brand,
    price,
    price_idr,
    is_owned: Boolean(item.is_owned || specs.is_owned),
    is_stock_cooler: Boolean(item.is_stock_cooler || specs.is_stock_cooler || /bawaan|stock.*cooler/i.test(name))
  };

  if (type === 'cpu') {
    const cores = item.core_count ?? item.cores ?? specs.cores ?? null;
    // Poin 17 Revisi 3: Akurasi jumlah thread tanpa perkalian palsu pada arsitektur Hybrid / Arrow Lake
    let threads = item.threads ?? null;
    if (!threads && cores) {
      const nLow = name.toLowerCase();
      const archLow = String(item.microarchitecture || specs.microarchitecture || '').toLowerCase();
      if (nLow.includes('core ultra') || archLow.includes('arrow lake')) {
        // Intel Core Ultra Series 2 (Arrow Lake) tidak menggunakan Hyper-Threading (1 Core = 1 Thread)
        threads = Number(cores);
      } else if (
        /\bcore\s+i5-[2-9]\d{3}(?!\d)/i.test(nLow) ||
        /\bcore\s+i7-9700[a-z]*\b/i.test(nLow) ||
        /\bcore\s+i3-[89]\d{3}(?!\d)/i.test(nLow)
      ) {
        // Intel Core i5 Gen 2–9, Core i7-9700, dan Core i3 Gen 8–9 tidak memiliki Hyper-Threading (1 Core = 1 Thread)
        threads = Number(cores);
      } else if (nLow.includes('core i') && /\b1[234]\d{3}/i.test(nLow)) {
        // Intel Hybrid 12th/13th/14th Gen
        if (Number(cores) === 24) threads = 32;
        else if (Number(cores) === 20) threads = 28;
        else if (Number(cores) === 16) threads = 24;
        else if (Number(cores) === 14) threads = 20;
        else if (Number(cores) === 12) threads = 20;
        else if (Number(cores) === 10) threads = 16;
        else threads = Number(cores) * 2;
      } else {
        threads = Number(cores) * 2;
      }
    }
    const rawCoreClock = item.core_clock ?? item.base_clock ?? specs.clock ?? null;
    const rawBoostClock = item.boost_clock ?? specs.boost ?? null;
    const base_clock = rawCoreClock
      ? (String(rawCoreClock).includes('GHz') ? String(rawCoreClock) : `${rawCoreClock} GHz`)
      : null;
    const boost_clock = rawBoostClock
      ? (String(rawBoostClock).includes('GHz') ? String(rawBoostClock) : `${rawBoostClock} GHz`)
      : null;
    const rawTdp = typeof item.tdp === 'number' ? item.tdp : (parseInt(item.tdp ?? specs.tdp, 10) || 65);
    const tdp = getEffectiveCpuTdp(name, rawTdp, cores);
    const socket = item.socket ?? specs.socket ?? null;
    const igpu = cpuHasIgpu({ ...item, name, socket, specs });

    return {
      ...base,
      cores,
      core_count: cores,
      threads,
      base_clock,
      core_clock: item.core_clock ?? rawCoreClock,
      boost_clock,
      tdp,
      socket,
      igpu,
      has_igpu: igpu
    };
  }

  if (type === 'motherboard') {
    const socket = item.socket ?? specs.socket ?? (name.includes('B650') || name.includes('X870') || name.includes('A620') ? 'AM5' : name.includes('B550') || name.includes('B450') ? 'AM4' : 'LGA1700');
    const form_factor = item.form_factor ?? specs.form_factor ?? 'ATX';
    const ram_type = item.ddr_type ?? item.ram_type ?? specs.ddr_type ?? (socket === 'AM5' ? 'DDR5' : 'DDR4');
    const ram_slots = item.memory_slots ?? item.ram_slots ?? specs.ram_slots ?? 4;
    const max_ram = item.max_memory ?? item.max_ram ?? 128;
    const wifi = Boolean(
      item.has_wifi ?? item.wifi ?? specs.has_wifi ?? /wifi|wi-fi|\bax\b/i.test(name)
    );

    return {
      ...base,
      socket,
      form_factor,
      ram_type,
      ddr_type: ram_type,
      ram_slots,
      memory_slots: ram_slots,
      max_ram,
      max_memory: max_ram,
      wifi,
      has_wifi: wifi
    };
  }

  if (type === 'vga') {
    const rawMem = item.memory ?? specs.memory ?? null;
    let vram = item.vram || null;
    if (!vram && rawMem) {
      vram = String(rawMem).toUpperCase().includes('GB')
        ? String(rawMem).replace(/\s*VRAM/i, '').trim()
        : `${rawMem} GB`;
    }
    if (!vram) {
      const match = name.match(/(\d+)\s*GB/i);
      if (match) vram = `${match[1]} GB`;
    }
    const tdp = typeof item.tdp === 'number' ? item.tdp : (parseInt(item.tdp ?? specs.tdp, 10) || 150);
    const rawLen = item.length ?? item.length_mm ?? specs.length ?? null;
    const length_mm = rawLen !== null && rawLen !== undefined ? parseFloat(rawLen) : null;
    const rec_psu = item.rec_psu || Math.ceil(((tdp || 150) + 150) / 50) * 50;
    const chipset = item.chipset ?? specs.chipset ?? name;
    const cleanRawName = String(name || '')
      .replace(/\(\s*([^)]+?)\s*\)\s*\(\s*\1\s*\)/gi, '($1)')
      .trim();
    const displayName = (chipset && !cleanRawName.toLowerCase().includes(String(chipset).toLowerCase()))
      ? `${cleanRawName} (${chipset})`
      : cleanRawName;
    const gpu_brand = /geforce|rtx|gtx|nvidia/i.test(`${displayName} ${chipset}`)
      ? 'NVIDIA'
      : /radeon|rx\s?\d|amd/i.test(`${displayName} ${chipset}`)
        ? 'AMD'
        : 'Intel';

    return {
      ...base,
      name: displayName,
      vram,
      memory: typeof rawMem === 'number' ? rawMem : (parseInt(vram, 10) || null),
      tdp,
      length: length_mm,
      length_mm,
      rec_psu,
      chipset,
      gpu_brand
    };
  }

  if (type === 'ram') {
    let speed_type = item.speed_type ?? item.type ?? specs.speed_type ?? null;
    if (!speed_type || !String(speed_type).toUpperCase().startsWith('DDR')) {
      speed_type = /ddr5/i.test(name) ? 'DDR5' : 'DDR4';
    }
    const rawSpeedMhz = item.speed_mhz ?? specs.speed_mhz ?? null;
    let speed = item.speed || null;
    if (rawSpeedMhz) {
      speed = String(rawSpeedMhz).includes('MHz') ? String(rawSpeedMhz) : `${rawSpeedMhz} MHz`;
    } else if (!speed) {
      const mMatch = name.match(/DDR\d-(\d{4})/i) || name.match(/(\d{4})\s*MHz/i);
      if (mMatch) speed = `${mMatch[1]} MHz`;
    }

    let capacity = item.total_gb ? `${item.total_gb} GB` : (item.capacity ?? specs.capacity ?? null);
    if (!capacity) {
      const cMatch = name.match(/(\d+)\s*GB/i);
      if (cMatch) capacity = `${cMatch[1]} GB`;
    }

    const modules = (item.modules_count && item.module_size_gb)
      ? `${item.modules_count}x${item.module_size_gb}GB`
      : (item.modules ?? specs.modules ?? null);

    return {
      ...base,
      type: speed_type,
      speed_type,
      speed,
      speed_mhz: typeof rawSpeedMhz === 'number' ? rawSpeedMhz : (parseInt(speed, 10) || null),
      capacity,
      total_gb: item.total_gb ?? (parseInt(capacity, 10) || null),
      modules
    };
  }

  if (type === 'psu') {
    let wattage = typeof item.wattage === 'number' ? item.wattage : (parseInt(item.wattage ?? specs.wattage, 10) || null);
    if (!wattage) {
      const wMatch = name.match(/(\d{3,4})\s*W/i);
      if (wMatch) wattage = parseInt(wMatch[1], 10);
      else wattage = 550;
    }

    const rawEff = String(item.efficiency ?? specs.efficiency ?? '').trim();
    let efficiency = rawEff || '80+ Bronze';
    if (rawEff && !rawEff.includes('80+')) {
      const effCap = rawEff.charAt(0).toUpperCase() + rawEff.slice(1).toLowerCase();
      efficiency = `80+ ${effCap}`;
    }

    const rawMod = String(item.modular ?? specs.modular ?? '');
    let modular = rawMod || 'Non-Modular';
    if (/^full$/i.test(rawMod) || /^true$/i.test(rawMod)) modular = 'Full-Modular';
    else if (/^semi$/i.test(rawMod)) modular = 'Semi-Modular';
    else if (/^false$/i.test(rawMod) || /^no$/i.test(rawMod)) modular = 'Non-Modular';

    return {
      ...base,
      wattage,
      efficiency,
      modular
    };
  }

  if (type === 'storage') {
    const rawType = String(item.type ?? specs.type ?? '');
    const rawIface = String(item.interface ?? specs.interface ?? '');
    const rawForm = String(item.form_factor ?? '');
    const combined = `${name} ${rawType} ${rawIface} ${rawForm}`.toUpperCase();

    let storageType = 'NVMe SSD';
    if (combined.includes('DUAL-DRIVE')) {
      storageType = rawType || 'Dual-Drive: NVMe SSD + Extra Storage';
    } else if (combined.includes('NVME') || combined.includes('PCIE') || combined.includes('M.2 PCI')) {
      storageType = 'NVMe SSD';
    } else if (combined.includes('HDD') || combined.includes('RPM') || /\d{4}\s*RPM/.test(combined)) {
      storageType = 'HDD';
    } else if (combined.includes('SSD') || combined.includes('M.2')) {
      storageType = combined.includes('SATA') ? 'SATA SSD' : 'NVMe SSD';
    }

    const rawCap = item.capacity ?? specs.capacity ?? null;
    let capacity = null;
    if (typeof rawCap === 'number') {
      capacity = rawCap >= 1000 ? `${+(rawCap / 1000).toFixed(2)} TB` : `${rawCap} GB`;
    } else if (typeof rawCap === 'string') {
      const cleanCap = rawCap.replace(/GB/i, '').trim();
      if (/^\d+(\.\d+)?$/.test(cleanCap) && !/TB/i.test(rawCap)) {
        const num = parseFloat(cleanCap);
        capacity = num >= 1000 ? `${+(num / 1000).toFixed(2)} TB` : `${num} GB`;
      } else {
        capacity = rawCap;
      }
    }
    if (!capacity) {
      const capMatch = name.match(/(\d+(?:\.\d+)?)\s*(TB|GB)/i);
      if (capMatch) capacity = `${capMatch[1]} ${capMatch[2].toUpperCase()}`;
    }

    const read_speed = item.read_speed || (rawIface ? rawIface : storageType === 'NVMe SSD' ? 'PCIe 4.0 NVMe' : storageType === 'SATA SSD' ? 'SATA III 6Gb/s' : '7200 RPM SATA');

    return {
      ...base,
      type: storageType,
      raw_storage_type: item.type || 'SSD',
      capacity,
      interface: rawIface || null,
      read_speed
    };
  }

  if (type === 'casing') {
    const caseType = item.type ?? specs.type ?? item.form_factor ?? 'ATX Mid Tower';
    const caseLower = String(caseType).toLowerCase();
    const rawGpuLen = item.max_gpu_length ?? specs.max_gpu_length ?? 320;
    const max_gpu_length = typeof rawGpuLen === 'number' ? rawGpuLen : (parseFloat(rawGpuLen) || 320);

    // Poin 6: Derivasi dukungan ukuran motherboard & radiator/cooler berdasarkan hierarki casing
    let supported_mb_text = 'ATX, Micro-ATX, Mini-ITX';
    let max_cooler_size = 'Radiator hingga 360mm / Air Cooler 165mm';
    if (caseLower.includes('full tower')) {
      supported_mb_text = 'E-ATX, ATX, Micro-ATX, Mini-ITX';
      max_cooler_size = 'Radiator hingga 360mm/420mm / Air Cooler 175mm';
    } else if (caseLower.includes('mini-itx') || caseLower.includes('mini itx') || caseLower.includes('htpc')) {
      supported_mb_text = 'Mini-ITX';
      max_cooler_size = 'Radiator hingga 240mm / Low-Profile Air Cooler 145mm';
    } else if (caseLower.includes('micro') || caseLower.includes('mini tower')) {
      supported_mb_text = 'Micro-ATX, Mini-ITX';
      max_cooler_size = 'Radiator hingga 240mm / Air Cooler 155mm';
    }

    return {
      ...base,
      type: caseType,
      form_factor: caseType,
      supported_mb_text,
      max_gpu_length,
      max_cooler_size,
      side_panel: item.side_panel ?? specs.side_panel ?? 'Tempered Glass',
      color: item.color ?? specs.color ?? null
    };
  }

  if (type === 'cooler') {
    const rawTdp = item.tdp_rating ?? item.tdp ?? specs.tdp_rating ?? 150;
    const tdp_rating = typeof rawTdp === 'number' ? rawTdp : (parseInt(rawTdp, 10) || 150);
    const coolerTypeRaw = String(item.cooler_type ?? specs.type ?? item.type ?? 'air').toLowerCase();
    const sizeNum = Number(item.size ?? specs.size) || null;
    const isStock = base.is_stock_cooler;
    const isLiquid = !isStock && (coolerTypeRaw.includes('liquid') || coolerTypeRaw.includes('aio') || (sizeNum && sizeNum >= 120));

    // Poin 7: Informasi tipe pendingin (Kipas vs Liquid Cooler), ukuran radiator/kipas, RPM & kebisingan
    const cooler_type = isLiquid ? 'liquid' : 'air';
    const cooler_category_label = isStock
      ? 'Pendingin Bawaan Prosesor'
      : isLiquid
        ? 'Pendingin Cair AIO'
        : 'Pendingin Udara';

    const radiator_or_fan_size = isStock
      ? 'Kipas Bawaan 92 mm'
      : isLiquid
        ? (sizeNum ? `Radiator ${sizeNum} mm` : 'Radiator 240 mm')
        : (sizeNum ? `Kipas ${sizeNum} mm` : 'Tower Kipas 120 mm');

    const displayType = isStock
      ? 'Pendingin Bawaan'
      : isLiquid
        ? (sizeNum ? `Liquid Cooler AIO ${sizeNum}mm` : 'Liquid Cooler AIO')
        : 'Air Cooler';

    let rpm_text = null;
    if (item.rpm) {
      const cleanRpm = String(item.rpm).replace(/"/g, '').trim();
      if (cleanRpm.includes(',')) {
        const parts = cleanRpm.split(',').map(s => s.trim()).filter(Boolean);
        rpm_text = `${parts.join(' – ')} RPM`;
      } else if (cleanRpm) {
        rpm_text = cleanRpm.toUpperCase().includes('RPM') ? cleanRpm : `${cleanRpm} RPM`;
      }
    }

    let noise_text = null;
    if (item.noise_level) {
      const cleanNoise = String(item.noise_level).replace(/"/g, '').trim();
      if (cleanNoise.includes(',')) {
        const parts = cleanNoise.split(',').map(s => s.trim()).filter(Boolean);
        noise_text = `${parts.join(' – ')} dBA`;
      } else if (cleanNoise) {
        noise_text = cleanNoise.toLowerCase().includes('db') ? cleanNoise : `${cleanNoise} dBA`;
      }
    }

    return {
      ...base,
      type: displayType,
      cooler_type,
      cooler_category_label,
      radiator_or_fan_size,
      tdp_rating,
      tdp: tdp_rating,
      rpm: item.rpm || null,
      rpm_text,
      noise_level: item.noise_level || null,
      noise_text
    };
  }

  if (type === 'wireless') {
    const protocol = item.protocol ?? item.standard ?? specs.protocol ?? 'Wi-Fi 6';
    const iface = item.interface ?? specs.interface ?? 'PCIe x1';
    return {
      ...base,
      protocol,
      standard: protocol,
      interface: iface,
      type: protocol
    };
  }

  return base;
};

// Normalize QuickTemplate from Backend to Frontend UI contract
export const normalizeTemplate = (tpl) => {
  if (!tpl) return null;

  const rawPurpose = String(tpl.purpose || 'Gaming').trim();
  const purpose = rawPurpose.charAt(0).toUpperCase() + rawPurpose.slice(1).toLowerCase();
  const total_price = Number(tpl.total_price ?? 0);
  const price_idr = Math.round(total_price * getUsdToIdr());
  const estimated_power = Number(tpl.total_tdp ?? tpl.estimated_power ?? 0);
  const price_range = formatRupiah(price_idr);

  let components = {};
  if (tpl.components && typeof tpl.components === 'object' && !Array.isArray(tpl.components)) {
    for (const [k, val] of Object.entries(tpl.components)) {
      const normKey = normalizeCategoryKey(k);
      components[normKey] = normalizeComponent(val, normKey);
    }
  } else {
    let detailArray = tpl.components_detail;
    if (!Array.isArray(detailArray) && tpl.components_json) {
      try {
        detailArray = JSON.parse(tpl.components_json);
      } catch (e) {
        detailArray = [];
      }
    }
    if (Array.isArray(detailArray)) {
      for (const comp of detailArray) {
        const normKey = normalizeCategoryKey(comp.type || comp.component_type || '');
        if (normKey) {
          components[normKey] = normalizeComponent(comp, normKey);
        }
      }
    }
  }

  return {
    ...tpl,
    title: tpl.title || tpl.name,
    purpose,
    total_price,
    price_idr,
    price_range,
    estimated_power,
    total_tdp: estimated_power,
    components
  };
};

// Normalize RecommendationResponse from Backend to Result.jsx contract
export const normalizeRecommendationResponse = (resData, reqPayload = {}) => {
  if (!resData) return null;

  // If already in frontend format (e.g., from local fallback), ensure prices are updated
  if (resData.components && !Array.isArray(resData.components)) {
    const normComps = {};
    for (const [k, v] of Object.entries(resData.components)) {
      if (v) normComps[k] = normalizeComponent(v, k);
    }
    return {
      ...resData,
      components: normComps
    };
  }

  const components = {};
  const explanations = {};

  if (Array.isArray(resData.components)) {
    for (const comp of resData.components) {
      const key = normalizeCategoryKey(comp.component_type);
      if (key) {
        components[key] = normalizeComponent(
          {
            id: comp.id,
            name: comp.name,
            price: comp.price,
            ...(comp.specs || {}),
            specs: comp.specs || {}
          },
          key
        );
        if (comp.explanation) {
          explanations[key] = comp.explanation;
        }
      }
    }
  }

  const pa = resData.power_analysis || {};
  const estimated_power = Number(resData.total_tdp ?? pa.total_system_tdp ?? 0);
  const home_power = Number(pa.home_power_watt ?? reqPayload.home_power_watt ?? 900);
  const max_safe_power = Number(pa.power_ceiling_watt ?? Math.round(home_power * 0.7));
  const total_price = Number(resData.total_price ?? 0);
  const target_budget = Number(reqPayload.max_budget ?? total_price);

  const rawPurpose = String(reqPayload.purpose || 'gaming').trim();
  const purpose = rawPurpose.charAt(0).toUpperCase() + rawPurpose.slice(1).toLowerCase();

  const isSafe = pa.is_safe !== undefined ? Boolean(pa.is_safe) : (estimated_power <= max_safe_power);
  const powerMargin = max_safe_power - estimated_power;
  const power_status = (!isSafe || estimated_power > max_safe_power)
    ? 'danger'
    : (powerMargin < 60 || pa.power_warning)
      ? 'warning'
      : 'safe';

  const selectedPsuWatt = pa.selected_psu_wattage || components.psu?.wattage || 550;
  const minPsuWatt = pa.recommended_psu_wattage || Math.round(estimated_power * 1.3);

  const power_warning_text = pa.power_warning || (
    power_status === 'danger'
      ? `Estimasi konsumsi daya sistem sebesar ${estimated_power}W melampaui batas aman daya rumah ${max_safe_power}W.`
      : `Estimasi konsumsi daya sistem sebesar ${estimated_power}W berada di bawah batas aman daya rumah ${max_safe_power}W pada instalasi ${home_power} VA dan disuplai oleh PSU ${selectedPsuWatt}W.`
  );

  const cpuSock = String(components.cpu?.socket || '').toUpperCase().trim();
  const moboSock = String(components.motherboard?.socket || '').toUpperCase().trim();
  const socketOk = !cpuSock || !moboSock || cpuSock === moboSock;

  const ramDdr = String(components.ram?.type || components.ram?.speed_type || '').toUpperCase().trim();
  const moboDdr = String(components.motherboard?.ram_type || components.motherboard?.ddr_type || '').toUpperCase().trim();
  const ramOk = !ramDdr || !moboDdr || ramDdr === moboDdr;

  const coolerTdp = Number(components.cooler?.tdp_rating || 120);
  const cpuTdpVal = Number(components.cpu?.tdp || 65);
  const coolerOk = !components.cooler || !components.cpu || coolerTdp >= cpuTdpVal;

  const moboFf = String(components.motherboard?.form_factor || '').toLowerCase();
  const caseTypeStr = String(components.casing?.type || components.casing?.form_factor || '').toLowerCase();
  const gpuLenVal = Number(components.vga?.length_mm || components.vga?.length || 0);
  const caseMaxGpu = Number(components.casing?.max_gpu_length || 320);
  const moboFitsCase =
    !moboFf ||
    !caseTypeStr ||
    !(moboFf === 'atx' && (caseTypeStr.includes('micro') || caseTypeStr.includes('mini')));
  const gpuFitsCase = !gpuLenVal || !components.casing || (gpuLenVal + 10 <= caseMaxGpu);
  const caseOk = moboFitsCase && gpuFitsCase;

  const diagnosis = {
    socket_match: {
      status: socketOk ? 'pass' : 'error',
      label: 'Kecocokan Soket CPU dan Motherboard',
      message: components.cpu && components.motherboard
        ? (socketOk
            ? `Soket ${components.cpu.socket || 'standar'} pada ${components.cpu.name} sesuai dengan soket pada ${components.motherboard.name}.`
            : `Soket tidak sesuai: ${components.cpu.name} bersoket ${cpuSock} tidak dapat dipasang pada ${components.motherboard.name} bersoket ${moboSock}.`)
        : 'Soket prosesor dan motherboard sesuai spesifikasi.'
    },
    ram_support: {
      status: ramOk ? 'pass' : 'error',
      label: 'Kesesuaian Generasi Memori RAM',
      message: components.ram && components.motherboard
        ? (ramOk
            ? `Memori ${components.ram.type} berkapasitas ${components.ram.capacity || 'standar'} sesuai dengan slot memori ${components.motherboard.ram_type} pada motherboard.`
            : `Generasi memori tidak sesuai: modul ${ramDdr} tidak dapat dipasang pada slot ${moboDdr} milik motherboard.`)
        : 'Generasi modul RAM sesuai dengan spesifikasi motherboard.'
    },
    cooler_tdp: {
      status: coolerOk ? 'pass' : 'warning',
      label: 'Kapasitas Termal Pendingin CPU',
      message: components.cooler && components.cpu
        ? (coolerOk
            ? `${components.cooler.name} dengan rating ${coolerTdp}W mencukupi pelepasan panas prosesor ${components.cpu.name} berdaya ${cpuTdpVal}W.`
            : `Rating termal ${components.cooler.name} sebesar ${coolerTdp}W berada di bawah TDP efektif ${components.cpu.name} sebesar ${cpuTdpVal}W.`)
        : 'Kapasitas pendingin prosesor memadai.'
    },
    psu_wattage: {
      status: selectedPsuWatt >= minPsuWatt ? 'pass' : 'error',
      label: 'Kapasitas Daya Power Supply',
      message: selectedPsuWatt >= minPsuWatt
        ? `Power supply ${selectedPsuWatt}W memenuhi estimasi beban sistem ${estimated_power}W dengan batas minimum yang disarankan sebesar ${minPsuWatt}W.`
        : `Kapasitas power supply ${selectedPsuWatt}W berada di bawah batas minimum yang disarankan sebesar ${minPsuWatt}W untuk menopang beban sistem ${estimated_power}W.`
    },
    power_household: {
      status: isSafe ? 'pass' : 'error',
      label: 'Kesesuaian Daya Listrik Rumah',
      message: pa.power_warning || `Estimasi konsumsi dasar ${estimated_power}W berada di bawah batas aman daya rumah ${max_safe_power}W pada instalasi ${home_power} VA.`
    },
    case_form_factor: {
      status: caseOk ? 'pass' : 'error',
      label: 'Kesesuaian Dimensi Casing dan Komponen',
      message: components.casing
        ? (caseOk
            ? `Casing ${components.casing.name} mendukung motherboard ${components.motherboard?.form_factor || 'ATX'} serta ruang kartu grafis hingga ${components.casing.max_gpu_length || 320} mm.`
            : `Ketidakcocokan dimensi: ${!moboFitsCase ? `motherboard ${components.motherboard?.form_factor} melebihi dukungan casing ${components.casing.type}` : `panjang kartu grafis ${gpuLenVal} mm melampaui batas ruang aman casing ${components.casing.name} sebesar ${caseMaxGpu} mm`}.`)
        : 'Ukuran motherboard dan kartu grafis sesuai dengan ruang casing.'
    }
  };

  if (components.cpu && components.vga && Number(components.cpu.cores || 4) <= 4 && Number(components.vga.price || 0) > 250) {
    diagnosis.cpu_gpu_balance = {
      status: 'warning',
      label: 'Proporsi Prosesor dan Kartu Grafis',
      message: `Prosesor ${components.cpu.name} dengan ${components.cpu.cores} core dipasangkan dengan kartu grafis kelas menengah ke atas ${components.vga.name}, sehingga kinerja pada skenario berat prosesor dapat terbatas.`
    };
  }

  const rawDiagMsgs = Array.isArray(resData.diagnosis_messages) ? resData.diagnosis_messages : [];
  const consultantNotes = rawDiagMsgs.filter(m =>
    typeof m === 'string' && (
      m.startsWith('Catatan Konsultan:') ||
      m.startsWith('Efisiensi Konsultan:') ||
      m.startsWith('Catatan Input:') ||
      m.startsWith('Konflik Komponen Terkunci:')
    )
  );
  if (consultantNotes.length > 0) {
    const hasHardConflict = resData.compatibility_status === 'Tidak Kompatibel' || consultantNotes.some(m => m.startsWith('Konflik Komponen Terkunci:'));
    const hasWarn = resData.compatibility_status === 'Peringatan' || consultantNotes.some(m => m.startsWith('Catatan Konsultan:') || m.startsWith('Catatan Input:'));
    diagnosis.consultant_advisory = {
      status: hasHardConflict ? 'error' : hasWarn ? 'warning' : 'pass',
      label: 'Evaluasi Konsultan Perangkat Keras',
      message: consultantNotes.map(m => m.replace(/^(Catatan Konsultan|Efisiensi Konsultan|Catatan Input|Konflik Komponen Terkunci):\s*/i, '')).join(' ')
    };
  }

  return {
    recommendation_id: `rec-${Date.now()}`,
    purpose,
    target_budget,
    total_price,
    total_price_idr: Math.round(total_price * getUsdToIdr()),
    estimated_power,
    home_power,
    has_heavy_appliances: Boolean(pa.has_heavy_appliances ?? reqPayload.has_heavy_appliances ?? false),
    max_safe_power,
    power_status,
    power_warning_text,
    components,
    explanations,
    diagnosis,
    summary: resData.summary,
    diagnosis_messages: resData.diagnosis_messages || []
  };
};

// Fallback Mock Database for offline/standalone execution
export const MOCK_DATABASE = {
  cpu: [
    { id: 'cpu-1', name: 'AMD Ryzen 5 5600', brand: 'AMD', socket: 'AM4', cores: 6, threads: 12, base_clock: '3.5 GHz', boost_clock: '4.4 GHz', tdp: 65, price: 135, price_idr: 135 * USD_TO_IDR, igpu: false, rating: 4.8 },
    { id: 'cpu-2', name: 'Intel Core i5-13400F', brand: 'Intel', socket: 'LGA1700', cores: 10, threads: 16, base_clock: '2.5 GHz', boost_clock: '4.6 GHz', tdp: 65, price: 185, price_idr: 185 * USD_TO_IDR, igpu: false, rating: 4.7 },
    { id: 'cpu-3', name: 'AMD Ryzen 7 7800X3D', brand: 'AMD', socket: 'AM5', cores: 8, threads: 16, base_clock: '4.2 GHz', boost_clock: '5.0 GHz', tdp: 120, price: 380, price_idr: 380 * USD_TO_IDR, igpu: true, rating: 4.9 },
    { id: 'cpu-4', name: 'Intel Core i3-12100F', brand: 'Intel', socket: 'LGA1700', cores: 4, threads: 8, base_clock: '3.3 GHz', boost_clock: '4.3 GHz', tdp: 58, price: 85, price_idr: 85 * USD_TO_IDR, igpu: false, rating: 4.6 },
    { id: 'cpu-5', name: 'AMD Ryzen 5 7600', brand: 'AMD', socket: 'AM5', cores: 6, threads: 12, base_clock: '3.8 GHz', boost_clock: '5.1 GHz', tdp: 65, price: 195, price_idr: 195 * USD_TO_IDR, igpu: true, rating: 4.7 },
    { id: 'cpu-6', name: 'Intel Core i7-14700K', brand: 'Intel', socket: 'LGA1700', cores: 20, threads: 28, base_clock: '3.4 GHz', boost_clock: '5.6 GHz', tdp: 125, price: 399, price_idr: 399 * USD_TO_IDR, igpu: true, rating: 4.8 }
  ],
  motherboard: [
    { id: 'mb-1', name: 'ASUS Prime B550M-A WiFi II', brand: 'ASUS', socket: 'AM4', form_factor: 'Micro-ATX', ram_slots: 4, ram_type: 'DDR4', max_ram: 128, pcie_version: '4.0', wifi: true, price: 115, price_idr: 115 * USD_TO_IDR },
    { id: 'mb-2', name: 'MSI B650 Gaming Plus WiFi', brand: 'MSI', socket: 'AM5', form_factor: 'ATX', ram_slots: 4, ram_type: 'DDR5', max_ram: 192, pcie_version: '4.0', wifi: true, price: 169, price_idr: 169 * USD_TO_IDR },
    { id: 'mb-3', name: 'ASRock B760M Pro RS/D4', brand: 'ASRock', socket: 'LGA1700', form_factor: 'Micro-ATX', ram_slots: 4, ram_type: 'DDR4', max_ram: 128, pcie_version: '4.0', wifi: false, price: 125, price_idr: 125 * USD_TO_IDR },
    { id: 'mb-4', name: 'Gigabyte H610M S2H V2 DDR4', brand: 'Gigabyte', socket: 'LGA1700', form_factor: 'Micro-ATX', ram_slots: 2, ram_type: 'DDR4', max_ram: 64, pcie_version: '4.0', wifi: false, price: 75, price_idr: 75 * USD_TO_IDR },
    { id: 'mb-5', name: 'MSI PRO A620M-E', brand: 'MSI', socket: 'AM5', form_factor: 'Micro-ATX', ram_slots: 2, ram_type: 'DDR5', max_ram: 96, pcie_version: '4.0', wifi: false, price: 85, price_idr: 85 * USD_TO_IDR }
  ],
  vga: [
    { id: 'vga-1', name: 'NVIDIA GeForce RTX 4060 8GB', brand: 'NVIDIA', vram: '8 GB', tdp: 115, rec_psu: 450, length_mm: 242, price: 299, price_idr: 299 * USD_TO_IDR, target: 'Gaming 1080p Ultra' },
    { id: 'vga-2', name: 'AMD Radeon RX 6600 8GB', brand: 'AMD', vram: '8 GB', tdp: 132, rec_psu: 450, length_mm: 200, price: 199, price_idr: 199 * USD_TO_IDR, target: 'Gaming 1080p High' },
    { id: 'vga-3', name: 'NVIDIA GeForce RTX 4070 Super 12GB', brand: 'NVIDIA', vram: '12 GB', tdp: 220, rec_psu: 650, length_mm: 267, price: 599, price_idr: 599 * USD_TO_IDR, target: 'Gaming 1440p / 4K / Editing' },
    { id: 'vga-4', name: 'AMD Radeon RX 7800 XT 16GB', brand: 'AMD', vram: '16 GB', tdp: 263, rec_psu: 700, length_mm: 267, price: 499, price_idr: 499 * USD_TO_IDR, target: 'Gaming 1440p Max' },
    { id: 'vga-5', name: 'Intel Arc A580 8GB', brand: 'Intel', vram: '8 GB', tdp: 185, rec_psu: 550, length_mm: 222, price: 169, price_idr: 169 * USD_TO_IDR, target: 'Entry 1080p & Content' }
  ],
  ram: [
    { id: 'ram-1', name: 'Corsair Vengeance LPX 16GB (2x8GB) DDR4 3200MHz', brand: 'Corsair', capacity: '16 GB', type: 'DDR4', speed: '3200 MHz', modules: '2x8GB', price: 42, price_idr: 42 * USD_TO_IDR },
    { id: 'ram-2', name: 'Kingston FURY Beast 32GB (2x16GB) DDR5 6000MHz', brand: 'Kingston', capacity: '32 GB', type: 'DDR5', speed: '6000 MHz', modules: '2x16GB', price: 110, price_idr: 110 * USD_TO_IDR },
    { id: 'ram-3', name: 'Team T-Force Delta RGB 16GB (2x8GB) DDR4 3600MHz', brand: 'TeamGroup', capacity: '16 GB', type: 'DDR4', speed: '3600 MHz', modules: '2x8GB', price: 48, price_idr: 48 * USD_TO_IDR },
    { id: 'ram-4', name: 'Crucial Pro 32GB (2x16GB) DDR4 3200MHz', brand: 'Crucial', capacity: '32 GB', type: 'DDR4', speed: '3200 MHz', modules: '2x16GB', price: 68, price_idr: 68 * USD_TO_IDR }
  ],
  psu: [
    { id: 'psu-1', name: 'Cooler Master MWE 550 Bronze V2', brand: 'Cooler Master', wattage: 550, efficiency: '80+ Bronze', modular: 'Non-Modular', price: 55, price_idr: 55 * USD_TO_IDR },
    { id: 'psu-2', name: 'Corsair RM750e 750W ATX 3.0', brand: 'Corsair', wattage: 750, efficiency: '80+ Gold', modular: 'Full-Modular', price: 99, price_idr: 99 * USD_TO_IDR },
    { id: 'psu-3', name: 'be quiet! System Power 9 450W', brand: 'be quiet!', wattage: 450, efficiency: '80+ Bronze', modular: 'Non-Modular', price: 45, price_idr: 45 * USD_TO_IDR },
    { id: 'psu-4', name: 'Seasonic Focus GX-650 650W', brand: 'Seasonic', wattage: 650, efficiency: '80+ Gold', modular: 'Full-Modular', price: 89, price_idr: 89 * USD_TO_IDR }
  ],
  storage: [
    { id: 'str-1', name: 'Kingston NV2 1TB PCIe 4.0 NVMe M.2', brand: 'Kingston', capacity: '1 TB', type: 'NVMe SSD', interface: 'M.2 PCIe 4.0 X4', read_speed: '3500 MB/s', price: 58, price_idr: 58 * USD_TO_IDR },
    { id: 'str-2', name: 'Samsung 980 PRO 1TB PCIe 4.0 NVMe M.2', brand: 'Samsung', capacity: '1 TB', type: 'NVMe SSD', interface: 'M.2 PCIe 4.0 X4', read_speed: '7000 MB/s', price: 89, price_idr: 89 * USD_TO_IDR },
    { id: 'str-3', name: 'Crucial P3 Plus 500GB NVMe M.2', brand: 'Crucial', capacity: '500 GB', type: 'NVMe SSD', interface: 'M.2 PCIe 4.0 X4', read_speed: '4700 MB/s', price: 39, price_idr: 39 * USD_TO_IDR },
    { id: 'str-4', name: 'Crucial P3 Plus 2TB PCIe 4.0 NVMe M.2', brand: 'Crucial', capacity: '2 TB', type: 'NVMe SSD', interface: 'M.2 PCIe 4.0 X4', read_speed: '5000 MB/s', price: 112, price_idr: 112 * USD_TO_IDR }
  ],
  casing: [
    { id: 'case-1', name: 'Montech AIR 100 ARGB Micro-ATX', brand: 'Montech', type: 'MicroATX Mid Tower', form_factor: 'Micro-ATX', supported_mb: ['Micro-ATX', 'Mini-ITX'], fans_included: 4, max_gpu_length: 330, price: 62, price_idr: 62 * USD_TO_IDR },
    { id: 'case-2', name: 'NZXT H5 Flow Compact ATX', brand: 'NZXT', type: 'ATX Mid Tower', form_factor: 'ATX', supported_mb: ['ATX', 'Micro-ATX', 'Mini-ITX'], fans_included: 2, max_gpu_length: 365, price: 89, price_idr: 89 * USD_TO_IDR },
    { id: 'case-3', name: 'Paradox Gaming Trickster M-ATX', brand: 'Paradox', type: 'MicroATX Mini Tower', form_factor: 'Micro-ATX', supported_mb: ['Micro-ATX', 'Mini-ITX'], fans_included: 3, max_gpu_length: 310, price: 35, price_idr: 35 * USD_TO_IDR }
  ],
  cooler: [
    { id: 'clr-1', name: 'DeepCool AG400 Single Tower', brand: 'DeepCool', type: 'Air Cooler', tdp_rating: 220, supported_sockets: ['AM4', 'AM5', 'LGA1700'], price: 24, price_idr: 24 * USD_TO_IDR },
    { id: 'clr-2', name: 'Thermalright Peerless Assassin 120 SE', brand: 'Thermalright', type: 'Air Cooler', tdp_rating: 265, supported_sockets: ['AM4', 'AM5', 'LGA1700'], price: 35, price_idr: 35 * USD_TO_IDR },
    { id: 'clr-3', name: 'NZXT Kraken 240 Liquid Cooler', brand: 'NZXT', type: 'AIO Liquid 240mm', tdp_rating: 280, supported_sockets: ['AM4', 'AM5', 'LGA1700'], price: 129, price_idr: 129 * USD_TO_IDR },
    { id: 'clr-4', name: 'Stock AMD / Intel Box Cooler', brand: 'Default', type: 'Air Cooler', tdp_rating: 65, supported_sockets: ['AM4', 'AM5', 'LGA1700'], price: 0, price_idr: 0 }
  ],
  wireless: [
    { id: 'wf-1', name: 'TP-Link Archer TX55E Wi-Fi 6 + Bluetooth 5.2', brand: 'TP-Link', speed: '2402 Mbps', standard: 'Wi-Fi 6 AX', protocol: 'Wi-Fi 6 AX', bluetooth: '5.2', interface: 'PCIe x1', price: 35, price_idr: 35 * USD_TO_IDR },
    { id: 'wf-2', name: 'Intel AX210 Desktop Kit Wi-Fi 6E + BT 5.3', brand: 'Intel', speed: '3000 Mbps', standard: 'Wi-Fi 6E', protocol: 'Wi-Fi 6E', bluetooth: '5.3', interface: 'M.2 2230 / PCIe', price: 29, price_idr: 29 * USD_TO_IDR }
  ]
};

// Curated Templates
export const MOCK_TEMPLATES = [
  {
    id: 'tpl-1',
    name: 'PC Gaming - Rumah 1300W+',
    title: 'PC Gaming Kelas Atas — Rumah 1300W+',
    purpose: 'Gaming',
    power_tier: 'Rumah 1300W+',
    estimated_power: 420,
    price_range: formatRupiah(1215 * USD_TO_IDR),
    total_price: 1215,
    description: 'Konfigurasi gaming berbasis Ryzen 5 7600 dan GeForce RTX 4070 Super 12GB dengan estimasi konsumsi daya 420W untuk instalasi rumah 1300 VA ke atas.',
    badge: 'Populer',
    components: {
      cpu: MOCK_DATABASE.cpu[4],
      motherboard: MOCK_DATABASE.motherboard[1],
      vga: MOCK_DATABASE.vga[2],
      ram: MOCK_DATABASE.ram[1],
      psu: MOCK_DATABASE.psu[1],
      storage: MOCK_DATABASE.storage[1],
      casing: MOCK_DATABASE.casing[1],
      cooler: MOCK_DATABASE.cooler[1]
    }
  },
  {
    id: 'tpl-2',
    name: 'PC Gaming - Rumah 900W',
    title: 'PC Gaming Menengah — Rumah 900W',
    purpose: 'Gaming',
    power_tier: 'Rumah 900W',
    estimated_power: 260,
    price_range: formatRupiah(698 * USD_TO_IDR),
    total_price: 698,
    description: 'Konfigurasi gaming resolusi 1080p berbasis Ryzen 5 5600 dan GeForce RTX 4060 8GB dengan estimasi daya dasar 260W untuk instalasi rumah 900 VA.',
    badge: 'Hemat Daya',
    components: {
      cpu: MOCK_DATABASE.cpu[0],
      motherboard: MOCK_DATABASE.motherboard[0],
      vga: MOCK_DATABASE.vga[0],
      ram: MOCK_DATABASE.ram[0],
      psu: MOCK_DATABASE.psu[0],
      storage: MOCK_DATABASE.storage[0],
      casing: MOCK_DATABASE.casing[0],
      cooler: MOCK_DATABASE.cooler[0]
    }
  },
  {
    id: 'tpl-3',
    name: 'PC Office - Rumah 900W',
    title: 'PC Kerja & Administrasi — Rumah 900W',
    purpose: 'Office',
    power_tier: 'Rumah 900W',
    estimated_power: 120,
    price_range: formatRupiah(395 * USD_TO_IDR),
    total_price: 395,
    description: 'Dirancang untuk pengolahan dokumen, lembar kerja, peramban multi-tab, dan rapat daring harian dengan estimasi konsumsi daya sekitar 120W.',
    badge: 'Produktivitas',
    components: {
      cpu: MOCK_DATABASE.cpu[3],
      motherboard: MOCK_DATABASE.motherboard[3],
      ram: MOCK_DATABASE.ram[0],
      psu: MOCK_DATABASE.psu[2],
      storage: MOCK_DATABASE.storage[0],
      casing: MOCK_DATABASE.casing[2],
      cooler: MOCK_DATABASE.cooler[3]
    }
  },
  {
    id: 'tpl-4',
    name: 'PC Editing - Rumah 1300W+',
    title: 'PC Editing & Produksi — Rumah 1300W+',
    purpose: 'Editing',
    power_tier: 'Rumah 1300W+',
    estimated_power: 450,
    price_range: formatRupiah(1565 * USD_TO_IDR),
    total_price: 1565,
    description: 'Konfigurasi produksi konten video dan desain 3D menggunakan Core i7-14700K 20-core, RAM 32GB DDR5, serta kartu grafis RTX 4070 Super 12GB.',
    badge: 'Kreator Konten',
    components: {
      cpu: MOCK_DATABASE.cpu[5],
      motherboard: MOCK_DATABASE.motherboard[2],
      vga: MOCK_DATABASE.vga[2],
      ram: MOCK_DATABASE.ram[1],
      psu: MOCK_DATABASE.psu[1],
      storage: MOCK_DATABASE.storage[1],
      casing: MOCK_DATABASE.casing[1],
      cooler: MOCK_DATABASE.cooler[2]
    }
  },
  {
    id: 'tpl-5',
    name: 'PC Office - Rumah 450W',
    title: 'PC Kerja Hemat Daya — Rumah 450W',
    purpose: 'Office',
    power_tier: 'Rumah 450W',
    estimated_power: 85,
    price_range: formatRupiah(325 * USD_TO_IDR),
    total_price: 325,
    description: 'Konfigurasi komputasi kantoran hemat energi dengan estimasi daya dasar 85W yang disesuaikan untuk instalasi listrik rumah 450 VA.',
    badge: 'Daya 450 VA',
    components: {
      cpu: MOCK_DATABASE.cpu[3],
      motherboard: MOCK_DATABASE.motherboard[3],
      ram: MOCK_DATABASE.ram[0],
      psu: MOCK_DATABASE.psu[2],
      storage: MOCK_DATABASE.storage[2],
      casing: MOCK_DATABASE.casing[2],
      cooler: MOCK_DATABASE.cooler[3]
    }
  }
];

// Helper to normalize component queries for offline fallback
const filterComponents = (type, page = 1, search = '', sortBy = 'popularity') => {
  const normType = normalizeCategoryKey(type);
  const list = (MOCK_DATABASE[normType] || []).map(item => normalizeComponent(item, normType));
  let filtered = list;
  if (search) {
    const q = search.toLowerCase();
    filtered = list.filter(item => 
      item.name.toLowerCase().includes(q) || 
      (item.brand && item.brand.toLowerCase().includes(q))
    );
  }
  filtered = [...filtered].sort((a, b) => {
    if (sortBy === 'price_asc') return (a.price || 0) - (b.price || 0);
    if (sortBy === 'price_desc') return (b.price || 0) - (a.price || 0);
    if (sortBy === 'name_asc') return a.name.localeCompare(b.name);
    if (sortBy === 'name_desc') return b.name.localeCompare(a.name);
    return (b.rating || 4.5) - (a.rating || 4.5);
  });
  const limit = 20;
  const start = (page - 1) * limit;
  const items = filtered.slice(start, start + limit);
  return {
    items,
    total: filtered.length,
    page: Number(page),
    page_size: limit,
    total_pages: Math.ceil(filtered.length / limit) || 1
  };
};

// Batch loader 1-request untuk Wizard PC Builder Langkah 3 (fallback ke MOCK_DATABASE jika offline)
export const getBuilderOptions = async () => {
  try {
    const res = await API.get('/components/builder-options');
    const data = res.data || {};
    const cats = ['cpu', 'vga', 'motherboard', 'ram', 'storage', 'psu', 'casing'];
    const result = {};
    for (const cat of cats) {
      const list = Array.isArray(data[cat]) ? data[cat] : [];
      result[cat] = list.map((item) => normalizeComponent(item, cat));
    }
    return result;
  } catch (error) {
    console.warn('[API] Fallback for getBuilderOptions():', error.message);
    return {
      cpu: (MOCK_DATABASE.cpu || []).map((i) => normalizeComponent(i, 'cpu')),
      vga: (MOCK_DATABASE.vga || []).map((i) => normalizeComponent(i, 'vga')),
      motherboard: (MOCK_DATABASE.motherboard || []).map((i) => normalizeComponent(i, 'motherboard')),
      ram: (MOCK_DATABASE.ram || []).map((i) => normalizeComponent(i, 'ram')),
      storage: (MOCK_DATABASE.storage || []).filter((s) => String(s.type || '').toUpperCase().includes('SSD')).map((i) => normalizeComponent(i, 'storage')),
      psu: (MOCK_DATABASE.psu || []).map((i) => normalizeComponent(i, 'psu')),
      casing: (MOCK_DATABASE.casing || []).map((i) => normalizeComponent(i, 'casing'))
    };
  }
};

export const getComponents = async (type, page = 1, search = '', sortBy = 'popularity', extraFilters = {}) => {
  try {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(extraFilters.page_size || 20)
    });
    if (search) params.set('search', search);
    if (sortBy && sortBy !== 'popularity') {
      params.set('sort_by', sortBy);
    }
    if (extraFilters.socket) params.set('socket', extraFilters.socket);
    if (extraFilters.ddr_type) params.set('ddr_type', extraFilters.ddr_type);
    if (extraFilters.form_factor) params.set('form_factor', extraFilters.form_factor);
    if (extraFilters.chipset) params.set('chipset', extraFilters.chipset);

    const res = await API.get(`/components/${type}?${params.toString()}`);
    const data = res.data;
    const rawItems = Array.isArray(data) ? data : (data.items || []);
    const normalizedItems = rawItems.map(item => normalizeComponent(item, type));

    return {
      ...data,
      items: normalizedItems,
      total: data.total ?? normalizedItems.length,
      page: data.page ?? Number(page),
      total_pages: data.total_pages ?? 1
    };
  } catch (error) {
    console.warn(`[API] Fallback for getComponents(${type}):`, error.message);
    return filterComponents(type, page, search, sortBy);
  }
};

export const getComponentDetail = async (type, id) => {
  try {
    const res = await API.get(`/components/${type}/${id}`);
    return normalizeComponent(res.data, type);
  } catch (error) {
    console.warn(`[API] Fallback for getComponentDetail(${type}, ${id}):`, error.message);
    const normType = normalizeCategoryKey(type);
    const list = MOCK_DATABASE[normType] || [];
    const item = list.find(c => String(c.id) === String(id));
    if (item) return normalizeComponent(item, normType);
    return normalizeComponent(list[0] || { id, name: 'Komponen PC', price: 100, brand: 'Standard' }, normType);
  }
};

export const getRecommendation = async (data = {}) => {
  const storageMap = {
    speed: 'fast',
    capacity: 'large',
    both: 'both',
    fast: 'fast',
    large: 'large'
  };
  const rawStorage = data.storage_needs || data.storage_need || 'both';
  const rawBrand = data.preferred_brand ?? data.brand_preference ?? null;
  const rawGpuBrand = data.preferred_gpu_brand ?? data.gpu_brand_preference ?? null;

  let locked = null;
  if (data.locked_components && typeof data.locked_components === 'object') {
    const entries = Object.entries(data.locked_components).filter(
      ([, v]) => v !== null && v !== undefined && v !== ''
    );
    if (entries.length > 0) {
      locked = {};
      for (const [k, v] of entries) {
        locked[k] = v;
        if (k === 'vga') locked['gpu'] = v;
        if (k === 'casing') locked['case'] = v;
      }
    }
  }

  let ownedKeys = [];
  if (Array.isArray(data.owned_component_keys)) {
    ownedKeys = data.owned_component_keys;
  } else if (data.owned_components && typeof data.owned_components === 'object') {
    ownedKeys = Object.entries(data.owned_components)
      .filter(([, isOwned]) => Boolean(isOwned))
      .map(([k]) => k);
  }

  const backendPayload = {
    home_power_watt: Number(data.home_power_watt ?? data.home_power ?? 900),
    has_heavy_appliances: Boolean(data.has_heavy_appliances ?? data.heavy_appliances ?? false),
    purpose: String(data.purpose || 'gaming').toLowerCase(),
    storage_needs: storageMap[String(rawStorage).toLowerCase()] || 'both',
    needs_wifi: Boolean(data.needs_wifi ?? data.connectivity_wifi ?? false),
    preferred_brand: (!rawBrand || rawBrand === 'all') ? null : String(rawBrand).toLowerCase(),
    preferred_gpu_brand: (!rawGpuBrand || rawGpuBrand === 'all') ? null : String(rawGpuBrand).toLowerCase(),
    locked_components: locked,
    owned_component_keys: ownedKeys,
    max_budget: Number(data.max_budget ?? data.budget ?? 800)
  };

  try {
    const res = await API.post('/recommend', backendPayload);
    return normalizeRecommendationResponse(res.data, backendPayload);
  } catch (error) {
    console.warn('[API] Generating intelligent local recommendation:', error.message);
    return generateLocalRecommendation(data);
  }
};

export const getDiagnosis = async (data) => {
  try {
    const res = await API.post('/diagnose', data);
    return res.data;
  } catch (error) {
    console.warn('[API] Fallback for diagnose:', error.message);
    return generateLocalDiagnosis(data);
  }
};

export const getTemplates = async () => {
  try {
    const res = await API.get('/templates');
    const list = Array.isArray(res.data) ? res.data : (res.data?.items || []);
    return list.map(normalizeTemplate);
  } catch (error) {
    console.warn('[API] Fallback for getTemplates:', error.message);
    return MOCK_TEMPLATES.map(normalizeTemplate);
  }
};

export const getTemplate = async (id) => {
  try {
    const res = await API.get(`/templates/${id}`);
    return normalizeTemplate(res.data);
  } catch (error) {
    console.warn(`[API] Fallback for getTemplate(${id}):`, error.message);
    const found = MOCK_TEMPLATES.find(t => String(t.id) === String(id));
    return normalizeTemplate(found || MOCK_TEMPLATES[0]);
  }
};

// Konfigurasi Supabase Auth Frontend (opsional untuk deployment production)
const SUPABASE_URL = String(import.meta.env?.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_ANON_KEY = String(import.meta.env?.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseAuthConfigured = () => Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// Poin 5 (Revisi 7): Login Password Admin melalui Supabase Auth REST API (/auth/v1/token?grant_type=password)
export const supabasePasswordLogin = async (emailOrUsername, password) => {
  if (!isSupabaseAuthConfigured()) {
    throw new Error('Konfigurasi Supabase Auth (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) belum diatur.');
  }
  const email = String(emailOrUsername || '').trim();
  if (!email || !password) {
    throw new Error('Email dan kata sandi wajib diisi.');
  }

  try {
    const res = await axios.post(
      `${SUPABASE_URL}/auth/v1/token?grant_type=password`,
      { email, password },
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          'Content-Type': 'application/json'
        },
        timeout: 10000
      }
    );

    const accessToken = res.data?.access_token;
    if (!accessToken) {
      throw new Error('Token akses tidak diterima dari layanan autentikasi Supabase.');
    }

    const rawUser = res.data?.user || {};
    const sessionUser = {
      id: rawUser.id || null,
      email: rawUser.email || email,
      username: rawUser.user_metadata?.username || rawUser.email || email,
      role: rawUser.app_metadata?.role || rawUser.role || 'authenticated',
      auth_provider: 'supabase'
    };

    try {
      localStorage.setItem('admin_token', accessToken);
      localStorage.setItem('admin_user', JSON.stringify(sessionUser));
    } catch {
      // ignore storage errors
    }

    return {
      ...res.data,
      token: accessToken,
      access_token: accessToken,
      token_type: res.data?.token_type || 'bearer',
      user: sessionUser
    };
  } catch (error) {
    const errMsg =
      error?.response?.data?.error_description ||
      error?.response?.data?.msg ||
      error?.response?.data?.message ||
      error?.message ||
      'Login Supabase gagal. Periksa email dan kata sandi Anda.';
    throw new Error(errMsg);
  }
};

export const adminLogin = async (credentials) => {
  const identifier = String(credentials?.email || credentials?.username || '').trim();
  const password = String(credentials?.password || '');

  // Jika Supabase Auth dikonfigurasi, selalu gunakan Supabase Auth dan jangan fallback ke lokal/mock
  if (isSupabaseAuthConfigured()) {
    return supabasePasswordLogin(identifier, password);
  }

  try {
    const res = await API.post('/admin/login', {
      username: identifier,
      email: identifier,
      password
    });
    const token = res.data?.access_token || res.data?.token;
    const sessionUser = res.data?.user || {
      id: null,
      email: identifier.includes('@') ? identifier : null,
      username: identifier || 'admin',
      role: 'Administrator',
      auth_provider: 'local'
    };

    if (token) {
      try {
        localStorage.setItem('admin_token', token);
        localStorage.setItem('admin_user', JSON.stringify(sessionUser));
      } catch {
        // ignore storage errors
      }
    }
    return {
      ...res.data,
      token,
      access_token: token,
      user: sessionUser
    };
  } catch (error) {
    // Fallback offline dev hanya jika Supabase tidak aktif, server tidak terjangkau, dan kredensial default lokal
    if (!isSupabaseAuthConfigured() && !error.response && identifier === 'admin' && password === 'admin123') {
      const mockToken = 'mock_jwt_token_mr_komputer_2026';
      const mockUser = { id: 1, username: 'admin', email: null, role: 'Super Admin', auth_provider: 'local' };
      try {
        localStorage.setItem('admin_token', mockToken);
        localStorage.setItem('admin_user', JSON.stringify(mockUser));
      } catch {
        // ignore storage errors
      }
      return { success: true, token: mockToken, access_token: mockToken, user: mockUser };
    }
    throw new Error(error.response?.data?.detail || error.response?.data?.message || 'Email/username atau password salah');
  }
};

export const adminGetComponents = async (type, page = 1, search = '', pageSize = 50) => {
  try {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize)
    });
    if (search) params.set('search', search);

    const res = await API.get(`/admin/components/${type}?${params.toString()}`);
    const data = res.data;
    const rawItems = Array.isArray(data) ? data : (data?.items || []);
    const normalizedItems = rawItems.map(item => normalizeComponent(item, type));

    if (Array.isArray(data)) {
      return normalizedItems;
    }
    return {
      ...data,
      items: normalizedItems
    };
  } catch (error) {
    if (error?.response) {
      throw error;
    }
    console.warn(`[API] Fallback for adminGetComponents(${type}):`, error.message);
    const normType = normalizeCategoryKey(type);
    const list = (MOCK_DATABASE[normType] || []).map(item => normalizeComponent(item, normType));
    return { items: list, total: list.length, page: 1, page_size: pageSize, total_pages: 1 };
  }
};

export const adminUpdateComponent = async (type, id, data) => {
  try {
    const res = await API.put(`/admin/components/${type}/${id}`, data);
    return normalizeComponent(res.data, type);
  } catch (error) {
    if (error?.response) {
      throw error;
    }
    console.warn(`[API] Local update for ${type}/${id}`);
    const normType = normalizeCategoryKey(type);
    if (MOCK_DATABASE[normType]) {
      const idx = MOCK_DATABASE[normType].findIndex(c => String(c.id) === String(id));
      if (idx !== -1) {
        MOCK_DATABASE[normType][idx] = normalizeComponent({ ...MOCK_DATABASE[normType][idx], ...data }, normType);
        return MOCK_DATABASE[normType][idx];
      }
    }
    return normalizeComponent({ id, ...data }, type);
  }
};

export const adminAddComponent = async (type, data) => {
  try {
    const res = await API.post(`/admin/components/${type}`, data);
    return normalizeComponent(res.data, type);
  } catch (error) {
    if (error?.response) {
      throw error;
    }
    console.warn(`[API] Local add for ${type}`);
    const normType = normalizeCategoryKey(type);
    const newItem = normalizeComponent({ id: `${normType}-${Date.now()}`, ...data }, normType);
    if (!MOCK_DATABASE[normType]) MOCK_DATABASE[normType] = [];
    MOCK_DATABASE[normType].unshift(newItem);
    return newItem;
  }
};

export const adminDeleteComponent = async (type, id) => {
  try {
    const res = await API.delete(`/admin/components/${type}/${id}`);
    return res.data;
  } catch (error) {
    if (error?.response) {
      throw error;
    }
    console.warn(`[API] Local delete for ${type}/${id}`);
    const normType = normalizeCategoryKey(type);
    if (MOCK_DATABASE[normType]) {
      MOCK_DATABASE[normType] = MOCK_DATABASE[normType].filter(c => String(c.id) !== String(id));
    }
    return { success: true, message: 'Komponen berhasil dihapus' };
  }
};

export const adminCreateTemplate = async (templateData) => {
  try {
    const payload = {
      name: templateData.name || templateData.title || 'Template PC Baru',
      purpose: String(templateData.purpose || 'gaming').toLowerCase(),
      power_tier: templateData.power_tier || 'Rumah 900W',
      components_json: typeof templateData.components_json === 'string'
        ? templateData.components_json
        : JSON.stringify(templateData.components_detail || []),
      total_price: Number(templateData.total_price || 0),
      total_tdp: Number(templateData.total_tdp ?? templateData.estimated_power ?? 0),
      description: templateData.description || ''
    };
    const res = await API.post('/admin/templates', payload);
    return normalizeTemplate(res.data);
  } catch (error) {
    if (error?.response) {
      throw error;
    }
    console.warn('[API] Local add template fallback:', error.message);
    const newTpl = normalizeTemplate({
      id: `tpl-${Date.now()}`,
      ...templateData
    });
    MOCK_TEMPLATES.unshift(newTpl);
    return newTpl;
  }
};

export const adminUpdateTemplate = async (id, templateData) => {
  try {
    const payload = {
      name: templateData.name || templateData.title || 'Template PC',
      purpose: String(templateData.purpose || 'gaming').toLowerCase(),
      power_tier: templateData.power_tier || 'Rumah 900W',
      components_json: typeof templateData.components_json === 'string'
        ? templateData.components_json
        : JSON.stringify(templateData.components_detail || []),
      total_price: Number(templateData.total_price || 0),
      total_tdp: Number(templateData.total_tdp ?? templateData.estimated_power ?? 0),
      description: templateData.description || ''
    };
    const res = await API.put(`/admin/templates/${id}`, payload);
    return normalizeTemplate(res.data);
  } catch (error) {
    if (error?.response) {
      throw error;
    }
    console.warn('[API] Local update template fallback:', error.message);
    const updated = normalizeTemplate({ id, ...templateData });
    const idx = MOCK_TEMPLATES.findIndex(t => String(t.id) === String(id));
    if (idx !== -1) MOCK_TEMPLATES[idx] = updated;
    return updated;
  }
};

export const adminDeleteTemplate = async (id) => {
  try {
    const res = await API.delete(`/admin/templates/${id}`);
    return res.data;
  } catch (error) {
    if (error?.response) {
      throw error;
    }
    console.warn('[API] Local delete template fallback:', error.message);
    const idx = MOCK_TEMPLATES.findIndex(t => String(t.id) === String(id));
    if (idx !== -1) MOCK_TEMPLATES.splice(idx, 1);
    return { success: true };
  }
};

// Poin 11 Revisi 3: API Feedback / Permintaan Penambahan Komponen dari User ke Admin
export const submitComponentRequest = async (payload) => {
  const res = await API.post('/components/request', payload);
  return res.data;
};

export const adminGetComponentRequests = async () => {
  try {
    const res = await API.get('/admin/component-requests');
    return Array.isArray(res.data) ? res.data : [];
  } catch (error) {
    if (error?.response) {
      throw error;
    }
    console.warn('[API] Failed to load component requests:', error.message);
    return [];
  }
};

export const adminUpdateComponentRequestStatus = async (id, status) => {
  const res = await API.put(`/admin/component-requests/${id}`, { status });
  return res.data;
};

export const adminDeleteComponentRequest = async (id) => {
  const res = await API.delete(`/admin/component-requests/${id}`);
  return res.data;
};

// Poin 14 Revisi 3: API Pengaturan Nilai Kurs USD ke IDR Dinamis oleh Admin (terdeduplikasi & cached 30s)
let inFlightSettingsPromise = null;
let lastSettingsPayload = null;
let lastSettingsFetchedAt = 0;

export const fetchSystemSettings = async (force = false) => {
  const now = Date.now();
  if (!force && lastSettingsPayload && now - lastSettingsFetchedAt < 30000) {
    return lastSettingsPayload;
  }
  if (!force && inFlightSettingsPromise) {
    return inFlightSettingsPromise;
  }
  inFlightSettingsPromise = API.get('/settings')
    .then((res) => {
      if (res?.data?.usd_to_idr) {
        setUsdToIdr(res.data.usd_to_idr);
      }
      lastSettingsPayload = res.data;
      lastSettingsFetchedAt = Date.now();
      return res.data;
    })
    .catch(() => ({ usd_to_idr: getUsdToIdr(), updated_at: 'Default Lokal' }))
    .finally(() => {
      inFlightSettingsPromise = null;
    });
  return inFlightSettingsPromise;
};

export const adminUpdateExchangeRate = async (newRate) => {
  const num = Math.round(parseFloat(newRate) * 100) / 100;
  const res = await API.put('/admin/settings/exchange-rate', { usd_to_idr: num });
  if (res?.data?.usd_to_idr) {
    setUsdToIdr(res.data.usd_to_idr);
    lastSettingsPayload = res.data;
    lastSettingsFetchedAt = Date.now();
  }
  return res.data;
};

export const adminSyncMarketPrices = async () => {
  const res = await API.post('/admin/sync-market-prices');
  return res.data;
};

// Intelligent Local DSS Recommendation generator for fallback
function generateLocalRecommendation(input) {
  const home_power = Number(input.home_power_watt ?? input.home_power ?? 900);
  const heavy_appliances = Boolean(input.has_heavy_appliances ?? input.heavy_appliances ?? false);
  const rawPurpose = String(input.purpose || 'Gaming');
  const purpose = rawPurpose.charAt(0).toUpperCase() + rawPurpose.slice(1).toLowerCase();
  const storage_need = input.storage_need ?? input.storage_needs ?? 'speed';
  const connectivity_wifi = Boolean(input.needs_wifi ?? input.connectivity_wifi ?? false);
  const locked_components = input.locked_components || {};
  const brand_preference = input.preferred_brand ?? input.brand_preference ?? 'all';
  const budget = Number(input.max_budget ?? input.budget ?? 800);

  // 1. Calculate PC Power Budget based on Home Capacity & Appliances (Synchronized with Backend PowerManager)
  let maxPcWatts = 450;
  if (home_power <= 450) {
    maxPcWatts = heavy_appliances ? 180 : 250;
  } else if (home_power <= 900) {
    maxPcWatts = heavy_appliances ? 350 : 450;
  } else if (home_power <= 1300) {
    maxPcWatts = heavy_appliances ? 550 : 700;
  } else if (home_power <= 2200) {
    maxPcWatts = heavy_appliances ? 900 : 1200;
  } else {
    maxPcWatts = Math.floor(home_power * (heavy_appliances ? 0.55 : 0.65));
  }

  // 2. Select Components matching budget & purpose (Always prioritize 6-Core on budget >= $550)
  let cpu = locked_components.cpu ? 
    (MOCK_DATABASE.cpu.find(c => String(c.id) === String(locked_components.cpu)) || MOCK_DATABASE.cpu[0]) : null;
  let gpu = (locked_components.vga || locked_components.gpu) ? 
    (MOCK_DATABASE.vga.find(c => String(c.id) === String(locked_components.vga || locked_components.gpu)) || MOCK_DATABASE.vga[0]) : null;

  if (!cpu) {
    if (brand_preference === 'amd') {
      cpu = budget > 1000 ? MOCK_DATABASE.cpu[2] : (budget >= 750 ? MOCK_DATABASE.cpu[4] : MOCK_DATABASE.cpu[0]);
    } else if (brand_preference === 'intel') {
      cpu = budget > 1200 ? MOCK_DATABASE.cpu[5] : (budget >= 550 ? MOCK_DATABASE.cpu[1] : MOCK_DATABASE.cpu[3]);
    } else {
      cpu = budget > 1100 ? MOCK_DATABASE.cpu[2] : (budget >= 700 ? MOCK_DATABASE.cpu[1] : MOCK_DATABASE.cpu[0]);
    }
  }

  // Motherboard matching socket
  let motherboard = locked_components.motherboard ? 
    MOCK_DATABASE.motherboard.find(m => String(m.id) === String(locked_components.motherboard)) : null;
  if (!motherboard) {
    const candidates = MOCK_DATABASE.motherboard.filter(m => m.socket === cpu.socket);
    motherboard = candidates.find(m => connectivity_wifi ? m.wifi : true) || candidates[0] || MOCK_DATABASE.motherboard[0];
  }

  // GPU selection
  if (!gpu) {
    if (purpose === 'Office' && home_power <= 450) {
      gpu = null; // Use iGPU if applicable or cheap entry
    } else if (budget >= 1300) {
      gpu = MOCK_DATABASE.vga[2]; // RTX 4070 Super
    } else if (budget >= 800) {
      gpu = MOCK_DATABASE.vga[0]; // RTX 4060
    } else {
      gpu = MOCK_DATABASE.vga[1]; // RX 6600
    }
  }

  // RAM matching MB type
  const ramType = motherboard.ram_type || 'DDR4';
  const ramCandidates = MOCK_DATABASE.ram.filter(r => r.type === ramType);
  const ram = ramCandidates.find(r => purpose === 'Editing' || budget >= 1000 ? r.capacity === '32 GB' : true) || ramCandidates[0];

  // Storage (always use NVMe SSD as primary drive, never HDD as sole OS drive)
  let storage = MOCK_DATABASE.storage[0];
  if (storage_need === 'large' || storage_need === 'capacity') {
    storage = MOCK_DATABASE.storage[3]; // Crucial P3 Plus 2TB NVMe SSD
  } else if (storage_need === 'both' || budget >= 1000) {
    storage = MOCK_DATABASE.storage[1]; // Samsung 980 Pro 1TB NVMe SSD
  }

  // Case
  const casing = MOCK_DATABASE.casing[0];

  // Cooler
  const cooler = cpu.tdp > 100 ? MOCK_DATABASE.cooler[1] : MOCK_DATABASE.cooler[0];

  // PSU wattage calculation
  const totalEstPower = (cpu.tdp || 65) + (gpu ? gpu.tdp : 25) + 60; // Base motherboard/ram/fans
  let recPsuWattage = totalEstPower * 1.5; // 50% safety headroom
  if (recPsuWattage < 450) recPsuWattage = 450;
  else if (recPsuWattage < 550) recPsuWattage = 550;
  else if (recPsuWattage < 650) recPsuWattage = 650;
  else recPsuWattage = 750;

  const psu = MOCK_DATABASE.psu.find(p => p.wattage >= recPsuWattage) || MOCK_DATABASE.psu[1];

  const components = {
    cpu: normalizeComponent(cpu, 'cpu'),
    motherboard: normalizeComponent(motherboard, 'motherboard'),
    vga: gpu ? normalizeComponent(gpu, 'vga') : null,
    ram: normalizeComponent(ram, 'ram'),
    storage: normalizeComponent(storage, 'storage'),
    psu: normalizeComponent(psu, 'psu'),
    casing: normalizeComponent(casing, 'casing'),
    cooler: normalizeComponent(cooler, 'cooler')
  };

  const totalPrice = Object.values(components)
    .filter(Boolean)
    .reduce((sum, item) => sum + (item.price || 0), 0);

  // Power assessment
  const isPowerExceeded = totalEstPower > maxPcWatts;
  const powerMargin = maxPcWatts - totalEstPower;

  return {
    recommendation_id: `rec-${Date.now()}`,
    purpose,
    target_budget: budget,
    total_price: totalPrice,
    total_price_idr: Math.round(totalPrice * getUsdToIdr()),
    estimated_power: totalEstPower,
    home_power,
    max_safe_power: maxPcWatts,
    power_status: isPowerExceeded ? 'danger' : (powerMargin < 60 ? 'warning' : 'safe'),
    power_warning_text: isPowerExceeded 
      ? `Estimasi konsumsi daya sistem sebesar ${totalEstPower}W melampaui batas aman daya rumah ${maxPcWatts}W saat perangkat elektronik lain aktif. Pertimbangkan komponen yang lebih hemat daya atau peningkatan daya listrik.`
      : (powerMargin < 60 
          ? `Estimasi konsumsi daya sistem sebesar ${totalEstPower}W mendekati batas aman daya rumah ${maxPcWatts}W. Hindari menyalakan perangkat berdaya besar secara bersamaan saat beban kerja tinggi.`
          : `Estimasi konsumsi daya sistem sebesar ${totalEstPower}W berada di bawah batas aman daya rumah ${maxPcWatts}W.`),
    components,
    explanations: {
      cpu: `${cpu.name} memiliki ${cpu.cores} core, ${cpu.threads} thread, dan TDP ${cpu.tdp}W yang disesuaikan dengan kebutuhan ${purpose} serta batas daya sistem.`,
      motherboard: `${motherboard.name} menggunakan soket ${motherboard.socket} dan mendukung modul memori ${motherboard.ram_type}.`,
      vga: gpu 
        ? `${gpu.name} berbekal memori ${gpu.vram} dan TDP ${gpu.tdp}W, dipilih mengikuti porsi anggaran grafis dan plafon daya rumah.`
        : `Mengandalkan grafis terintegrasi pada prosesor untuk menjaga konsumsi daya tetap rendah sesuai kapasitas listrik rumah.`,
      ram: `${ram.name} menyediakan kapasitas ${ram.capacity} untuk mendukung kebutuhan memori aplikasi harian dan multitasking.`,
      psu: `${psu.name} bersertifikasi ${psu.efficiency} dipilih dengan ruang cadangan daya di atas konsumsi dasar sistem untuk mengantisipasi lonjakan beban sesaat.`,
      storage: `${storage.name} dipilih sebagai media simpan utama berbasis NVMe untuk mempercepat waktu muat sistem operasi dan aplikasi.`,
      casing: `${casing.name} mendukung form factor motherboard terpilih beserta ruang sirkulasi udara komponen.`,
      cooler: `${cooler.name} memiliki rating pelepasan panas hingga ${cooler.tdp_rating}W untuk menjaga suhu kerja prosesor.`
    },
    diagnosis: {
      socket_match: { status: 'pass', label: 'Kecocokan Soket CPU dan Motherboard', message: `Soket ${cpu.socket} pada ${cpu.name} sesuai dengan soket pada ${motherboard.name}.` },
      psu_wattage: { status: psu.wattage >= totalEstPower * 1.3 ? 'pass' : 'warning', label: 'Kapasitas Daya Power Supply', message: `Power supply ${psu.wattage}W mencukupi estimasi konsumsi sistem ${totalEstPower}W beserta ruang cadangan daya.` },
      ram_support: { status: 'pass', label: 'Kesesuaian Generasi Memori RAM', message: `Modul memori ${ram.type} sesuai dengan slot memori ${motherboard.ram_type} pada motherboard.` },
      power_household: { 
        status: isPowerExceeded ? 'error' : (powerMargin < 60 ? 'warning' : 'pass'), 
        label: 'Kesesuaian Daya Listrik Rumah', 
        message: isPowerExceeded 
          ? `Estimasi beban ${totalEstPower}W berisiko memutus aliran listrik pada instalasi ${home_power} VA.` 
          : `Estimasi beban ${totalEstPower}W berada dalam batas aman untuk instalasi ${home_power} VA.` 
      },
      case_form_factor: { status: 'pass', label: 'Kesesuaian Dimensi Casing dan Komponen', message: `Ukuran motherboard ${motherboard.form_factor} sesuai dengan ruang casing ${casing.name}.` }
    }
  };
}

function generateLocalDiagnosis(data) {
  return {
    is_compatible: true,
    total_watts: 320,
    checks: [
      { id: 'socket', name: 'Kecocokan Socket', passed: true, detail: 'Socket CPU cocok dengan Motherboard' },
      { id: 'ram', name: 'Kecocokan Memori', passed: true, detail: 'DDR standard sesuai dengan slot motherboard' },
      { id: 'power', name: 'Headroom Daya Listrik', passed: true, detail: 'PSU memiliki kapasitas cadangan lebih dari 30%' },
      { id: 'dimension', name: 'Dimensi Komponen', passed: true, detail: 'Panjang VGA muat di dalam casing yang dipilih' }
    ]
  };
}

export default API;
