import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { 
  Zap, 
  Gamepad2, 
  Clapperboard, 
  Briefcase, 
  Wifi, 
  Sliders, 
  DollarSign, 
  ArrowLeft, 
  ArrowRight, 
  Sparkles, 
  Check, 
  Cpu, 
  Layers,
  AlertCircle,
  AlertTriangle,
  Info,
  Search,
  ChevronDown,
  X,
  PackageCheck,
  ShoppingCart,
  Lightbulb,
  Lock,
  HardDrive,
  Box,
  ShieldAlert,
  ShieldCheck,
  MessageSquarePlus,
  CheckCircle2,
  RotateCcw
} from 'lucide-react';
import {
  getRecommendation,
  getComponents,
  getBuilderOptions,
  getComponentDetail,
  MOCK_DATABASE,
  getUsdToIdr,
  formatExchangeRate,
  SECOND_HAND_DEPRECIATION,
  formatRupiah
} from '../api/api';
import PowerIndicator from '../components/PowerIndicator';
import ComponentRequestModal from '../components/ComponentRequestModal';
import './Builder.css';

const BASE_MIN_BUDGET_IDR = 4250000;
const MAX_SLIDER_BUDGET_IDR = 42500000;

const BUDGET_PRESETS_IDR = [
  { label: 'Rp 5 Juta', value: 5000000 },
  { label: 'Rp 8,5 Juta', value: 8500000 },
  { label: 'Rp 13,5 Juta', value: 13500000 },
  { label: 'Rp 20 Juta', value: 20000000 },
  { label: 'Rp 34 Juta', value: 34000000 }
];

// Helper: Deduplikasi dan urutkan komponen populer/modern agar daftar pemilih Langkah 3 rapi
const deduplicateAndSortOptions = (items = [], type = '') => {
  const seen = new Set();
  const unique = [];
  for (const item of items) {
    if (!item || !item.name) continue;
    const priceNum = Number(item.price || 0);
    if (priceNum <= 0) continue;
    const normName = item.name.trim().toLowerCase();
    if (seen.has(normName)) continue;
    seen.add(normName);
    unique.push(item);
  }

  const popularRegex = {
    cpu: /9800x3d|7800x3d|7600|7500f|5600|5700x|8600g|8500g|14700|14600|14400|13600|13400|12700|12600|12400|12100/i,
    vga: /5080|5070|4080|4070|4060|3060|7800 xt|7700 xt|7600|6700 xt|6600|9070|9060/i,
    motherboard: /b650|x870|b550|a620|b760|z790|h610/i,
    ram: /vengeance|fury|trident|t-force|flare|ripjaws|crucial/i,
    storage: /990 pro|980 pro|sn850x|sn770|sn580|p3 plus|nv2|nv3|ud90|mp44/i,
    psu: /mag a|rm|cx|pure power|focus|toughpower|core reactor|leadex/i,
    casing: /4000d|h5|h6|h7|lancool|pop air|montech|nr200|q300l|xt pro/i
  }[type];

  return unique.sort((a, b) => {
    const aPop = popularRegex && popularRegex.test(a.name) ? 1 : 0;
    const bPop = popularRegex && popularRegex.test(b.name) ? 1 : 0;
    if (bPop !== aPop) return bPop - aPop;
    return (a.price || 0) - (b.price || 0);
  });
};

// Helper Poin 6 (Revisi 3): Cek kompatibilitas ukuran Form Factor Motherboard dengan tipe Casing
const isMoboCompatibleWithCase = (moboFormFactor = '', caseType = '') => {
  if (!moboFormFactor || !caseType) return true;
  const mf = String(moboFormFactor).toLowerCase().trim();
  const ct = String(caseType).toLowerCase().trim();

  if (ct.includes('mini itx') || ct.includes('htpc')) {
    return mf.includes('mini itx') || mf.includes('mini-itx');
  }
  if (ct.includes('microatx') || ct.includes('micro atx') || ct.includes('matx')) {
    return mf.includes('micro atx') || mf.includes('micro-atx') || mf.includes('matx') || mf.includes('mini itx') || mf.includes('mini-itx');
  }
  if (ct.includes('mid tower') && !ct.includes('full tower')) {
    return !mf.includes('eatx') && !mf.includes('e-atx') && !mf.includes('xl-atx');
  }
  return true;
};

// Helper Poin 8 (Revisi 4) & Poin 4 (Revisi 5): Cek kompatibilitas soket CPU dengan generasi DDR RAM (DDR3, DDR4, DDR5)
const isCpuSocketCompatibleWithDdr = (socket = '', ddrType = '') => {
  if (!socket || !ddrType) return true;
  const s = String(socket).toUpperCase().trim();
  const ddr = String(ddrType).toUpperCase().trim();
  if (ddr.includes('DDR3')) {
    return (
      s.includes('LGA1155') ||
      s.includes('LGA1150') ||
      s.includes('LGA1156') ||
      s.includes('LGA775') ||
      s.includes('AM3') ||
      s.includes('FM2')
    );
  }
  if (ddr.includes('DDR4')) {
    return s.includes('AM4') || s.includes('LGA1700') || s.includes('LGA1200') || s.includes('LGA1151');
  }
  if (ddr.includes('DDR5')) {
    return s.includes('AM5') || s.includes('LGA1700') || s.includes('LGA1851');
  }
  return true;
};

// Poin 5 (Revisi 3): Generator konten Infobox Edukasi Pintar untuk Preferensi Brand CPU (Ringkas, 2 Poin Padat)
const getCpuBrandEduInfo = (brand, purpose) => {
  const purposeLabel = purpose === 'Gaming' ? 'Gaming' : purpose === 'Editing' ? 'Editing & Produksi' : 'Office & Bisnis';

  if (brand === 'amd') {
    return {
      title: 'AMD Ryzen — Soket AM4 & AM5',
      badge: purpose === 'Gaming'
        ? 'Sesuai untuk Gaming'
        : purpose === 'Editing'
          ? 'Multi-Core Efisien'
          : 'Grafis Terintegrasi Radeon',
      badgeClass: 'badge-match-high',
      archDesc:
        'Menawarkan konsumsi daya terukur dengan opsi arsitektur 3D V-Cache pada kelas atas serta kesinambungan soket AM5 untuk pembaruan ke depan.',
      purposeDesc:
        purpose === 'Gaming'
          ? 'Mendukung beban game modern melalui seri Ryzen non-G ber-cache penuh maupun seri X3D dengan konsumsi daya efisien.'
          : purpose === 'Editing'
            ? 'Pada rakitan ber-VGA diskrit, sistem mengutamakan seri Ryzen non-G ber-cache penuh agar porsi anggaran lebih optimal untuk kartu grafis dan RAM.'
            : 'Seri Ryzen G menyediakan grafis terintegrasi Radeon sehingga pekerjaan kantor dapat berjalan tanpa kartu grafis terpisah.'
    };
  }

  if (brand === 'intel') {
    return {
      title: 'Intel Core — Arsitektur Hybrid',
      badge: purpose === 'Editing'
        ? 'Efisiensi Seri F & QuickSync'
        : purpose === 'Gaming'
          ? 'Frekuensi Boost Tinggi'
          : 'Komputasi Harian',
      badgeClass: 'badge-match-high',
      archDesc:
        'Memadukan Performance Cores dan Efficiency Cores untuk multitasking, tersedia dalam seri F yang hemat anggaran maupun varian non-F dengan Intel QuickSync.',
      purposeDesc:
        purpose === 'Editing'
          ? 'Pada anggaran menengah, seri F membantu mengalihkan dana ke kartu grafis RTX dan RAM 32GB, sedangkan kelas atas mendukung akselerasi QuickSync.'
          : purpose === 'Gaming'
            ? 'Seri Core F menawarkan rasio harga terhadap performa gaming yang tinggi saat dipadukan dengan kartu grafis diskrit.'
            : 'Sesuai untuk pekerjaan administrasi harian; pilih varian non-F apabila tidak menggunakan kartu grafis terpisah.'
    };
  }

  return {
    title: 'Seleksi Otomatis Berdasarkan Anggaran',
    badge: `Sesuai untuk ${purposeLabel}`,
    badgeClass: 'badge-match-neutral',
    archDesc:
      'Sistem membandingkan prosesor AMD Ryzen dan Intel Core secara langsung untuk mencari spesifikasi yang paling proporsional dengan anggaran.',
    purposeDesc:
      `Menyeleksi prosesor yang sesuai untuk kebutuhan ${purposeLabel} sekaligus mengikuti batas daya listrik rumah Anda.`
  };
};

// Poin 5 (Revisi 3): Generator konten Infobox Edukasi Pintar untuk Preferensi Brand VGA (Ringkas, 2 Poin Padat)
const getGpuBrandEduInfo = (gpuBrand, purpose) => {
  const purposeLabel = purpose === 'Gaming' ? 'Gaming' : purpose === 'Editing' ? 'Editing & Produksi' : 'Office & Bisnis';

  if (gpuBrand === 'nvidia') {
    return {
      title: 'NVIDIA GeForce RTX / GTX',
      badge: purpose === 'Editing'
        ? 'Akselerasi CUDA & NVENC'
        : purpose === 'Gaming'
          ? 'Dukungan DLSS & Ray Tracing'
          : 'Output Multi-Monitor',
      badgeClass: 'badge-match-high',
      archDesc:
        'Menyediakan dukungan CUDA Cores, teknologi peningkatan resolusi DLSS, Ray Tracing, serta encoder video NVENC.',
      purposeDesc:
        purpose === 'Editing'
          ? 'Banyak aplikasi kreatif seperti Premiere Pro, DaVinci Resolve, dan Blender mendukung akselerasi perangkat keras berbasis CUDA.'
          : purpose === 'Gaming'
            ? 'Mendukung fitur DLSS pada judul game yang kompatibel dengan efisiensi daya generasi RTX modern.'
            : 'Pada PC Office, kartu grafis terpisah umumnya hanya dibutuhkan bila prosesor tidak memiliki grafis bawaan atau untuk banyak layar.'
    };
  }

  if (gpuBrand === 'amd') {
    return {
      title: 'AMD Radeon RX Series',
      badge: purpose === 'Gaming'
        ? 'Fokus Performa Rasterisasi'
        : purpose === 'Editing'
          ? 'Kapasitas VRAM Lebih Besar'
          : 'Grafis Tambahan',
      badgeClass: 'badge-match-high',
      archDesc:
        'Menawarkan kapasitas VRAM yang umumnya lebih lega serta fokus pada kinerja rasterisasi di kelas harga setara.',
      purposeDesc:
        purpose === 'Gaming'
          ? 'Menyediakan rasio harga terhadap kinerja rasterisasi yang kompetitif beserta kapasitas VRAM memadai untuk tekstur game modern.'
          : purpose === 'Editing'
            ? 'Kapasitas VRAM membantu pemutaran timeline resolusi tinggi, meski sebagian render 3D lebih optimal pada arsitektur CUDA.'
            : 'Untuk PC Office, sistem mengutamakan grafis terintegrasi kecuali bila Anda mengunci prosesor tanpa grafis bawaan.'
    };
  }

  return {
    title: 'Seleksi Kartu Grafis Otomatis',
    badge: `Sesuai untuk ${purposeLabel}`,
    badgeClass: 'badge-match-neutral',
    archDesc:
      'Membandingkan kandidat NVIDIA GeForce dan AMD Radeon yang tersedia berdasarkan sisa anggaran, ukuran casing, dan batas daya.',
    purposeDesc:
      purpose === 'Office'
        ? 'Untuk kebutuhan Office, sistem memprioritaskan grafis terintegrasi yang hemat energi, atau kartu grafis daya rendah bila prosesor tanpa grafis bawaan.'
        : `Untuk ${purposeLabel}, sistem memilih kartu grafis tertinggi yang masuk dalam anggaran dan batas daya listrik rumah.`
  };
};

const SLOT_ICON_MAP = {
  cpu: Cpu,
  vga: Zap,
  motherboard: Layers,
  ram: Box,
  storage: HardDrive,
  psu: Zap,
  casing: Box
};

// Poin 12, Poin 2.2 & Poin 4 (Revisi 4): Flat Minimalist Hardware Slot Card + Debounced Server Search
const SearchableComponentPicker = ({
  label,
  subLabel,
  placeholder = 'Dipilihkan Otomatis oleh SPK',
  options = [],
  selectedId = '',
  selectedItemObj = null,
  onSelect,
  isOwned = false,
  onToggleOwned,
  renderBadges,
  homePower = 900,
  purpose = 'Gaming',
  compType = '',
  filterItem = null,
  decorateItem = null
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [remoteResults, setRemoteResults] = useState([]);
  const [searchingServer, setSearchingServer] = useState(false);
  const wrapperRef = useRef(null);

  const SlotIcon = SLOT_ICON_MAP[compType] || Cpu;

  const selectedItem = useMemo(() => {
    if (!selectedId) return null;
    return (
      options.find(item => String(item.id) === String(selectedId)) ||
      remoteResults.find(item => String(item.id) === String(selectedId)) ||
      (selectedItemObj && String(selectedItemObj.id) === String(selectedId) ? selectedItemObj : null)
    );
  }, [options, remoteResults, selectedId, selectedItemObj]);

  // Tutup dropdown saat klik di luar
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Poin 2.2 Revisi 4: Pencarian Live Server-Side (Debounced 300ms) ke API Katalog saat mengetik >= 2 huruf
  useEffect(() => {
    if (!isOpen || !compType) return undefined;
    const q = searchTerm.trim();
    if (q.length < 2) {
      setRemoteResults([]);
      setSearchingServer(false);
      return undefined;
    }

    let active = true;
    setSearchingServer(true);
    const timer = setTimeout(async () => {
      try {
        const res = await getComponents(compType, 1, q, 'popularity', { page_size: 100 });
        if (!active) return;
        const rawItems = Array.isArray(res) ? res : (res.items || []);
        const validItems = rawItems.filter(it => it && it.name && Number(it.price || 0) > 0);
        setRemoteResults(validItems);
      } catch (err) {
        if (active) setRemoteResults([]);
      } finally {
        if (active) setSearchingServer(false);
      }
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [isOpen, compType, searchTerm]);

  const filteredOptions = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return options.slice(0, 80);

    const seenIds = new Set();
    const seenNames = new Set();
    const combined = [];

    const pushCandidate = (rawItem, fromServer = false) => {
      if (!rawItem || !rawItem.name) return;
      const idKey = String(rawItem.id);
      const nameKey = rawItem.name.trim().toLowerCase();
      if (seenIds.has(idKey) || seenNames.has(nameKey)) return;

      if (fromServer && typeof filterItem === 'function' && !filterItem(rawItem)) {
        return;
      }

      const item = fromServer && typeof decorateItem === 'function' ? decorateItem(rawItem) : rawItem;
      const text = `${item.name || ''} ${item.brand || ''} ${item.socket || ''} ${item.chipset || ''} ${item.type || ''}`.toLowerCase();
      if (!text.includes(q)) return;

      seenIds.add(idKey);
      seenNames.add(nameKey);
      combined.push(item);
    };

    options.forEach(item => pushCandidate(item, false));
    remoteResults.forEach(item => pushCandidate(item, true));

    return combined.slice(0, 80);
  }, [options, remoteResults, searchTerm, filterItem, decorateItem]);

  const currentRate = getUsdToIdr();
  const itemPriceIdr = selectedItem
    ? (selectedItem.price_idr || Math.round((selectedItem.price || 0) * currentRate))
    : 0;

  return (
    <div
      className={`locked-item-box ${selectedItem ? 'is-locked' : 'is-auto'} ${isOpen ? 'is-dropdown-open' : ''}`}
      ref={wrapperRef}
    >
      {/* Poin 4.1 Revisi 4: Flat Minimalist Slot Header dengan Ikon Kategori & Status Badge */}
      <div className="picker-label-row">
        <div className="picker-slot-title-group">
          <div className={`picker-slot-icon ${selectedItem ? 'locked' : ''}`}>
            <SlotIcon size={17} />
          </div>
          <div className="picker-slot-headings">
            <label className="picker-main-label">{label}</label>
            {subLabel && <span className="picker-sub-label">{subLabel}</span>}
          </div>
        </div>

        <div className="picker-slot-status-right">
          {selectedItem ? (
            <>
              <span className="slot-state-badge locked">
                <Lock size={11} /> Terkunci
              </span>
              <button
                type="button"
                className="picker-clear-btn"
                onClick={() => {
                  onSelect('', null);
                  setIsOpen(false);
                }}
                title="Reset ke mode otomatis SPK"
              >
                <X size={13} /> Reset
              </button>
            </>
          ) : (
            <span className="slot-state-badge auto">Otomatis Optimal</span>
          )}
        </div>
      </div>

      {/* Poin 4.2 Revisi 4: Flat Action Surface Trigger */}
      <div className={`custom-picker-container ${isOpen ? 'is-open' : ''} ${selectedItem ? 'has-value' : ''}`}>
        <button
          type="button"
          className="custom-picker-trigger"
          onClick={() => setIsOpen(prev => !prev)}
        >
          {selectedItem ? (
            <div className="trigger-selected-content">
              <div className="trigger-selected-main">
                <span className="trigger-item-name">{selectedItem.name}</span>
                <div className="trigger-item-badges">
                  {renderBadges && renderBadges(selectedItem)}
                </div>
              </div>
              <div className="trigger-selected-right">
                <div className="trigger-selected-price">
                  {isOwned ? (
                    <span className="price-tag-owned">Milik Sendiri • Rp 0</span>
                  ) : (
                    <span className="price-tag-buy">{formatRupiah(itemPriceIdr)}</span>
                  )}
                </div>
                <span className="trigger-change-pill">
                  Ganti <ChevronDown size={14} className={`trigger-chevron ${isOpen ? 'rotated' : ''}`} />
                </span>
              </div>
            </div>
          ) : (
            <div className="trigger-empty-surface">
              <span className="trigger-placeholder">{placeholder}</span>
              <span className="trigger-choose-capsule">
                + Pilih Komponen <ChevronDown size={14} className={`trigger-chevron ${isOpen ? 'rotated' : ''}`} />
              </span>
            </div>
          )}
        </button>

        {/* Dropdown Panel */}
        {isOpen && (
          <div className="custom-picker-dropdown fade-in">
            <div className="picker-search-box">
              <Search size={15} className="picker-search-icon" />
              <input
                type="text"
                className="picker-search-input"
                placeholder="Ketik nama atau seri komponen, misal Ryzen 5, RTX 4060, B550..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                autoFocus
              />
              {searchTerm && (
                <button
                  type="button"
                  className="picker-search-clear"
                  onClick={() => setSearchTerm('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="picker-options-list">
              {/* Option: Bebas / Otomatis */}
              <div
                className={`picker-option-item option-auto ${!selectedId ? 'selected' : ''}`}
                onClick={() => {
                  onSelect('', null);
                  setIsOpen(false);
                  setSearchTerm('');
                }}
              >
                <div>
                  <strong className="option-item-title">Dipilihkan Otomatis oleh Sistem</strong>
                  <span className="option-auto-sub">Biarkan sistem memilihkan komponen yang sesuai dengan anggaran dan spesifikasi</span>
                </div>
                {!selectedId && <Check size={16} className="text-secondary" />}
              </div>

              {searchingServer && (
                <div className="picker-searching-status">
                  Mencari "{searchTerm}" di seluruh database katalog...
                </div>
              )}

              {!searchingServer && filteredOptions.length === 0 ? (
                <div className="picker-empty-state">
                  Tidak ditemukan komponen yang kompatibel dengan kata kunci "{searchTerm}".
                </div>
              ) : (
                filteredOptions.map((item) => {
                  const isCurrent = String(item.id) === String(selectedId);
                  const priceIdr = item.price_idr || Math.round((item.price || 0) * currentRate);
                  const noIgpuWarning = compType === 'cpu' && !item.igpu && (homePower <= 450 || purpose === 'Office');
                  const isDisabledOption = Boolean(item.disabledReason);
                  return (
                    <div
                      key={item.id}
                      className={`picker-option-item ${isCurrent ? 'selected' : ''} ${isDisabledOption ? 'option-disabled' : ''}`}
                      onClick={() => {
                        if (isDisabledOption) return;
                        onSelect(item.id, item);
                        setIsOpen(false);
                        setSearchTerm('');
                      }}
                    >
                      <div className="option-item-info">
                        <strong className="option-item-title">{item.name}</strong>
                        <div className="option-item-badges">
                          {renderBadges && renderBadges(item)}
                          {noIgpuWarning && (
                            <span className="mini-spec-badge badge-warn-igpu">
                              {homePower <= 450
                                ? 'Butuh VGA Eksternal - Tidak Disarankan untuk 450VA'
                                : 'Tanpa iGPU • Wajib VGA Eksternal'}
                            </span>
                          )}
                          {item.disabledReason && (
                            <span className="mini-spec-badge badge-danger-lock">
                              ⛔ {item.disabledReason}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="option-item-right">
                        <span className="option-item-price">{formatRupiah(priceIdr)}</span>
                        {isCurrent && <Check size={15} className="text-secondary" />}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Poin 4.3 (Revisi 4): Kotak Status Kepemilikan Menyatu di Dalam Kartu Slot */}
      {selectedItem && (
        <div className="ownership-status-box fade-in">
          <span className="ownership-label">Status Kepemilikan Komponen Ini:</span>
          <div className="ownership-toggle-row">
            <button
              type="button"
              className={`ownership-btn ${isOwned ? 'active-owned' : ''}`}
              onClick={() => onToggleOwned(true)}
            >
              <PackageCheck size={17} className="ownership-icon" />
              <div className="ownership-btn-text">
                <strong>Sudah Ada di Rumah • Rp 0</strong>
                <span>Tidak memotong anggaran</span>
              </div>
            </button>
            <button
              type="button"
              className={`ownership-btn ${!isOwned ? 'active-buy' : ''}`}
              onClick={() => onToggleOwned(false)}
            >
              <ShoppingCart size={17} className="ownership-icon" />
              <div className="ownership-btn-text">
                <strong>Masuk Daftar Beli • {formatRupiah(itemPriceIdr)}</strong>
                <span>Potong budget {formatRupiah(itemPriceIdr)}</span>
              </div>
            </button>
          </div>
          <p className="ownership-helper-note">
            {isOwned
              ? 'Komponen ini sudah Anda miliki. Sistem tetap memeriksa kecocokan soket dan kebutuhan dayanya, sedangkan seluruh anggaran di Langkah 4 dialokasikan ke komponen sisanya.'
              : `Komponen ini masuk daftar belanja baru dan memperhitungkan biaya sekitar ${formatRupiah(itemPriceIdr)}.`}
          </p>
        </div>
      )}
    </div>
  );
};

const Builder = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const isFromCatalog =
    searchParams.get('from') === 'catalog' || searchParams.get('locked_from_catalog') === '1';
  const isEditMode = searchParams.get('edit') === 'true';

  // Wizard Step (1 to 4)
  const initialStep = parseInt(searchParams.get('step') || '1', 10);
  const [step, setStep] = useState(initialStep >= 1 && initialStep <= 4 ? initialStep : 1);
  const [, setRateTick] = useState(0);

  useEffect(() => {
    const onRateUpdate = () => setRateTick((t) => t + 1);
    window.addEventListener('mr-exchange-rate-updated', onRateUpdate);
    return () => window.removeEventListener('mr-exchange-rate-updated', onRateUpdate);
  }, []);

  // Auto-Scroll ke atas saat pindah langkah Wizard
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  // Task 1 (Revisi 6): Bersihkan sisa key lama di localStorage saat mount agar tidak terbaca lagi
  useEffect(() => {
    ['mr_builder_locked', 'mr_builder_owned', 'mr_builder_locked_meta', 'mr_builder_locked_history'].forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        // ignore
      }
    });
  }, []);

  // Form State (Poin 9: Tanpa Kustom Daya, Poin 12: Mendukung ownedComponents, Task 1 Revisi 6: Isolasi Sesi)
  const [formData, setFormData] = useState(() => {
    let parsedLocked = {};
    let parsedOwned = {};
    if (isFromCatalog || isEditMode) {
      try {
        const savedLocked = sessionStorage.getItem('mr_builder_locked');
        parsedLocked = savedLocked ? JSON.parse(savedLocked) : {};
      } catch (e) {
        parsedLocked = {};
      }
      try {
        const savedOwned = sessionStorage.getItem('mr_builder_owned');
        parsedOwned = savedOwned ? JSON.parse(savedOwned) : {};
      } catch (e) {
        parsedOwned = {};
      }
    }
    return {
      // Step 1: Kelistrikan (Standar PLN: 450, 900, 1300, 2200)
      homePower: 900,
      heavyAppliances: false,

      // Step 2: Tujuan & Preferensi
      purpose: 'Gaming', // 'Gaming' | 'Editing' | 'Office'
      storageNeed: 'speed', // 'capacity' | 'speed' | 'both'
      wifiNeeded: false,

      // Step 3: Komponen Kunci & Preferensi Brand
      hasExistingParts: (isFromCatalog || isEditMode) && Object.keys(parsedLocked).length > 0,
      lockedComponents: parsedLocked,
      ownedComponents: parsedOwned, // { cpu: bool, vga: bool, motherboard: bool, ram: bool }
      brandPreference: 'all', // 'all' | 'intel' | 'amd'
      gpuBrandPreference: 'all', // 'all' | 'nvidia' | 'amd'

      // Step 4: Anggaran dalam Rupiah (default Rp 13.600.000 ≈ $800)
      budgetIdr: 13600000
    };
  });

  // Daftar komponen dinamis dari API katalog untuk Langkah 3 (Poin 6 Revisi 3: Mendukung 7 Slot Komponen Kunci)
  const [catalogOptions, setCatalogOptions] = useState({
    cpu: MOCK_DATABASE.cpu,
    vga: MOCK_DATABASE.vga,
    motherboard: MOCK_DATABASE.motherboard,
    ram: MOCK_DATABASE.ram,
    storage: (MOCK_DATABASE.storage || []).filter(s => String(s.type || '').toUpperCase().includes('SSD') || String(s.interface || '').toUpperCase().includes('NVME')),
    psu: MOCK_DATABASE.psu || [],
    casing: MOCK_DATABASE.casing || [],
    cooler: MOCK_DATABASE.cooler || []
  });

  useEffect(() => {
    let isMounted = true;
    const loadCatalogOptions = async () => {
      try {
        const opts = await getBuilderOptions();
        if (isMounted && opts) {
          const ssdItems = (opts.storage || []).filter(item => {
            const combined = `${item.type || ''} ${item.interface || ''} ${item.name || ''}`.toUpperCase();
            return combined.includes('SSD') || combined.includes('NVME') || combined.includes('M.2');
          });
          const certifiedPsus = (opts.psu || []).filter(item => {
            const eff = String(item.efficiency || '').toLowerCase();
            return eff.includes('bronze') || eff.includes('gold') || eff.includes('platinum') || eff.includes('titanium') || eff.includes('80+');
          });
          setCatalogOptions(prev => ({
            ...prev,
            cpu: opts.cpu?.length ? deduplicateAndSortOptions(opts.cpu, 'cpu') : MOCK_DATABASE.cpu,
            vga: opts.vga?.length ? deduplicateAndSortOptions(opts.vga, 'vga') : MOCK_DATABASE.vga,
            motherboard: opts.motherboard?.length ? deduplicateAndSortOptions(opts.motherboard, 'motherboard') : MOCK_DATABASE.motherboard,
            ram: opts.ram?.length ? deduplicateAndSortOptions(opts.ram, 'ram') : MOCK_DATABASE.ram,
            storage: ssdItems.length ? deduplicateAndSortOptions(ssdItems, 'storage') : prev.storage,
            psu: certifiedPsus.length ? deduplicateAndSortOptions(certifiedPsus, 'psu') : prev.psu,
            casing: opts.casing?.length ? deduplicateAndSortOptions(opts.casing, 'casing') : prev.casing
          }));
        }
      } catch (e) {
        console.warn('Fallback catalog options in Builder:', e);
      }
    };
    loadCatalogOptions();
    return () => { isMounted = false; };
  }, []);

  // Poin 2.1 Revisi 4: Auto-Hydration untuk komponen yang dikunci dari Katalog tetapi belum ada di top-100 catalogOptions
  useEffect(() => {
    let active = true;
    const lockedEntries = Object.entries(formData.lockedComponents || {});
    if (lockedEntries.length === 0) return undefined;

    lockedEntries.forEach(async ([compType, compId]) => {
      if (!compId) return;
      const currentList = catalogOptions[compType] || [];
      const exists = currentList.some(item => String(item.id) === String(compId));
      if (exists) return;

      try {
        const detail = await getComponentDetail(compType, compId);
        if (!active || !detail || !detail.id) return;
        setCatalogOptions(prev => {
          const list = prev[compType] || [];
          if (list.some(item => String(item.id) === String(detail.id))) return prev;
          return {
            ...prev,
            [compType]: [detail, ...list]
          };
        });
      } catch (err) {
        console.warn(`Auto-hydration failed for locked ${compType} #${compId}:`, err);
      }
    });

    return () => {
      active = false;
    };
  }, [formData.lockedComponents, catalogOptions]);

  const [loadingRecommendation, setLoadingRecommendation] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [requestModalOpen, setRequestModalOpen] = useState(false);

  // Poin 1 (Revisi 5) & Task 1 (Revisi 6): Penyimpanan Riwayat Komponen Terkunci per Brand di sessionStorage
  const [lockedHistoryByBrand, setLockedHistoryByBrand] = useState(() => {
    if (isFromCatalog || isEditMode) {
      try {
        const saved = sessionStorage.getItem('mr_builder_locked_history');
        if (saved) return JSON.parse(saved);
      } catch (e) {
        // ignore
      }
    }
    return {
      cpuBrand: { amd: null, intel: null },
      gpuBrand: { nvidia: null, amd: null }
    };
  });
  const [cpuBrandUndoInfo, setCpuBrandUndoInfo] = useState(null);
  const [gpuBrandUndoInfo, setGpuBrandUndoInfo] = useState(null);

  const saveLockedHistoryState = (nextHistory) => {
    setLockedHistoryByBrand(nextHistory);
    try {
      sessionStorage.setItem('mr_builder_locked_history', JSON.stringify(nextHistory));
    } catch (e) {
      // ignore
    }
  };

  // Poin 10 (Revisi 3) & Task 1 (Revisi 6): State Simulasi Barang Second (bersih mode 'new' saat navigasi normal ke /builder)
  const DEFAULT_SECOND_HAND_SIM = {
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
      psu: false // Wajib Baru 100%
    }
  };

  const [secondHandSim, setSecondHandSim] = useState(() => {
    if (isFromCatalog || isEditMode) {
      try {
        const saved = sessionStorage.getItem('mr_second_hand_sim');
        if (saved) return JSON.parse(saved);
      } catch (e) {
        // ignore
      }
    }
    return DEFAULT_SECOND_HAND_SIM;
  });

  // Task 1 (Revisi 6): Ketika pengguna masuk ke /builder secara normal (!isFromCatalog && !isEditMode),
  // pastikan seluruh sisa kunci & mode second di sessionStorage dibersihkan secara menyeluruh.
  useEffect(() => {
    if (!isFromCatalog && !isEditMode) {
      ['mr_builder_locked', 'mr_builder_owned', 'mr_builder_locked_meta', 'mr_builder_locked_history', 'mr_second_hand_sim'].forEach((k) => {
        try {
          sessionStorage.removeItem(k);
        } catch {
          // ignore
        }
      });
      setFormData(prev => ({
        ...prev,
        hasExistingParts: false,
        lockedComponents: {},
        ownedComponents: {}
      }));
      setLockedHistoryByBrand({
        cpuBrand: { amd: null, intel: null },
        gpuBrand: { nvidia: null, amd: null }
      });
      setCpuBrandUndoInfo(null);
      setGpuBrandUndoInfo(null);
      setSecondHandSim(DEFAULT_SECOND_HAND_SIM);
      setStep(1);
    }
  }, [isFromCatalog, isEditMode, location.key]);

  const updateSecondHandSim = (updater) => {
    setSecondHandSim((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      try {
        sessionStorage.setItem('mr_second_hand_sim', JSON.stringify(next));
      } catch (e) {
        // ignore
      }
      return next;
    });
  };

  // Poin 9 & Poin 10: Perhitungan Simulasi Daya Langkah 1 (Termasuk logika akurat untuk 450 VA)
  const effectiveHomePower = Number(formData.homePower) || 900;

  const calculateMaxSafeWatts = (homePower, heavyAppliances) => {
    if (homePower <= 450) return heavyAppliances ? 180 : 250;
    if (homePower <= 900) return heavyAppliances ? 350 : 450;
    if (homePower <= 1300) return heavyAppliances ? 550 : 700;
    return heavyAppliances ? 900 : 1200;
  };

  const maxSafePowerBudget = calculateMaxSafeWatts(effectiveHomePower, formData.heavyAppliances);

  // Poin 10 & Poin 20: Beban Kerja Normal (TDP) & Beban Puncak (+25%) yang 100% sinkron dengan Backend PowerManager
  const previewWatts = effectiveHomePower <= 450
    ? (formData.heavyAppliances ? 132 : 156)
    : formData.purpose === 'Office'
      ? (formData.heavyAppliances ? 105 : 116)
      : formData.purpose === 'Editing'
        ? 310
        : 272;

  const previewPeakWatts = Math.round(previewWatts * 1.25);

  const powerIndicatorWarningNote = effectiveHomePower <= 450
    ? (formData.heavyAppliances
        ? 'Perhatian daya 450 VA: Menyalakan komputer bersamaan dengan perangkat berdaya besar menyisakan ruang aman sekitar 180W. Sistem membatasi pilihan pada prosesor hemat daya dengan grafis terintegrasi hingga 65W tanpa kartu grafis diskrit.'
        : 'Catatan daya 450 VA: Estimasi beban puncak sistem hemat daya beserta monitor berada di kisaran 195W dari batas aman 250W. Sistem menggunakan grafis terintegrasi dan disarankan tidak menyalakan perangkat berdaya besar secara bersamaan.')
    : '';

  const selectedLockedCpuObj = useMemo(
    () => catalogOptions.cpu.find(c => String(c.id) === String(formData.lockedComponents.cpu)) || null,
    [catalogOptions.cpu, formData.lockedComponents.cpu]
  );

  const selectedLockedMoboObj = useMemo(
    () => catalogOptions.motherboard.find(m => String(m.id) === String(formData.lockedComponents.motherboard)) || null,
    [catalogOptions.motherboard, formData.lockedComponents.motherboard]
  );

  const selectedLockedVgaObj = useMemo(
    () => catalogOptions.vga.find(v => String(v.id) === String(formData.lockedComponents.vga)) || null,
    [catalogOptions.vga, formData.lockedComponents.vga]
  );

  const selectedLockedRamObj = useMemo(
    () => catalogOptions.ram.find(r => String(r.id) === String(formData.lockedComponents.ram)) || null,
    [catalogOptions.ram, formData.lockedComponents.ram]
  );

  const selectedLockedStorageObj = useMemo(
    () => catalogOptions.storage.find(s => String(s.id) === String(formData.lockedComponents.storage)) || null,
    [catalogOptions.storage, formData.lockedComponents.storage]
  );

  const selectedLockedPsuObj = useMemo(
    () => catalogOptions.psu.find(p => String(p.id) === String(formData.lockedComponents.psu)) || null,
    [catalogOptions.psu, formData.lockedComponents.psu]
  );

  const selectedLockedCaseObj = useMemo(
    () => catalogOptions.casing.find(c => String(c.id) === String(formData.lockedComponents.casing)) || null,
    [catalogOptions.casing, formData.lockedComponents.casing]
  );

  // Poin 6 (Revisi 3): Kapasitas TDP beban aman dari PSU yang dikunci & batas lonjakan inrush current meteran rumah
  const maxTdpSupportedByLockedPsu = useMemo(() => {
    if (!selectedLockedPsuObj || !selectedLockedPsuObj.wattage) return 9999;
    return Math.floor(Number(selectedLockedPsuObj.wattage) / 1.30);
  }, [selectedLockedPsuObj]);

  const maxSafePsuWattageForHome = useMemo(() => {
    if (effectiveHomePower <= 450) return 550;
    if (effectiveHomePower <= 900) return 750;
    return 2000;
  }, [effectiveHomePower]);

  const minRequiredPsuWattForLockedParts = useMemo(() => {
    const cpuTdp = selectedLockedCpuObj?.tdp || 65;
    const vgaTdp = selectedLockedVgaObj?.tdp || 0;
    return Math.max(450, Math.round((cpuTdp + vgaTdp + 50) * 1.30));
  }, [selectedLockedCpuObj, selectedLockedVgaObj]);

  // Poin 12, Poin 21, Poin 6 & Poin 8 (Revisi 4) & Poin 4 (Revisi 5): Filter berantai dua arah (Bidirectional Cascading Compatibility & Power Protection)
  const filteredCpuList = useMemo(() => {
    const lockedVgaTdp = selectedLockedVgaObj?.tdp || 0;
    const lockedMoboSock = String(selectedLockedMoboObj?.socket || '').toUpperCase().trim();
    const lockedRamDdr = String(selectedLockedRamObj?.speed_type || selectedLockedRamObj?.type || '').toUpperCase().trim();

    const base = catalogOptions.cpu.filter(item => {
      const text = `${item.brand || ''} ${item.name || ''}`.toLowerCase();
      const sock = String(item.socket || '').toUpperCase().trim();
      if (formData.brandPreference === 'amd') {
        const isAmd =
          text.includes('amd') ||
          text.includes('ryzen') ||
          text.includes('athlon') ||
          text.includes('phenom') ||
          text.includes('fx-') ||
          /\ba(?:4|6|8|10|12)-\d/i.test(text) ||
          sock.includes('AM4') ||
          sock.includes('AM5') ||
          sock.includes('AM3') ||
          sock.includes('FM2');
        const isIntel =
          text.includes('intel') ||
          /core\s+i\d|core\s+ultra|pentium|celeron|xeon/i.test(text) ||
          sock.includes('LGA');
        if (!isAmd || isIntel) return false;
      }
      if (formData.brandPreference === 'intel') {
        const isIntel =
          text.includes('intel') ||
          /core\s+i\d|core\s+ultra|pentium|celeron|xeon/i.test(text) ||
          sock.includes('LGA');
        const isAmd =
          text.includes('amd') ||
          text.includes('ryzen') ||
          text.includes('athlon') ||
          text.includes('phenom') ||
          text.includes('fx-') ||
          /\ba(?:4|6|8|10|12)-\d/i.test(text) ||
          sock.includes('AM4') ||
          sock.includes('AM5') ||
          sock.includes('AM3') ||
          sock.includes('FM2');
        if (!isIntel || isAmd) return false;
      }
      // Poin 8 (Revisi 4): Jika Motherboard sudah dipilih duluan, CPU wajib mengikuti socket Motherboard
      if (lockedMoboSock && sock && sock !== lockedMoboSock) {
        return false;
      }
      // Poin 8 (Revisi 4): Jika RAM sudah dipilih duluan (dan Motherboard belum dipilih), filter CPU sesuai dukungan soket DDR
      if (!lockedMoboSock && lockedRamDdr && sock && !isCpuSocketCompatibleWithDdr(sock, lockedRamDdr)) {
        return false;
      }
      // Poin 6: Jika PSU dikunci, filter CPU agar cpuTdp + vgaTdp + 50 <= maxTdpSupportedByLockedPsu
      if (selectedLockedPsuObj && ((item.tdp || 65) + lockedVgaTdp + 50) > maxTdpSupportedByLockedPsu) {
        return false;
      }
      return true;
    });

    if (effectiveHomePower <= 450 || formData.purpose === 'Office') {
      return [...base].sort((a, b) => (b.igpu ? 1 : 0) - (a.igpu ? 1 : 0));
    }
    return base;
  }, [catalogOptions.cpu, formData.brandPreference, effectiveHomePower, formData.purpose, selectedLockedMoboObj, selectedLockedRamObj, selectedLockedPsuObj, selectedLockedVgaObj, maxTdpSupportedByLockedPsu]);

  const filteredMoboList = useMemo(() => {
    const lockedRamDdr = String(selectedLockedRamObj?.speed_type || selectedLockedRamObj?.type || '').toUpperCase().trim();
    return catalogOptions.motherboard.filter(item => {
      const sock = String(item.socket || '').toUpperCase();
      if (selectedLockedCpuObj && selectedLockedCpuObj.socket) {
        if (sock !== String(selectedLockedCpuObj.socket).toUpperCase()) return false;
      } else if (formData.brandPreference === 'amd') {
        if (!sock.includes('AM4') && !sock.includes('AM5') && !sock.includes('AM3') && !sock.includes('FM2')) return false;
      } else if (formData.brandPreference === 'intel') {
        if (!sock.includes('LGA')) return false;
      }
      // Poin 8 (Revisi 4): Jika RAM sudah dipilih duluan, filter Motherboard yang mendukung tipe DDR tersebut
      if (lockedRamDdr) {
        const moboDdr = String(item.ddr_type || item.ram_type || '').toUpperCase().trim();
        if (moboDdr && moboDdr !== lockedRamDdr) return false;
      }
      // Poin 6: Jika Casing dikunci, filter Motherboard agar ukuran form_factor muat di dalam Casing
      if (selectedLockedCaseObj) {
        const caseType = selectedLockedCaseObj.type || selectedLockedCaseObj.form_factor || '';
        if (!isMoboCompatibleWithCase(item.form_factor, caseType)) {
          return false;
        }
      }
      return true;
    });
  }, [catalogOptions.motherboard, selectedLockedCpuObj, selectedLockedRamObj, formData.brandPreference, selectedLockedCaseObj]);

  const filteredRamList = useMemo(() => {
    return catalogOptions.ram.filter(item => {
      const itemDdr = String(item.speed_type || item.type || '').toUpperCase().trim();
      if (selectedLockedMoboObj) {
        const targetDdr = String(selectedLockedMoboObj.ddr_type || selectedLockedMoboObj.ram_type || '').toUpperCase().trim();
        if (targetDdr && itemDdr) return itemDdr === targetDdr;
      } else if (selectedLockedCpuObj && selectedLockedCpuObj.socket) {
        // Poin 8 (Revisi 4): Jika CPU sudah dipilih duluan tapi Motherboard belum dipilih, filter RAM sesuai dukungan soket CPU
        if (!isCpuSocketCompatibleWithDdr(selectedLockedCpuObj.socket, itemDdr)) return false;
      }
      return true;
    });
  }, [catalogOptions.ram, selectedLockedMoboObj, selectedLockedCpuObj]);

  const filteredVgaList = useMemo(() => {
    const lockedCpuTdp = selectedLockedCpuObj?.tdp || 65;
    return catalogOptions.vga.filter(item => {
      const combined = `${item.gpu_brand || ''} ${item.chipset || ''} ${item.name || ''}`.toLowerCase();
      if (formData.gpuBrandPreference === 'nvidia') {
        const isNvidia = combined.includes('geforce') || combined.includes('rtx') || combined.includes('gtx') || combined.includes('nvidia');
        const isAmd = combined.includes('radeon') || /\brx\s?\d/i.test(combined);
        if (!isNvidia || isAmd) return false;
      }
      if (formData.gpuBrandPreference === 'amd') {
        const isAmd = combined.includes('radeon') || /\brx\s?\d/i.test(combined) || String(item.gpu_brand).toUpperCase() === 'AMD';
        const isNvidia = combined.includes('geforce') || combined.includes('rtx') || combined.includes('gtx') || combined.includes('nvidia');
        if (!isAmd || isNvidia) return false;
      }
      // Poin 8 (Revisi 5): Jika Casing dikunci, hanya tampilkan VGA dengan length_mm + 10mm <= lockedCasing.max_gpu_length
      if (selectedLockedCaseObj && selectedLockedCaseObj.max_gpu_length && item.length_mm) {
        if (Number(item.length_mm) + 10 > Number(selectedLockedCaseObj.max_gpu_length)) {
          return false;
        }
      }
      // Poin 6: Jika PSU dikunci, hanya tampilkan VGA dengan cpuTdp + vgaTdp + 50 <= maxTdpSupportedByLockedPsu
      if (selectedLockedPsuObj && (lockedCpuTdp + (item.tdp || 120) + 50) > maxTdpSupportedByLockedPsu) {
        return false;
      }
      return true;
    });
  }, [catalogOptions.vga, formData.gpuBrandPreference, selectedLockedCaseObj, selectedLockedPsuObj, selectedLockedCpuObj, maxTdpSupportedByLockedPsu]);

  // Poin 9.1 (Revisi 4): Sinkronisasi Kebutuhan Storage Langkah 2 dengan Pemilih SSD Langkah 3
  const filteredStorageList = useMemo(() => {
    const list = [...(catalogOptions.storage || [])];
    const isNvmeItem = (it) => {
      const text = `${it.type || ''} ${it.interface || ''} ${it.form_factor || ''} ${it.name || ''}`.toUpperCase();
      return text.includes('NVME') || text.includes('PCIE') || (text.includes('M.2') && !text.includes('SATA'));
    };
    const parseCapGb = (it) => {
      if (typeof it.capacity_gb === 'number') return it.capacity_gb;
      const capStr = String(it.capacity || it.name || '').toUpperCase();
      const tbMatch = capStr.match(/(\d+(?:\.\d+)?)\s*TB/);
      if (tbMatch) return Math.round(parseFloat(tbMatch[1]) * 1000);
      const gbMatch = capStr.match(/(\d+)\s*GB/);
      if (gbMatch) return parseInt(gbMatch[1], 10);
      return 500;
    };

    if (formData.storageNeed === 'speed') {
      // Prioritaskan SSD NVMe PCIe di urutan teratas (di atas SSD SATA biasa)
      return list.sort((a, b) => {
        const aNvme = isNvmeItem(a) ? 1 : 0;
        const bNvme = isNvmeItem(b) ? 1 : 0;
        if (bNvme !== aNvme) return bNvme - aNvme;
        return (a.price || 0) - (b.price || 0);
      });
    }
    if (formData.storageNeed === 'capacity') {
      // Prioritaskan SSD berkapasitas besar (>= 1000GB) di urutan teratas
      return list.sort((a, b) => {
        const aLarge = parseCapGb(a) >= 1000 ? 1 : 0;
        const bLarge = parseCapGb(b) >= 1000 ? 1 : 0;
        if (bLarge !== aLarge) return bLarge - aLarge;
        return (a.price || 0) - (b.price || 0);
      });
    }
    return list;
  }, [catalogOptions.storage, formData.storageNeed]);

  // Poin 6: Daftar PSU dengan proteksi watt minimum komponen terkunci & proteksi inrush current MCB rumah kecil
  const filteredPsuList = useMemo(() => {
    return catalogOptions.psu.map(item => {
      const watt = Number(item.wattage || 550);
      let disabledReason = null;
      if (watt < minRequiredPsuWattForLockedParts) {
        disabledReason = `Di bawah batas minimum sistem terkunci sebesar ${minRequiredPsuWattForLockedParts}W`;
      } else if (watt > maxSafePsuWattageForHome) {
        disabledReason = `Melebihi batas daya PSU yang disarankan untuk instalasi ${effectiveHomePower} VA sebesar ${maxSafePsuWattageForHome}W`;
      }
      return { ...item, disabledReason };
    });
  }, [catalogOptions.psu, minRequiredPsuWattForLockedParts, maxSafePsuWattageForHome, effectiveHomePower]);

  // Poin 8 (Revisi 5): Daftar Casing yang difilter terhadap Motherboard dan panjang VGA (+ margin 10mm) yang sudah dikunci
  const filteredCaseList = useMemo(() => {
    return catalogOptions.casing.filter(item => {
      const caseType = item.type || item.form_factor || '';
      if (selectedLockedMoboObj && selectedLockedMoboObj.form_factor) {
        if (!isMoboCompatibleWithCase(selectedLockedMoboObj.form_factor, caseType)) {
          return false;
        }
      }
      if (selectedLockedVgaObj && selectedLockedVgaObj.length_mm && item.max_gpu_length) {
        if (Number(item.max_gpu_length) < Number(selectedLockedVgaObj.length_mm) + 10) {
          return false;
        }
      }
      return true;
    });
  }, [catalogOptions.casing, selectedLockedMoboObj, selectedLockedVgaObj]);

  // Poin 1 (Revisi 3): Daftar nama komponen yang sedang dikunci untuk ditampilkan pada Banner Langkah 1 & 2
  const lockedComponentSummaryList = useMemo(() => {
    let savedMeta = {};
    try {
      savedMeta = JSON.parse(sessionStorage.getItem('mr_builder_locked_meta') || '{}');
    } catch (e) {
      savedMeta = {};
    }
    const objMap = {
      cpu: selectedLockedCpuObj,
      vga: selectedLockedVgaObj,
      motherboard: selectedLockedMoboObj,
      ram: selectedLockedRamObj,
      storage: selectedLockedStorageObj,
      psu: selectedLockedPsuObj,
      casing: selectedLockedCaseObj
    };
    const names = [];
    for (const [key, idVal] of Object.entries(formData.lockedComponents || {})) {
      if (!idVal) continue;
      const foundObj = objMap[key];
      if (foundObj?.name) {
        names.push(foundObj.name);
      } else if (savedMeta[key]?.name) {
        names.push(savedMeta[key].name);
      } else {
        names.push(`${key.toUpperCase()} #${idVal}`);
      }
    }
    return names;
  }, [
    formData.lockedComponents,
    selectedLockedCpuObj,
    selectedLockedVgaObj,
    selectedLockedMoboObj,
    selectedLockedRamObj,
    selectedLockedStorageObj,
    selectedLockedPsuObj,
    selectedLockedCaseObj
  ]);

  // Poin 13 & Poin 6 (Revisi 3): Hitung total harga komponen terkunci (7 slot) yang berstatus "Masuk Daftar Beli"
  const lockedBuyBreakdown = useMemo(() => {
    if (!formData.hasExistingParts) {
      return { lockedBuyTotalIdr: 0, lockedOwnedCount: 0, lockedBuyItems: [], minCompanionIdr: 0, dynamicMinBudgetIdr: BASE_MIN_BUDGET_IDR };
    }

    const vgaMinFallbackIdr = formData.purpose === 'Office'
      ? ((!selectedLockedCpuObj || selectedLockedCpuObj.igpu) ? 0 : 1250000)
      : 2250000;

    // Total komponen belum dikunci (CPU 1.2jt + Mobo 1.0jt + RAM 550rb + Storage 500rb + PSU 550rb + Casing 450rb = Rp 4.250.000)
    const itemsMap = [
      { key: 'cpu', label: 'CPU', obj: selectedLockedCpuObj, minFallbackIdr: 1200000 },
      { key: 'motherboard', label: 'Motherboard', obj: selectedLockedMoboObj, minFallbackIdr: 1000000 },
      { key: 'ram', label: 'RAM', obj: selectedLockedRamObj, minFallbackIdr: 550000 },
      { key: 'vga', label: 'VGA', obj: selectedLockedVgaObj, minFallbackIdr: vgaMinFallbackIdr },
      { key: 'storage', label: 'SSD Utama', obj: selectedLockedStorageObj, minFallbackIdr: 500000 },
      { key: 'psu', label: 'PSU', obj: selectedLockedPsuObj, minFallbackIdr: 550000 },
      { key: 'casing', label: 'Casing', obj: selectedLockedCaseObj, minFallbackIdr: 450000 }
    ];

    let lockedBuyTotalIdr = 0;
    let lockedOwnedCount = 0;
    const lockedBuyItems = [];
    let unlockedCoreMinIdr = 0;

    for (const entry of itemsMap) {
      if (entry.obj) {
        const isOwned = Boolean(formData.ownedComponents[entry.key]);
        if (isOwned) {
          lockedOwnedCount += 1;
        } else {
          const pIdr = entry.obj.price_idr || Math.round((entry.obj.price || 0) * getUsdToIdr());
          lockedBuyTotalIdr += pIdr;
          lockedBuyItems.push({ label: entry.label, name: entry.obj.name, priceIdr: pIdr });
        }
      } else {
        unlockedCoreMinIdr += entry.minFallbackIdr;
      }
    }

    const minCompanionIdr = unlockedCoreMinIdr;

    const rawDynamicMin = lockedBuyTotalIdr > 0
      ? Math.ceil((lockedBuyTotalIdr + minCompanionIdr) / 250000) * 250000
      : BASE_MIN_BUDGET_IDR;

    const dynamicMinBudgetIdr = Math.max(BASE_MIN_BUDGET_IDR, rawDynamicMin);

    return {
      lockedBuyTotalIdr,
      lockedOwnedCount,
      lockedBuyItems,
      minCompanionIdr,
      dynamicMinBudgetIdr
    };
  }, [
    formData.hasExistingParts,
    formData.ownedComponents,
    formData.purpose,
    selectedLockedCpuObj,
    selectedLockedMoboObj,
    selectedLockedRamObj,
    selectedLockedVgaObj,
    selectedLockedStorageObj,
    selectedLockedPsuObj,
    selectedLockedCaseObj
  ]);

  // Poin 13: Naikkan budgetIdr secara otomatis jika berada di bawah dynamicMinBudgetIdr
  useEffect(() => {
    if (formData.budgetIdr < lockedBuyBreakdown.dynamicMinBudgetIdr) {
      setFormData(prev => ({
        ...prev,
        budgetIdr: lockedBuyBreakdown.dynamicMinBudgetIdr
      }));
    }
  }, [lockedBuyBreakdown.dynamicMinBudgetIdr, formData.budgetIdr]);

  // Poin 13: Kalkulasi Rekomendasi Anggaran Cerdas (Smart Budget Recommendation) berdasarkan Langkah 1, 2, & 3
  const smartBudgetRecommendation = useMemo(() => {
    let baseSweetSpotIdr = 13500000;
    let rangeMinIdr = 11000000;
    let rangeMaxIdr = 16500000;
    let reason = '';

    if (effectiveHomePower <= 450) {
      baseSweetSpotIdr = 6500000;
      rangeMinIdr = 5000000;
      rangeMaxIdr = 8500000;
      reason = 'Untuk instalasi listrik 450 VA, rentang anggaran ini memadai bagi prosesor modern bergrafis terintegrasi dan SSD NVMe tanpa kartu grafis berdaya besar.';
    } else if (formData.purpose === 'Office') {
      baseSweetSpotIdr = 7000000;
      rangeMinIdr = 5250000;
      rangeMaxIdr = 9500000;
      reason = 'Untuk kebutuhan Office & Bisnis, rentang anggaran ini mencukupi prosesor bergrafis terintegrasi, RAM 16GB dual-channel, SSD NVMe 1TB, dan PSU bersertifikasi 80+ Bronze.';
    } else if (formData.purpose === 'Editing') {
      if (effectiveHomePower <= 900) {
        baseSweetSpotIdr = 14500000;
        rangeMinIdr = 12000000;
        rangeMaxIdr = 17500000;
        reason = 'Untuk kebutuhan Editing & Produksi pada instalasi 900 VA, rentang ini mengakomodasi prosesor multi-core efisien, RAM 32GB, SSD NVMe, dan kartu grafis hemat daya.';
      } else {
        baseSweetSpotIdr = 19500000;
        rangeMinIdr = 16000000;
        rangeMaxIdr = 26000000;
        reason = `Untuk kebutuhan Editing & Produksi pada instalasi ${effectiveHomePower} VA, rentang ini membuka ruang bagi prosesor multi-core kelas menengah ke atas, RAM 32GB DDR5, dan kartu grafis berkapasitas VRAM memadai.`;
      }
    } else {
      // Gaming
      if (effectiveHomePower <= 900) {
        baseSweetSpotIdr = 12500000;
        rangeMinIdr = 9500000;
        rangeMaxIdr = 15500000;
        reason = 'Untuk PC Gaming pada instalasi 900 VA, anggaran ini cukup untuk memadukan prosesor 6-core modern dengan kartu grafis kelas menengah hemat daya seperti seri RTX 4060 atau RX 6600.';
      } else if (effectiveHomePower <= 1300) {
        baseSweetSpotIdr = 16000000;
        rangeMinIdr = 13000000;
        rangeMaxIdr = 21000000;
        reason = 'Dengan kapasitas listrik 1300 VA untuk Gaming, anggaran ini mendukung kombinasi prosesor 6 hingga 8 core dengan kartu grafis kelas 1080p dan 1440p secara proporsional.';
      } else {
        baseSweetSpotIdr = 22000000;
        rangeMinIdr = 17000000;
        rangeMaxIdr = 32000000;
        reason = 'Kapasitas listrik 2200 VA ke atas memberi keleluasaan daya untuk konfigurasi Gaming resolusi 1440p berbasis platform DDR5.';
      }
    }

    if (formData.storageNeed === 'both') {
      baseSweetSpotIdr += 1000000;
      rangeMaxIdr += 1000000;
    }

    // Pastikan tidak lebih rendah dari batas minimum dinamis akibat komponen wajib beli di Langkah 3
    if (lockedBuyBreakdown.dynamicMinBudgetIdr > baseSweetSpotIdr) {
      baseSweetSpotIdr = Math.ceil((lockedBuyBreakdown.dynamicMinBudgetIdr * 1.15) / 500000) * 500000;
      rangeMinIdr = lockedBuyBreakdown.dynamicMinBudgetIdr;
      rangeMaxIdr = Math.max(rangeMaxIdr, baseSweetSpotIdr + 3500000);
      reason = `Disesuaikan dengan total komponen yang akan dibeli pada Langkah 3 senilai ${formatRupiah(lockedBuyBreakdown.lockedBuyTotalIdr)} agar anggaran komponen pendamping lainnya tetap proporsional.`;
    }

    return {
      recommendedIdr: baseSweetSpotIdr,
      rangeMinIdr,
      rangeMaxIdr,
      reason
    };
  }, [effectiveHomePower, formData.purpose, formData.storageNeed, lockedBuyBreakdown]);

  // Handlers
  const handlePowerSelect = (watts) => {
    setFormData(prev => ({
      ...prev,
      homePower: watts
    }));
  };

  const handlePurposeSelect = (purpose) => {
    setFormData(prev => ({ ...prev, purpose }));
  };

  const handleStorageSelect = (storageNeed) => {
    setFormData(prev => ({ ...prev, storageNeed }));
  };

  // Poin 1 (Revisi 5): Simpan & Pulihkan Komponen Terkunci saat Mengganti Preferensi Brand CPU
  const detectLockedCpuPlatformBrand = (lockedObj, moboObj) => {
    const combinedText = `${lockedObj?.brand || ''} ${lockedObj?.name || ''} ${moboObj?.name || ''}`.toLowerCase();
    const combinedSocket = `${lockedObj?.socket || ''} ${moboObj?.socket || ''}`.toUpperCase();
    if (
      /amd|ryzen|athlon|phenom|fx-|\ba(?:4|6|8|10|12)-\d/i.test(combinedText) ||
      combinedSocket.includes('AM4') ||
      combinedSocket.includes('AM5') ||
      combinedSocket.includes('AM3') ||
      combinedSocket.includes('FM2')
    ) {
      return 'amd';
    }
    if (
      /intel|core\s+i\d|core\s+ultra|pentium|celeron|xeon/i.test(combinedText) ||
      combinedSocket.includes('LGA')
    ) {
      return 'intel';
    }
    return null;
  };

  const handleBrandPreferenceChange = (brand) => {
    setFormData(prev => {
      const updatedLocked = { ...prev.lockedComponents };
      const updatedOwned = { ...prev.ownedComponents };
      const nextHistory = {
        ...lockedHistoryByBrand,
        cpuBrand: { ...(lockedHistoryByBrand?.cpuBrand || {}) }
      };

      const curCpuObj = updatedLocked.cpu
        ? catalogOptions.cpu.find(c => String(c.id) === String(updatedLocked.cpu))
        : null;
      const curMoboObj = updatedLocked.motherboard
        ? catalogOptions.motherboard.find(m => String(m.id) === String(updatedLocked.motherboard))
        : null;
      const curRamObj = updatedLocked.ram
        ? catalogOptions.ram.find(r => String(r.id) === String(updatedLocked.ram))
        : null;
      const currentPlatformBrand = detectLockedCpuPlatformBrand(curCpuObj, curMoboObj);

      if (brand === 'all') {
        // Beralih ke "Bebas / Rasio Terbaik": JANGAN hapus komponen terkunci.
        // Jika sebelumnya sempat tersembunyi karena klik brand lawan dan belum memilih CPU baru, pulihkan kembali.
        if (!updatedLocked.cpu && !updatedLocked.motherboard && cpuBrandUndoInfo?.savedBrand) {
          const savedSnap = nextHistory.cpuBrand?.[cpuBrandUndoInfo.savedBrand];
          if (savedSnap) {
            if (savedSnap.locked.cpu) updatedLocked.cpu = savedSnap.locked.cpu;
            if (savedSnap.locked.motherboard) updatedLocked.motherboard = savedSnap.locked.motherboard;
            if (savedSnap.locked.ram) updatedLocked.ram = savedSnap.locked.ram;
            if (savedSnap.owned.cpu !== undefined) updatedOwned.cpu = savedSnap.owned.cpu;
            if (savedSnap.owned.motherboard !== undefined) updatedOwned.motherboard = savedSnap.owned.motherboard;
            if (savedSnap.owned.ram !== undefined) updatedOwned.ram = savedSnap.owned.ram;
          }
        }
        setCpuBrandUndoInfo(null);
      } else if (brand === 'amd' || brand === 'intel') {
        const oppositeBrand = brand === 'amd' ? 'intel' : 'amd';

        // 1) Jika saat ini ada CPU/Motherboard dari brand lawan, simpan ke riwayat oppositeBrand sebelum disembunyikan
        if (currentPlatformBrand === oppositeBrand && (updatedLocked.cpu || updatedLocked.motherboard)) {
          const savedNames = [
            curCpuObj?.name,
            curMoboObj?.name,
            curRamObj?.name
          ].filter(Boolean);

          nextHistory.cpuBrand[oppositeBrand] = {
            locked: {
              cpu: updatedLocked.cpu || undefined,
              motherboard: updatedLocked.motherboard || undefined,
              ram: updatedLocked.ram || undefined
            },
            owned: {
              cpu: updatedOwned.cpu,
              motherboard: updatedOwned.motherboard,
              ram: updatedOwned.ram
            },
            names: savedNames
          };

          delete updatedLocked.cpu;
          delete updatedLocked.motherboard;
          delete updatedLocked.ram;

          setCpuBrandUndoInfo({
            savedBrand: oppositeBrand,
            activeBrand: brand,
            names: savedNames.length > 0 ? savedNames : [`Komponen ${oppositeBrand.toUpperCase()}`]
          });
        }

        // 2) Jika di riwayat brand tujuan sudah ada komponen tersimpan dan slot saat ini kosong, pulihkan otomatis!
        const targetSaved = nextHistory.cpuBrand?.[brand];
        if (targetSaved && !updatedLocked.cpu && !updatedLocked.motherboard) {
          if (targetSaved.locked?.cpu) updatedLocked.cpu = targetSaved.locked.cpu;
          if (targetSaved.locked?.motherboard) updatedLocked.motherboard = targetSaved.locked.motherboard;
          if (targetSaved.locked?.ram) updatedLocked.ram = targetSaved.locked.ram;
          if (targetSaved.owned?.cpu !== undefined) updatedOwned.cpu = targetSaved.owned.cpu;
          if (targetSaved.owned?.motherboard !== undefined) updatedOwned.motherboard = targetSaved.owned.motherboard;
          if (targetSaved.owned?.ram !== undefined) updatedOwned.ram = targetSaved.owned.ram;
          if (cpuBrandUndoInfo?.savedBrand === brand) {
            setCpuBrandUndoInfo(null);
          }
        }
      }

      saveLockedHistoryState(nextHistory);
      sessionStorage.setItem('mr_builder_locked', JSON.stringify(updatedLocked));
      sessionStorage.setItem('mr_builder_owned', JSON.stringify(updatedOwned));
      return {
        ...prev,
        brandPreference: brand,
        lockedComponents: updatedLocked,
        ownedComponents: updatedOwned
      };
    });
  };

  const handleUndoCpuBrandSwitch = () => {
    if (!cpuBrandUndoInfo?.savedBrand) return;
    handleBrandPreferenceChange(cpuBrandUndoInfo.savedBrand);
  };

  // Poin 1 (Revisi 5): Simpan & Pulihkan VGA Terkunci saat Mengganti Preferensi Brand GPU
  const handleGpuBrandPreferenceChange = (gpuBrand) => {
    setFormData(prev => {
      const updatedLocked = { ...prev.lockedComponents };
      const updatedOwned = { ...prev.ownedComponents };
      const nextHistory = {
        ...lockedHistoryByBrand,
        gpuBrand: { ...(lockedHistoryByBrand?.gpuBrand || {}) }
      };

      const curVgaObj = updatedLocked.vga
        ? catalogOptions.vga.find(v => String(v.id) === String(updatedLocked.vga))
        : null;
      const vgaText = `${curVgaObj?.gpu_brand || ''} ${curVgaObj?.chipset || ''} ${curVgaObj?.name || ''}`.toLowerCase();
      const isNvidiaVga = vgaText.includes('geforce') || vgaText.includes('rtx') || vgaText.includes('gtx') || vgaText.includes('nvidia');
      const isAmdVga = vgaText.includes('radeon') || /\brx\s?\d/i.test(vgaText) || String(curVgaObj?.gpu_brand || '').toUpperCase() === 'AMD';
      const currentGpuBrand = isNvidiaVga ? 'nvidia' : isAmdVga ? 'amd' : null;

      if (gpuBrand === 'all') {
        if (!updatedLocked.vga && gpuBrandUndoInfo?.savedBrand) {
          const savedSnap = nextHistory.gpuBrand?.[gpuBrandUndoInfo.savedBrand];
          if (savedSnap?.locked?.vga) {
            updatedLocked.vga = savedSnap.locked.vga;
            if (savedSnap.owned?.vga !== undefined) updatedOwned.vga = savedSnap.owned.vga;
          }
        }
        setGpuBrandUndoInfo(null);
      } else if (gpuBrand === 'nvidia' || gpuBrand === 'amd') {
        const oppositeGpuBrand = gpuBrand === 'nvidia' ? 'amd' : 'nvidia';

        if (currentGpuBrand === oppositeGpuBrand && updatedLocked.vga) {
          const savedName = curVgaObj?.name || `VGA ${oppositeGpuBrand.toUpperCase()}`;
          nextHistory.gpuBrand[oppositeGpuBrand] = {
            locked: { vga: updatedLocked.vga },
            owned: { vga: updatedOwned.vga },
            names: [savedName]
          };
          delete updatedLocked.vga;
          setGpuBrandUndoInfo({
            savedBrand: oppositeGpuBrand,
            activeBrand: gpuBrand,
            names: [savedName]
          });
        }

        const targetSaved = nextHistory.gpuBrand?.[gpuBrand];
        if (targetSaved?.locked?.vga && !updatedLocked.vga) {
          updatedLocked.vga = targetSaved.locked.vga;
          if (targetSaved.owned?.vga !== undefined) updatedOwned.vga = targetSaved.owned.vga;
          if (gpuBrandUndoInfo?.savedBrand === gpuBrand) {
            setGpuBrandUndoInfo(null);
          }
        }
      }

      saveLockedHistoryState(nextHistory);
      sessionStorage.setItem('mr_builder_locked', JSON.stringify(updatedLocked));
      sessionStorage.setItem('mr_builder_owned', JSON.stringify(updatedOwned));
      return {
        ...prev,
        gpuBrandPreference: gpuBrand,
        lockedComponents: updatedLocked,
        ownedComponents: updatedOwned
      };
    });
  };

  const handleUndoGpuBrandSwitch = () => {
    if (!gpuBrandUndoInfo?.savedBrand) return;
    handleGpuBrandPreferenceChange(gpuBrandUndoInfo.savedBrand);
  };

  const handleLockedChange = (compType, compId, compObj = null) => {
    if (compId && compObj && typeof compObj === 'object') {
      const { disabledReason, ...cleanObj } = compObj;
      const resolvedObj = { ...cleanObj, id: compObj.id ?? compId };
      setCatalogOptions(prev => {
        const list = prev[compType] || [];
        if (list.some(item => String(item.id) === String(resolvedObj.id))) return prev;
        return {
          ...prev,
          [compType]: [resolvedObj, ...list]
        };
      });
    }

    setFormData(prev => {
      const updated = { ...prev.lockedComponents };
      const updatedOwned = { ...prev.ownedComponents };
      if (!compId) {
        delete updated[compType];
        delete updatedOwned[compType];
      } else {
        updated[compType] = compId;
        // Default ke false ("Belum Punya / Wajib Beli") atau pertahankan pilihan sebelumnya
        if (updatedOwned[compType] === undefined) {
          updatedOwned[compType] = false;
        }
      }

      // Cascading cleanup dua arah (Poin 8 Revisi 4):
      // 1) Jika CPU diganti, periksa kecocokan socket Motherboard & tipe DDR RAM yang dikunci
      if (compType === 'cpu' && compId) {
        const newCpu = compObj || catalogOptions.cpu.find(c => String(c.id) === String(compId));
        if (newCpu && newCpu.socket) {
          if (updated.motherboard) {
            const curMobo = catalogOptions.motherboard.find(m => String(m.id) === String(updated.motherboard));
            if (curMobo && curMobo.socket && String(newCpu.socket).toUpperCase() !== String(curMobo.socket).toUpperCase()) {
              delete updated.motherboard;
              delete updatedOwned.motherboard;
            }
          }
          if (updated.ram) {
            const curRam = catalogOptions.ram.find(r => String(r.id) === String(updated.ram));
            const ramDdr = curRam?.speed_type || curRam?.type;
            if (ramDdr && !isCpuSocketCompatibleWithDdr(newCpu.socket, ramDdr)) {
              delete updated.ram;
              delete updatedOwned.ram;
            }
          }
        }
      }

      // 2) Jika Motherboard diganti, periksa kecocokan socket CPU & tipe DDR RAM yang dikunci
      if (compType === 'motherboard' && compId) {
        const newMobo = compObj || catalogOptions.motherboard.find(m => String(m.id) === String(compId));
        if (newMobo) {
          if (updated.cpu && newMobo.socket) {
            const curCpu = catalogOptions.cpu.find(c => String(c.id) === String(updated.cpu));
            if (curCpu && curCpu.socket && String(curCpu.socket).toUpperCase() !== String(newMobo.socket).toUpperCase()) {
              delete updated.cpu;
              delete updatedOwned.cpu;
            }
          }
          if (updated.ram) {
            const curRam = catalogOptions.ram.find(r => String(r.id) === String(updated.ram));
            const moboDdr = newMobo?.ddr_type || newMobo?.ram_type;
            const ramDdr = curRam?.speed_type || curRam?.type;
            if (moboDdr && ramDdr && String(moboDdr).toUpperCase() !== String(ramDdr).toUpperCase()) {
              delete updated.ram;
              delete updatedOwned.ram;
            }
          }
        }
      }

      // 3) Jika RAM diganti, periksa kecocokan DDR dengan Motherboard & CPU yang dikunci
      if (compType === 'ram' && compId) {
        const newRam = compObj || catalogOptions.ram.find(r => String(r.id) === String(compId));
        const ramDdr = newRam?.speed_type || newRam?.type;
        if (ramDdr) {
          if (updated.motherboard) {
            const curMobo = catalogOptions.motherboard.find(m => String(m.id) === String(updated.motherboard));
            const moboDdr = curMobo?.ddr_type || curMobo?.ram_type;
            if (moboDdr && String(moboDdr).toUpperCase() !== String(ramDdr).toUpperCase()) {
              delete updated.motherboard;
              delete updatedOwned.motherboard;
            }
          }
          if (updated.cpu) {
            const curCpu = catalogOptions.cpu.find(c => String(c.id) === String(updated.cpu));
            if (curCpu && curCpu.socket && !isCpuSocketCompatibleWithDdr(curCpu.socket, ramDdr)) {
              delete updated.cpu;
              delete updatedOwned.cpu;
            }
          }
        }
      }

      // Poin 6 & Poin 8 (Revisi 5): Jika Casing diganti, periksa kecocokan fisik Motherboard & panjang VGA (+ margin 10mm)
      if (compType === 'casing' && compId) {
        const newCase = compObj || catalogOptions.casing.find(c => String(c.id) === String(compId));
        if (newCase) {
          if (updated.motherboard) {
            const curMobo = catalogOptions.motherboard.find(m => String(m.id) === String(updated.motherboard));
            if (curMobo && !isMoboCompatibleWithCase(curMobo.form_factor, newCase.form_factor || newCase.type)) {
              delete updated.motherboard;
              delete updatedOwned.motherboard;
            }
          }
          if (updated.vga && newCase.max_gpu_length) {
            const curVga = catalogOptions.vga.find(v => String(v.id) === String(updated.vga));
            if (curVga && curVga.length_mm && Number(curVga.length_mm) + 10 > Number(newCase.max_gpu_length)) {
              delete updated.vga;
              delete updatedOwned.vga;
            }
          }
        }
      }

      // Poin 6: Jika PSU diganti, periksa apakah VGA yang dikunci melebihi kapasitas aman PSU
      if (compType === 'psu' && compId && updated.vga) {
        const newPsu = compObj || catalogOptions.psu.find(p => String(p.id) === String(compId));
        const curVga = catalogOptions.vga.find(v => String(v.id) === String(updated.vga));
        const curCpu = updated.cpu ? catalogOptions.cpu.find(c => String(c.id) === String(updated.cpu)) : null;
        if (newPsu && curVga) {
          const maxPsuWatts = Math.floor((Number(newPsu.wattage) || 500) / 1.30);
          const cpuTdp = Number(curCpu?.tdp) || 65;
          const vgaTdp = Number(curVga.tdp) || 120;
          if (cpuTdp + vgaTdp + 50 > maxPsuWatts) {
            delete updated.vga;
            delete updatedOwned.vga;
          }
        }
      }

      sessionStorage.setItem('mr_builder_locked', JSON.stringify(updated));
      sessionStorage.setItem('mr_builder_owned', JSON.stringify(updatedOwned));
      return { ...prev, lockedComponents: updated, ownedComponents: updatedOwned };
    });
  };

  const handleToggleOwned = (compType, isOwnedVal) => {
    setFormData(prev => {
      const updatedOwned = {
        ...prev.ownedComponents,
        [compType]: Boolean(isOwnedVal)
      };
      sessionStorage.setItem('mr_builder_owned', JSON.stringify(updatedOwned));
      return { ...prev, ownedComponents: updatedOwned };
    });
  };

  // Task 1 (Revisi 6): Tombol Reset Semua Pilihan Kunci dalam 1 klik
  const handleResetAllLocked = () => {
    ['mr_builder_locked', 'mr_builder_owned', 'mr_builder_locked_meta', 'mr_builder_locked_history'].forEach((k) => {
      try {
        sessionStorage.removeItem(k);
        localStorage.removeItem(k);
      } catch {
        // ignore
      }
    });
    setLockedHistoryByBrand({
      cpuBrand: { amd: null, intel: null },
      gpuBrand: { nvidia: null, amd: null }
    });
    setCpuBrandUndoInfo(null);
    setGpuBrandUndoInfo(null);
    setFormData(prev => ({
      ...prev,
      lockedComponents: {},
      ownedComponents: {}
    }));
  };

  const handleQuickBudget = (valIdr) => {
    const safeVal = Math.max(lockedBuyBreakdown.dynamicMinBudgetIdr, valIdr);
    setFormData(prev => ({ ...prev, budgetIdr: safeVal }));
  };

  // Submit Wizard
  const handleGetRecommendation = async () => {
    setLoadingRecommendation(true);
    setErrorText('');

    const currentRate = getUsdToIdr();
    const effectiveBudgetIdr = Math.max(lockedBuyBreakdown.dynamicMinBudgetIdr, Number(formData.budgetIdr));
    const budgetUsd = Math.round((effectiveBudgetIdr / currentRate) * 100) / 100;

    const activeLocked = formData.hasExistingParts ? formData.lockedComponents : {};
    const activeOwnedKeys = formData.hasExistingParts
      ? Object.keys(activeLocked).filter(k => activeLocked[k] && formData.ownedComponents[k])
      : [];

    const payload = {
      home_power: effectiveHomePower,
      heavy_appliances: formData.heavyAppliances,
      purpose: formData.purpose,
      storage_need: formData.storageNeed,
      connectivity_wifi: formData.wifiNeeded,
      locked_components: activeLocked,
      owned_component_keys: activeOwnedKeys,
      brand_preference: formData.brandPreference,
      preferred_gpu_brand: formData.gpuBrandPreference,
      budget: budgetUsd,
      budget_idr: effectiveBudgetIdr,
      second_hand_sim: secondHandSim
    };

    try {
      sessionStorage.setItem('mr_second_hand_sim', JSON.stringify(secondHandSim));
      const recommendation = await getRecommendation(payload);
      sessionStorage.setItem('mr_last_recommendation', JSON.stringify(recommendation));
      sessionStorage.setItem('mr_last_builder_params', JSON.stringify(payload));

      navigate('/result', { 
        state: { 
          recommendation,
          builderParams: payload 
        } 
      });
    } catch (err) {
      console.error('Recommendation failed:', err);
      setErrorText('Gagal membuat rekomendasi sistem. Silakan periksa koneksi atau coba lagi.');
    } finally {
      setLoadingRecommendation(false);
    }
  };

  // Helper Poin 2.1 & 2.2 (Revisi 5): Cek apakah kategori komponen sudah dikunci & berstatus "Sudah Punya (Rp 0)"
  const isCategoryOwned = (catKey) =>
    Boolean(
      formData.hasExistingParts &&
      formData.lockedComponents?.[catKey] &&
      formData.ownedComponents?.[catKey]
    );

  const ownedComponentsList = useMemo(() => {
    if (!formData.hasExistingParts) return [];
    const entries = [
      { key: 'cpu', label: 'CPU', obj: selectedLockedCpuObj },
      { key: 'vga', label: 'VGA', obj: selectedLockedVgaObj },
      { key: 'motherboard', label: 'Motherboard', obj: selectedLockedMoboObj },
      { key: 'ram', label: 'RAM', obj: selectedLockedRamObj },
      { key: 'storage', label: 'SSD Utama', obj: selectedLockedStorageObj },
      { key: 'psu', label: 'PSU', obj: selectedLockedPsuObj },
      { key: 'casing', label: 'Casing', obj: selectedLockedCaseObj }
    ];
    return entries
      .filter((e) => formData.lockedComponents?.[e.key] && formData.ownedComponents?.[e.key])
      .map((e) => ({
        key: e.key,
        label: e.label,
        name: e.obj?.name || `${e.label} #${formData.lockedComponents[e.key]}`
      }));
  }, [
    formData.hasExistingParts,
    formData.lockedComponents,
    formData.ownedComponents,
    selectedLockedCpuObj,
    selectedLockedVgaObj,
    selectedLockedMoboObj,
    selectedLockedRamObj,
    selectedLockedStorageObj,
    selectedLockedPsuObj,
    selectedLockedCaseObj
  ]);

  // Poin 10 (Revisi 3) & Poin 2.1 (Revisi 5): Kalkulasi Proyeksi Perbandingan Harga Baru vs Barang Second Layak Pakai di Langkah 4
  // Komponen yang sudah dimiliki ("Sudah Punya / Rp 0") dikecualikan dari potongan diskon second dan bobotnya diredistribusikan ke sisa komponen
  const secondHandPreview = useMemo(() => {
    const totalNewIdr = Math.max(lockedBuyBreakdown.dynamicMinBudgetIdr, Number(formData.budgetIdr) || 13600000);
    const rawWeights =
      formData.purpose === 'Gaming'
        ? { vga: 0.35, cpu: 0.22, psu: 0.11, motherboard: 0.10, ram: 0.09, storage: 0.07, casing: 0.04, cooler: 0.02 }
        : formData.purpose === 'Editing'
        ? { cpu: 0.28, vga: 0.24, ram: 0.14, storage: 0.11, psu: 0.11, motherboard: 0.06, casing: 0.03, cooler: 0.03 }
        : { cpu: 0.30, storage: 0.18, ram: 0.16, motherboard: 0.16, psu: 0.12, casing: 0.08, cooler: 0.00, vga: 0.00 };

    // Hitung total bobot komponen yang benar-benar harus dibeli (belum dimiliki)
    let activeWeightSum = 0;
    for (const [catKey, w] of Object.entries(rawWeights)) {
      if (w <= 0) continue;
      const owned = Boolean(
        formData.hasExistingParts &&
        formData.lockedComponents?.[catKey] &&
        formData.ownedComponents?.[catKey]
      );
      if (!owned) activeWeightSum += w;
    }

    let totalSecondIdr = 0;
    const categoryBreakdown = [];

    for (const [catKey, weight] of Object.entries(rawWeights)) {
      if (weight <= 0) continue;
      const owned = Boolean(
        formData.hasExistingParts &&
        formData.lockedComponents?.[catKey] &&
        formData.ownedComponents?.[catKey]
      );
      const depInfo = SECOND_HAND_DEPRECIATION[catKey] || { rate: 0, label: catKey.toUpperCase() };

      if (owned) {
        categoryBreakdown.push({
          key: catKey,
          label: depInfo.label || catKey.toUpperCase(),
          isOwned: true,
          isSecond: false,
          depPercent: 0,
          newIdr: 0,
          secondIdr: 0,
          savedIdr: 0
        });
        continue;
      }

      const normalizedWeight = activeWeightSum > 0 ? weight / activeWeightSum : weight;
      const newCatIdr = Math.round(totalNewIdr * normalizedWeight);
      const isSecond =
        catKey !== 'psu' &&
        secondHandSim.mode !== 'new' &&
        (secondHandSim.mode === 'full_second' || Boolean(secondHandSim.selectedCategories?.[catKey]));

      const secondCatIdr = isSecond
        ? Math.round((newCatIdr * (1 - depInfo.rate)) / 5000) * 5000
        : newCatIdr;
      totalSecondIdr += secondCatIdr;
      categoryBreakdown.push({
        key: catKey,
        label: depInfo.label || catKey.toUpperCase(),
        isOwned: false,
        isSecond,
        depPercent: Math.round((depInfo.rate || 0) * 100),
        newIdr: newCatIdr,
        secondIdr: secondCatIdr,
        savedIdr: Math.max(0, newCatIdr - secondCatIdr)
      });
    }

    return {
      totalNewIdr,
      totalSecondIdr,
      totalSavedIdr: Math.max(0, totalNewIdr - totalSecondIdr),
      categoryBreakdown
    };
  }, [
    formData.budgetIdr,
    formData.purpose,
    formData.hasExistingParts,
    formData.lockedComponents,
    formData.ownedComponents,
    lockedBuyBreakdown.dynamicMinBudgetIdr,
    secondHandSim
  ]);

  // Poin 4 & Poin 2.2 (Revisi 5): Step 4 Budget Allocation calculation preview in Rupiah
  // Jika ada komponen "Sudah Punya (Rp 0)", alokasinya menjadi 0% dan sisa 100% diredistribusikan secara proporsional ke komponen yang belum dimiliki
  const getBudgetAllocation = () => {
    const totalIdr = Number(formData.budgetIdr) || 13600000;
    const rawItems =
      formData.purpose === 'Gaming'
        ? [
            { key: 'vga', label: 'Kartu Grafis', baseWeight: 35, color: '#4F46E5' },
            { key: 'cpu', label: 'Prosesor', baseWeight: 22, color: '#10B981' },
            { key: 'psu', label: 'Power Supply 80+', baseWeight: 11, color: '#EC4899' },
            { key: 'motherboard', label: 'Motherboard', baseWeight: 10, color: '#0EA5E9' },
            { key: 'ram', label: 'Memori RAM', baseWeight: 9, color: '#F59E0B' },
            { key: 'storage', label: 'Penyimpanan SSD', baseWeight: 7, color: '#8B5CF6' },
            { key: 'casing', label: 'Casing & Pendingin', baseWeight: 6, color: '#64748B' }
          ]
        : formData.purpose === 'Editing'
        ? [
            { key: 'cpu', label: 'Prosesor', baseWeight: 28, color: '#10B981' },
            { key: 'vga', label: 'Kartu Grafis', baseWeight: 24, color: '#4F46E5' },
            { key: 'ram', label: 'Memori RAM 32GB+', baseWeight: 14, color: '#F59E0B' },
            { key: 'storage', label: 'SSD NVMe', baseWeight: 11, color: '#0EA5E9' },
            { key: 'psu', label: 'Power Supply 80+', baseWeight: 11, color: '#EC4899' },
            { key: 'motherboard', label: 'Motherboard', baseWeight: 6, color: '#8B5CF6' },
            { key: 'casing', label: 'Casing & Pendingin', baseWeight: 6, color: '#64748B' }
          ]
        : [
            { key: 'cpu', label: 'Prosesor & Grafis Bawaan', baseWeight: 30, color: '#10B981' },
            { key: 'storage', label: 'SSD NVMe', baseWeight: 18, color: '#0EA5E9' },
            { key: 'ram', label: 'Memori RAM', baseWeight: 16, color: '#F59E0B' },
            { key: 'motherboard', label: 'Motherboard', baseWeight: 16, color: '#4F46E5' },
            { key: 'psu', label: 'Power Supply 80+', baseWeight: 12, color: '#EC4899' },
            { key: 'casing', label: 'Casing PC', baseWeight: 8, color: '#64748B' }
          ];

    const itemsWithOwnership = rawItems.map((it) => ({
      ...it,
      isOwned: isCategoryOwned(it.key)
    }));

    const unownedWeightSum = itemsWithOwnership.reduce(
      (acc, it) => acc + (it.isOwned ? 0 : it.baseWeight),
      0
    );

    if (unownedWeightSum <= 0) {
      return itemsWithOwnership.map((it) => ({
        ...it,
        percent: 0,
        amountIdr: 0
      }));
    }

    // Hitung persentase proporsional bulat yang dijumlahkan tepat 100%
    let allocatedPercentSum = 0;
    const unownedIndices = itemsWithOwnership
      .map((it, idx) => (!it.isOwned ? idx : -1))
      .filter((idx) => idx !== -1);
    const lastUnownedIdx = unownedIndices[unownedIndices.length - 1];

    return itemsWithOwnership.map((it, idx) => {
      if (it.isOwned) {
        return {
          ...it,
          label: `${it.label} — Milik Sendiri`,
          percent: 0,
          amountIdr: 0
        };
      }
      const pct =
        idx === lastUnownedIdx
          ? Math.max(0, 100 - allocatedPercentSum)
          : Math.round((it.baseWeight / unownedWeightSum) * 100);
      allocatedPercentSum += pct;
      return {
        ...it,
        percent: pct,
        amountIdr: Math.round(totalIdr * (pct / 100))
      };
    });
  };

  const cpuBrandEdu = getCpuBrandEduInfo(formData.brandPreference, formData.purpose);
  const gpuBrandEdu = getGpuBrandEduInfo(formData.gpuBrandPreference, formData.purpose);
  const effectiveMaxSliderIdr = Math.max(MAX_SLIDER_BUDGET_IDR, lockedBuyBreakdown.dynamicMinBudgetIdr + 10000000);

  return (
    <div className="builder-page fade-in">
      <div className="container">
        {/* Wizard Header & Stepper */}
        <div className="builder-header text-center">
          <span className="badge badge-primary">Sistem Pendukung Keputusan PC</span>
          <h1 className="builder-title">Panduan Merakit PC</h1>
          <p className="builder-subtitle">
            Lengkapi empat langkah berikut untuk menyusun konfigurasi PC sesuai kebutuhan, anggaran, dan kapasitas daya listrik rumah Anda.
          </p>

          <div className="stepper-container">
            <div className={`step-item ${step >= 1 ? 'active' : ''} ${step > 1 ? 'completed' : ''}`}>
              <div className="step-circle">{step > 1 ? <Check size={16} /> : '1'}</div>
              <span className="step-label">Kelistrikan Rumah</span>
            </div>
            <div className="step-line" />

            <div className={`step-item ${step >= 2 ? 'active' : ''} ${step > 2 ? 'completed' : ''}`}>
              <div className="step-circle">{step > 2 ? <Check size={16} /> : '2'}</div>
              <span className="step-label">Tujuan & Preferensi</span>
            </div>
            <div className="step-line" />

            <div className={`step-item ${step >= 3 ? 'active' : ''} ${step > 3 ? 'completed' : ''}`}>
              <div className="step-circle">{step > 3 ? <Check size={16} /> : '3'}</div>
              <span className="step-label">Komponen Kunci</span>
            </div>
            <div className="step-line" />

            <div className={`step-item ${step >= 4 ? 'active' : ''}`}>
              <div className="step-circle">4</div>
              <span className="step-label">Anggaran Biaya</span>
            </div>
          </div>

          <div className="mobile-stepper-status">
            Langkah {step} dari 4: <strong>{step === 1 ? 'Kelistrikan Rumah' : step === 2 ? 'Tujuan & Preferensi' : step === 3 ? 'Komponen Kunci' : 'Anggaran Biaya'}</strong>
          </div>
        </div>

        {/* Wizard Step Content */}
        <div className="builder-step-content card">
          {/* Poin 1 Revisi 3 & Poin 3 Revisi 4: Banner Konfirmasi Komponen Terkunci di Langkah 1 & 2 (Alur Sekuensial Tanpa Tombol Pintas) */}
          {(step === 1 || step === 2) && lockedComponentSummaryList.length > 0 && (
            <div className="catalog-locked-banner fade-in">
              <div className="catalog-locked-banner-icon">
                <Lock size={20} />
              </div>
              <div className="catalog-locked-banner-body">
                <div className="catalog-locked-banner-title">
                  <span>
                    Komponen{' '}
                    <strong>
                      {lockedComponentSummaryList.map((item) => (typeof item === 'string' ? item : item?.name)).join(', ')}
                    </strong>{' '}
                    telah disimpan untuk rakitan Anda!
                  </span>
                </div>
                <p className="catalog-locked-banner-desc">
                  Silakan tentukan <strong>Profil Kelistrikan Rumah</strong> terlebih dahulu, lanjutkan ke{' '}
                  <strong>Tujuan Penggunaan</strong>, lalu tinjau komponen terkunci Anda pada langkah berikutnya.
                </p>
              </div>
            </div>
          )}

          {/* STEP 1: Kelistrikan (Poin 9 & Poin 10) */}
          {step === 1 && (
            <div className="wizard-step step-power fade-in">
              <div className="step-intro">
                <div className="step-icon-badge">
                  <Zap size={24} />
                </div>
                <div>
                  <h2 className="step-heading">Langkah 1: Profil Kelistrikan Rumah</h2>
                  <p className="step-subheading">
                    Setiap daya terpasang memiliki batas beban maksimum. Sistem menyesuaikan total konsumsi daya komponen agar tidak memutus aliran listrik meteran rumah saat digunakan.
                  </p>
                </div>
              </div>

              {/* Poin 9: Pilihan Standar Resmi Meteran PLN (Tanpa Kustom Daya) */}
              <div className="form-group">
                <label className="form-label">Pilih Kapasitas Daya Listrik Rumah Anda:</label>
                <div className="power-cards-grid">
                  {[
                    { watts: 450, label: '450 VA', desc: 'Kapasitas dasar. Dirancang untuk PC kerja dan grafis terintegrasi hemat daya.' },
                    { watts: 900, label: '900 VA', desc: 'Umum di rumah tinggal. Mendukung PC kerja maupun gaming kelas menengah efisien.' },
                    { watts: 1300, label: '1300 VA', desc: 'Standar rumah modern. Mendukung kartu grafis kelas menengah ke atas.' },
                    { watts: 2200, label: '2200 VA+', desc: 'Kapasitas leluasa untuk konfigurasi gaming kelas atas dan produksi konten.' }
                  ].map((tier) => {
                    const isSelected = formData.homePower === tier.watts;
                    return (
                      <div
                        key={tier.watts}
                        className={`power-card-choice ${isSelected ? 'selected' : ''}`}
                        onClick={() => handlePowerSelect(tier.watts)}
                      >
                        <div className="choice-header">
                          <span className="choice-watts">{tier.label}</span>
                          {isSelected && <Check size={16} className="text-secondary" />}
                        </div>
                        <p className="choice-note">{tier.desc}</p>
                      </div>
                    );
                  })}
                </div>

                {/* Edukasi Daya Listrik 450 VA */}
                {effectiveHomePower <= 450 && (
                  <div className="power-450-edu-alert fade-in">
                    <AlertTriangle size={22} className="edu-alert-icon" />
                    <div className="edu-alert-content">
                      <strong>Catatan Teknis Instalasi 450 VA</strong>
                      <p>
                        Pada instalasi listrik <strong>450 VA</strong>, ruang daya yang tersisa untuk komputer berkisar antara <strong>180W hingga 250W</strong> setelah dikurangi pemakaian lampu, kulkas, atau kipas angin. Saat power supply pertama kali dinyalakan juga terdapat lonjakan arus sesaat. Untuk mencegah pemutus arus meteran turun, sistem hanya merekomendasikan konfigurasi <strong>hemat daya berbasis grafis terintegrasi</strong> tanpa kartu grafis berdaya besar.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Heavy Appliances Toggle */}
              <div className="appliances-toggle-box">
                <div className="toggle-text">
                  <h4 className="toggle-title">Apakah perangkat elektronik berdaya besar sering menyala bersamaan?</h4>
                  <p className="toggle-subtitle">
                    Contoh: penyejuk ruangan AC, dispenser pemanas air, pompa air, kulkas besar, atau mesin cuci yang aktif bersama PC.
                  </p>
                </div>
                <div className="toggle-control-group">
                  <button
                    type="button"
                    className={`toggle-option-btn ${!formData.heavyAppliances ? 'active' : ''}`}
                    onClick={() => setFormData(prev => ({ ...prev, heavyAppliances: false }))}
                  >
                    Tidak
                  </button>
                  <button
                    type="button"
                    className={`toggle-option-btn ${formData.heavyAppliances ? 'active' : ''}`}
                    onClick={() => setFormData(prev => ({ ...prev, heavyAppliances: true }))}
                  >
                    Ya, Cukup Banyak
                  </button>
                </div>
              </div>

              {/* Poin 10 & Poin 20: Visual Power Indicator Preview dengan logika 450 VA & Beban Puncak yang sinkron */}
              <div className="power-indicator-preview-box">
                <PowerIndicator 
                  estimatedWatts={previewWatts}
                  peakWatts={previewPeakWatts}
                  homePower={effectiveHomePower}
                  maxSafeWatts={maxSafePowerBudget}
                  title="Simulasi Alokasi Daya PC Anda"
                  warningNote={powerIndicatorWarningNote}
                />
              </div>
            </div>
          )}

          {/* STEP 2: Tujuan & Preferensi */}
          {step === 2 && (
            <div className="wizard-step step-preferences fade-in">
              <div className="step-intro">
                <div className="step-icon-badge">
                  <Gamepad2 size={24} />
                </div>
                <div>
                  <h2 className="step-heading">Langkah 2: Tujuan & Kebutuhan Penggunaan</h2>
                  <p className="step-subheading">
                    Sistem akan mengoptimalkan proporsi belanja hardware sesuai kebutuhan utama komputasi Anda.
                  </p>
                </div>
              </div>

              {/* Purpose Cards */}
              <div className="form-group">
                <label className="form-label">Tujuan Utama PC Dirakit:</label>
                <div className="purpose-cards-grid">
                  <div 
                    className={`purpose-card ${formData.purpose === 'Gaming' ? 'selected' : ''}`}
                    onClick={() => handlePurposeSelect('Gaming')}
                  >
                    <div className="purpose-icon-circle gaming">
                      <Gamepad2 size={32} />
                    </div>
                    <h3 className="purpose-name">Gaming 🎮</h3>
                    <p className="purpose-desc">
                      Porsi anggaran terbesar ditempatkan pada kartu grafis dan prosesor berkecepatan single-core memadai untuk kelancaran bermain game.
                    </p>
                    <div className="purpose-features">
                      <span>• Alokasi Kartu Grafis 35%</span>
                      <span>• Fokus Performa Game</span>
                      <span>• Power Supply 80+ Resmi</span>
                    </div>
                  </div>

                  <div 
                    className={`purpose-card ${formData.purpose === 'Editing' ? 'selected' : ''}`}
                    onClick={() => handlePurposeSelect('Editing')}
                  >
                    <div className="purpose-icon-circle editing">
                      <Clapperboard size={32} />
                    </div>
                    <h3 className="purpose-name">Editing & Render 🎬</h3>
                    <p className="purpose-desc">
                      Mengutamakan prosesor multi-core, kapasitas RAM minimal 32GB pada kelas menengah ke atas, serta SSD NVMe untuk penyuntingan video dan desain 3D.
                    </p>
                    <div className="purpose-features">
                      <span>• Prioritas Kapasitas RAM</span>
                      <span>• Alokasi Prosesor 28%</span>
                      <span>• Dukungan Beban Produksi</span>
                    </div>
                  </div>

                  <div 
                    className={`purpose-card ${formData.purpose === 'Office' ? 'selected' : ''}`}
                    onClick={() => handlePurposeSelect('Office')}
                  >
                    <div className="purpose-icon-circle office">
                      <Briefcase size={32} />
                    </div>
                    <h3 className="purpose-name">Office & Bisnis 💼</h3>
                    <p className="purpose-desc">
                      Konfigurasi hemat daya menggunakan grafis terintegrasi, SSD NVMe, dan pendingin bawaan prosesor untuk administrasi, lembar kerja, dan rapat daring.
                    </p>
                    <div className="purpose-features">
                      <span>• Konsumsi Daya Rendah</span>
                      <span>• Pendingin Bawaan Prosesor</span>
                      <span>• Efisien untuk Harian</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Storage Need Radio */}
              <div className="form-group">
                <label className="form-label">Prioritas Media Penyimpanan:</label>
                <div className="storage-options-grid">
                  <div 
                    className={`radio-box-option ${formData.storageNeed === 'speed' ? 'selected' : ''}`}
                    onClick={() => handleStorageSelect('speed')}
                  >
                    <div className="radio-check-indicator" />
                    <div>
                      <strong>Utamakan Kecepatan Baca/Tulis</strong>
                      <p>Memprioritaskan SSD NVMe M.2 PCIe agar waktu muat sistem operasi dan aplikasi lebih singkat.</p>
                    </div>
                  </div>

                  <div 
                    className={`radio-box-option ${formData.storageNeed === 'capacity' ? 'selected' : ''}`}
                    onClick={() => handleStorageSelect('capacity')}
                  >
                    <div className="radio-check-indicator" />
                    <div>
                      <strong>Utamakan Kapasitas Ruang Simpan</strong>
                      <p>Mengutamakan SSD berkapasitas 1TB hingga 2TB untuk menyimpan arsip kerja, berkas proyek, atau koleksi game.</p>
                    </div>
                  </div>

                  <div 
                    className={`radio-box-option ${formData.storageNeed === 'both' ? 'selected' : ''}`}
                    onClick={() => handleStorageSelect('both')}
                  >
                    <div className="radio-check-indicator" />
                    <div>
                      <strong>Kombinasi Kecepatan dan Kapasitas</strong>
                      <p>Menggunakan SSD NVMe untuk sistem operasi serta tambahan ruang simpan kedua apabila anggaran mencukupi.</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Connectivity Wi-Fi / Bluetooth */}
              <div className="connectivity-box">
                <div className="toggle-text">
                  <h4 className="toggle-title">
                    <Wifi size={18} /> Apakah Membutuhkan Koneksi Wi-Fi & Bluetooth?
                  </h4>
                  <p className="toggle-subtitle">
                    Pilih Butuh Wi-Fi apabila komputer tidak dihubungkan langsung ke router melalui kabel LAN atau menggunakan perangkat nirkabel.
                  </p>
                </div>
                <div className="toggle-control-group">
                  <button
                    type="button"
                    className={`toggle-option-btn ${!formData.wifiNeeded ? 'active' : ''}`}
                    onClick={() => setFormData(prev => ({ ...prev, wifiNeeded: false }))}
                  >
                    Cukup Kabel LAN
                  </button>
                  <button
                    type="button"
                    className={`toggle-option-btn ${formData.wifiNeeded ? 'active' : ''}`}
                    onClick={() => setFormData(prev => ({ ...prev, wifiNeeded: true }))}
                  >
                    Butuh Wi-Fi
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: Komponen Kunci & Preferensi Brand (Poin 11 & Poin 12) */}
          {step === 3 && (
            <div className="wizard-step step-components fade-in">
              <div className="step-intro">
                <div className="step-icon-badge">
                  <Cpu size={24} />
                </div>
                <div>
                  <h2 className="step-heading">Langkah 3: Komponen Kunci & Preferensi Brand</h2>
                  <p className="step-subheading">
                    Tentukan preferensi merek prosesor & kartu grafis Anda, atau kunci komponen tertentu yang sudah Anda miliki di rumah maupun yang wajib dibeli.
                  </p>
                </div>
              </div>

              {/* CPU Brand Preference + Poin 11 Educational Infobox */}
              <div className="form-group">
                <label className="form-label">Preferensi Pabrikan Prosesor:</label>
                <div className="brand-preference-grid">
                  <button
                    type="button"
                    className={`brand-choice-btn ${formData.brandPreference === 'all' ? 'active' : ''}`}
                    onClick={() => handleBrandPreferenceChange('all')}
                  >
                    <strong>Semua Merek</strong>
                    <span>Bandingkan Intel dan AMD secara otomatis</span>
                  </button>

                  <button
                    type="button"
                    className={`brand-choice-btn ${formData.brandPreference === 'amd' ? 'active' : ''}`}
                    onClick={() => handleBrandPreferenceChange('amd')}
                  >
                    <strong className="text-amd">AMD Ryzen</strong>
                    <span>Platform soket AM4 dan AM5</span>
                  </button>

                  <button
                    type="button"
                    className={`brand-choice-btn ${formData.brandPreference === 'intel' ? 'active' : ''}`}
                    onClick={() => handleBrandPreferenceChange('intel')}
                  >
                    <strong className="text-intel">Intel Core</strong>
                    <span>Platform soket LGA1700 dan LGA1851</span>
                  </button>
                </div>

                {/* Poin 1 (Revisi 5): Banner Info & Tombol Urungkan saat beralih brand CPU menyembunyikan komponen terkunci */}
                {cpuBrandUndoInfo && (
                  <div className="brand-switch-undo-banner fade-in">
                    <div className="brand-undo-text">
                      <Info size={16} className="brand-undo-icon" />
                      <span>
                        Komponen terkunci <strong>{cpuBrandUndoInfo.names.join(', ')}</strong> disimpan sementara karena Anda memilih filter <strong>{cpuBrandUndoInfo.activeBrand.toUpperCase()}</strong>. Klik kembali <strong>{cpuBrandUndoInfo.savedBrand.toUpperCase()}</strong> atau tombol di samping untuk mengembalikannya.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline brand-undo-btn"
                      onClick={handleUndoCpuBrandSwitch}
                    >
                      Urungkan
                    </button>
                  </div>
                )}

                {/* Poin 5 Revisi 3: Infobox Edukasi Pintar CPU (2 Poin Ringkas & Kontras) */}
                <div className="brand-edu-infobox fade-in">
                  <div className="edu-infobox-header">
                    <div className="edu-infobox-title-wrap">
                      <Lightbulb size={18} className="edu-bulb-icon" />
                      <strong>{cpuBrandEdu.title}</strong>
                    </div>
                    <span className={`edu-match-badge ${cpuBrandEdu.badgeClass}`}>
                      {cpuBrandEdu.badge}
                    </span>
                  </div>
                  <div className="edu-infobox-points-grid">
                    <div className="edu-point-card">
                      <span className="edu-point-label">⚡ Karakteristik Arsitektur</span>
                      <p className="edu-infobox-arch">{cpuBrandEdu.archDesc}</p>
                    </div>
                    <div className="edu-point-card">
                      <span className="edu-point-label">🎯 Kesesuaian untuk {formData.purpose}</span>
                      <p className="edu-infobox-purpose">{cpuBrandEdu.purposeDesc}</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* GPU Brand Preference + Poin 5 Educational Infobox */}
              <div className="form-group">
                <label className="form-label">Preferensi Pabrikan Kartu Grafis:</label>
                <div className="brand-preference-grid">
                  <button
                    type="button"
                    className={`brand-choice-btn ${formData.gpuBrandPreference === 'all' ? 'active' : ''}`}
                    onClick={() => handleGpuBrandPreferenceChange('all')}
                  >
                    <strong>Semua Merek</strong>
                    <span>Bandingkan NVIDIA dan AMD secara otomatis</span>
                  </button>

                  <button
                    type="button"
                    className={`brand-choice-btn ${formData.gpuBrandPreference === 'nvidia' ? 'active' : ''}`}
                    onClick={() => handleGpuBrandPreferenceChange('nvidia')}
                  >
                    <strong className="text-nvidia">NVIDIA GeForce</strong>
                    <span>Dukungan fitur DLSS, Ray Tracing, dan CUDA</span>
                  </button>

                  <button
                    type="button"
                    className={`brand-choice-btn ${formData.gpuBrandPreference === 'amd' ? 'active' : ''}`}
                    onClick={() => handleGpuBrandPreferenceChange('amd')}
                  >
                    <strong className="text-amd">AMD Radeon</strong>
                    <span>Fokus kinerja rasterisasi dan kapasitas VRAM</span>
                  </button>
                </div>

                {/* Poin 1 (Revisi 5): Banner Info & Tombol Urungkan saat beralih brand GPU menyembunyikan VGA terkunci */}
                {gpuBrandUndoInfo && (
                  <div className="brand-switch-undo-banner fade-in">
                    <div className="brand-undo-text">
                      <Info size={16} className="brand-undo-icon" />
                      <span>
                        Kartu grafis terkunci <strong>{gpuBrandUndoInfo.names.join(', ')}</strong> disimpan sementara karena Anda memilih filter <strong>{gpuBrandUndoInfo.activeBrand.toUpperCase()}</strong>. Klik kembali <strong>{gpuBrandUndoInfo.savedBrand.toUpperCase()}</strong> atau tombol di samping untuk mengembalikannya.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline brand-undo-btn"
                      onClick={handleUndoGpuBrandSwitch}
                    >
                      Urungkan
                    </button>
                  </div>
                )}

                {/* Poin 5 Revisi 3: Infobox Edukasi Pintar VGA (2 Poin Ringkas & Kontras) */}
                <div className="brand-edu-infobox fade-in">
                  <div className="edu-infobox-header">
                    <div className="edu-infobox-title-wrap">
                      <Lightbulb size={18} className="edu-bulb-icon" />
                      <strong>{gpuBrandEdu.title}</strong>
                    </div>
                    <span className={`edu-match-badge ${gpuBrandEdu.badgeClass}`}>
                      {gpuBrandEdu.badge}
                    </span>
                  </div>
                  <div className="edu-infobox-points-grid">
                    <div className="edu-point-card">
                      <span className="edu-point-label">⚡ Karakteristik Arsitektur</span>
                      <p className="edu-infobox-arch">{gpuBrandEdu.archDesc}</p>
                    </div>
                    <div className="edu-point-card">
                      <span className="edu-point-label">🎯 Kesesuaian untuk {formData.purpose}</span>
                      <p className="edu-infobox-purpose">{gpuBrandEdu.purposeDesc}</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Poin 3 Revisi 3: Interactive Feature Toggle Card (Switch Card) */}
              <div
                className={`form-group existing-parts-group ${formData.hasExistingParts ? 'active' : ''}`}
                onClick={() => setFormData(prev => ({ ...prev, hasExistingParts: !prev.hasExistingParts }))}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFormData(prev => ({ ...prev, hasExistingParts: !prev.hasExistingParts }));
                  }
                }}
              >
                <div className="feature-toggle-left">
                  <div className={`feature-toggle-icon ${formData.hasExistingParts ? 'active' : ''}`}>
                    <Lock size={22} />
                  </div>
                  <div className="feature-toggle-text">
                    <h4 className="feature-toggle-title">
                      Kunci Komponen Tertentu yang Sudah Dimiliki atau Ingin Dibeli
                    </h4>
                    <p className="feature-toggle-subtitle">
                      Aktifkan fitur ini untuk memilih hingga tujuh komponen utama secara manual. Sistem akan menyesuaikan komponen pendamping agar soket, dimensi, dan dayanya tetap selaras.
                    </p>
                  </div>
                </div>
                <div className="feature-toggle-right">
                  {lockedComponentSummaryList.length > 0 && (
                    <span className="locked-count-badge">
                      {lockedComponentSummaryList.length} Komponen Dikunci
                    </span>
                  )}
                  <div className={`feature-pill-switch ${formData.hasExistingParts ? 'on' : 'off'}`}>
                    <div className="feature-pill-knob" />
                  </div>
                </div>
              </div>

              {/* Poin 4 & Poin 6 Revisi 3: 7 Slot Searchable Pickers + Ownership Status Toggle + Cascading Protection */}
              {formData.hasExistingParts && (
                <div className="locked-components-section fade-in">
                  {/* Peringatan otomatis jika CPU tanpa iGPU dipilih pada Office / 450VA */}
                  {selectedLockedCpuObj && !selectedLockedCpuObj.igpu && (effectiveHomePower <= 450 || formData.purpose === 'Office') && (
                    <div className="locked-igpu-warning-banner fade-in">
                      <AlertTriangle size={18} />
                      <div>
                        <strong>Catatan Prosesor Tanpa Grafis Terintegrasi:</strong>
                        <p>
                          Prosesor <strong>{selectedLockedCpuObj.name}</strong> tidak memiliki unit grafis bawaan. Sistem secara otomatis <strong>menyertakan kartu grafis terpisah</strong> agar komputer dapat menampilkan output ke monitor.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Poin 6: Kotak Proteksi Daya & Kompatibilitas Fisik saat PSU atau Casing dikunci */}
                  {(selectedLockedPsuObj || selectedLockedCaseObj) && (
                    <div className="locked-protection-info-banner fade-in">
                      <ShieldCheck size={19} className="protection-banner-icon" />
                      <div className="protection-banner-content">
                        <strong>Penyesuaian Otomatis Dimensi & Daya Aktif:</strong>
                        <ul>
                          {selectedLockedPsuObj && (
                            <li>
                              PSU Terkunci <strong>{selectedLockedPsuObj.name} {selectedLockedPsuObj.wattage}W</strong>: Konsumsi gabungan sistem dibatasi hingga <strong>{maxTdpSupportedByLockedPsu}W</strong> dengan cadangan daya 30% agar beban kerja PSU tetap terjaga.
                            </li>
                          )}
                          {selectedLockedCaseObj && (
                            <li>
                              Casing Terkunci <strong>{selectedLockedCaseObj.name}</strong>: Ukuran motherboard disesuaikan dengan ruang casing
                              {selectedLockedCaseObj.max_gpu_length ? ` dan panjang kartu grafis dibatasi hingga ${selectedLockedCaseObj.max_gpu_length} mm` : ''}.
                            </li>
                          )}
                        </ul>
                      </div>
                    </div>
                  )}

                  {/* Task 1 (Revisi 6): Bar aksi Reset Semua Pilihan Kunci di atas daftar slot */}
                  <div className="locked-reset-toolbar">
                    <span className="locked-reset-summary">
                      {lockedComponentSummaryList.length > 0
                        ? `${lockedComponentSummaryList.length} komponen sedang dikunci untuk rakitan ini.`
                        : 'Pilih salah satu komponen di bawah jika ingin menguncinya, atau biarkan "Bebas / Otomatis".'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm btn-reset-all-locked"
                      disabled={lockedComponentSummaryList.length === 0}
                      onClick={handleResetAllLocked}
                    >
                      <RotateCcw size={14} />
                      <span>Reset Semua Pilihan Kunci</span>
                    </button>
                  </div>

                  <div className="locked-components-grid">
                    {/* 1. Lock CPU */}
                    <SearchableComponentPicker
                      compType="cpu"
                      label="1. Prosesor"
                      subLabel={
                        selectedLockedMoboObj?.socket
                          ? `Soket Wajib: ${selectedLockedMoboObj.socket}`
                          : selectedLockedRamObj
                          ? `Kompatibel ${selectedLockedRamObj.speed_type || selectedLockedRamObj.type}`
                          : formData.brandPreference !== 'all'
                          ? `Filter: ${formData.brandPreference.toUpperCase()}`
                          : 'Otak utama komputasi sistem'
                      }
                      options={filteredCpuList}
                      selectedId={formData.lockedComponents.cpu || ''}
                      selectedItemObj={selectedLockedCpuObj}
                      onSelect={(id, itemObj) => handleLockedChange('cpu', id, itemObj)}
                      isOwned={Boolean(formData.ownedComponents.cpu)}
                      onToggleOwned={(val) => handleToggleOwned('cpu', val)}
                      homePower={effectiveHomePower}
                      purpose={formData.purpose}
                      filterItem={(item) => {
                        const text = `${item.brand || ''} ${item.name || ''}`.toLowerCase();
                        const sock = String(item.socket || '').toUpperCase().trim();
                        if (formData.brandPreference === 'amd') {
                          const isAmd =
                            text.includes('amd') ||
                            text.includes('ryzen') ||
                            text.includes('athlon') ||
                            text.includes('phenom') ||
                            text.includes('fx-') ||
                            /\ba(?:4|6|8|10|12)-\d/i.test(text) ||
                            sock.includes('AM4') ||
                            sock.includes('AM5') ||
                            sock.includes('AM3') ||
                            sock.includes('FM2');
                          const isIntel =
                            text.includes('intel') ||
                            /core\s+i\d|core\s+ultra|pentium|celeron|xeon/i.test(text) ||
                            sock.includes('LGA');
                          if (!isAmd || isIntel) return false;
                        }
                        if (formData.brandPreference === 'intel') {
                          const isIntel =
                            text.includes('intel') ||
                            /core\s+i\d|core\s+ultra|pentium|celeron|xeon/i.test(text) ||
                            sock.includes('LGA');
                          const isAmd =
                            text.includes('amd') ||
                            text.includes('ryzen') ||
                            text.includes('athlon') ||
                            text.includes('phenom') ||
                            text.includes('fx-') ||
                            /\ba(?:4|6|8|10|12)-\d/i.test(text) ||
                            sock.includes('AM4') ||
                            sock.includes('AM5') ||
                            sock.includes('AM3') ||
                            sock.includes('FM2');
                          if (!isIntel || isAmd) return false;
                        }
                        const lockedMoboSock = String(selectedLockedMoboObj?.socket || '').toUpperCase().trim();
                        const lockedRamDdr = String(selectedLockedRamObj?.speed_type || selectedLockedRamObj?.type || '').toUpperCase().trim();
                        if (lockedMoboSock && sock && sock !== lockedMoboSock) {
                          return false;
                        }
                        if (!lockedMoboSock && lockedRamDdr && sock && !isCpuSocketCompatibleWithDdr(sock, lockedRamDdr)) {
                          return false;
                        }
                        const lockedVgaTdp = selectedLockedVgaObj?.tdp || 0;
                        if (selectedLockedPsuObj && ((item.tdp || 65) + lockedVgaTdp + 50) > maxTdpSupportedByLockedPsu) {
                          return false;
                        }
                        return true;
                      }}
                      renderBadges={(item) => (
                        <>
                          {item.socket && <span className="mini-spec-badge">{item.socket}</span>}
                          {item.cores && <span className="mini-spec-badge">{item.cores} Core</span>}
                          {item.tdp && <span className="mini-spec-badge">{item.tdp}W TDP</span>}
                          <span className={`mini-spec-badge ${item.igpu ? 'badge-igpu-yes' : 'badge-igpu-no'}`}>
                            {item.igpu ? 'iGPU Ada' : 'Tanpa iGPU'}
                          </span>
                        </>
                      )}
                    />

                    {/* 2. Lock VGA */}
                    <SearchableComponentPicker
                      compType="vga"
                      label="2. Kartu Grafis"
                      subLabel={
                        selectedLockedPsuObj
                          ? `Batas PSU ${selectedLockedPsuObj.wattage}W`
                          : formData.gpuBrandPreference !== 'all'
                          ? `Filter: ${formData.gpuBrandPreference.toUpperCase()}`
                          : 'Akselerator grafis gaming & render'
                      }
                      options={filteredVgaList}
                      selectedId={formData.lockedComponents.vga || ''}
                      selectedItemObj={selectedLockedVgaObj}
                      onSelect={(id, itemObj) => handleLockedChange('vga', id, itemObj)}
                      isOwned={Boolean(formData.ownedComponents.vga)}
                      onToggleOwned={(val) => handleToggleOwned('vga', val)}
                      homePower={effectiveHomePower}
                      purpose={formData.purpose}
                      filterItem={(item) => {
                        const combined = `${item.gpu_brand || ''} ${item.chipset || ''} ${item.name || ''}`.toLowerCase();
                        if (formData.gpuBrandPreference === 'nvidia') {
                          const isNvidia = combined.includes('geforce') || combined.includes('rtx') || combined.includes('gtx') || combined.includes('nvidia');
                          const isAmd = combined.includes('radeon') || /\brx\s?\d/i.test(combined);
                          if (!isNvidia || isAmd) return false;
                        }
                        if (formData.gpuBrandPreference === 'amd') {
                          const isAmd = combined.includes('radeon') || /\brx\s?\d/i.test(combined) || String(item.gpu_brand).toUpperCase() === 'AMD';
                          const isNvidia = combined.includes('geforce') || combined.includes('rtx') || combined.includes('gtx') || combined.includes('nvidia');
                          if (!isAmd || isNvidia) return false;
                        }
                        if (selectedLockedCaseObj && selectedLockedCaseObj.max_gpu_length && item.length_mm) {
                          if (Number(item.length_mm) + 10 > Number(selectedLockedCaseObj.max_gpu_length)) return false;
                        }
                        const lockedCpuTdp = selectedLockedCpuObj?.tdp || 65;
                        if (selectedLockedPsuObj && (lockedCpuTdp + (item.tdp || 120) + 50) > maxTdpSupportedByLockedPsu) {
                          return false;
                        }
                        return true;
                      }}
                      renderBadges={(item) => (
                        <>
                          {item.vram && <span className="mini-spec-badge">{item.vram} VRAM</span>}
                          {item.tdp && <span className="mini-spec-badge">{item.tdp}W TDP</span>}
                          {item.length_mm && <span className="mini-spec-badge">{item.length_mm}mm</span>}
                        </>
                      )}
                    />

                    {/* 3. Lock Motherboard */}
                    <SearchableComponentPicker
                      compType="motherboard"
                      label="3. Motherboard"
                      subLabel={
                        selectedLockedCpuObj
                          ? `Soket Wajib: ${selectedLockedCpuObj.socket}`
                          : selectedLockedRamObj
                          ? `Wajib Slot: ${selectedLockedRamObj.speed_type || selectedLockedRamObj.type}`
                          : selectedLockedCaseObj
                          ? `Casing: ${selectedLockedCaseObj.form_factor || selectedLockedCaseObj.type || 'ATX'}`
                          : 'Papan induk penghubung soket & konektivitas'
                      }
                      options={filteredMoboList}
                      selectedId={formData.lockedComponents.motherboard || ''}
                      selectedItemObj={selectedLockedMoboObj}
                      onSelect={(id, itemObj) => handleLockedChange('motherboard', id, itemObj)}
                      isOwned={Boolean(formData.ownedComponents.motherboard)}
                      onToggleOwned={(val) => handleToggleOwned('motherboard', val)}
                      homePower={effectiveHomePower}
                      purpose={formData.purpose}
                      filterItem={(item) => {
                        const sock = String(item.socket || '').toUpperCase();
                        if (selectedLockedCpuObj && selectedLockedCpuObj.socket) {
                          if (sock !== String(selectedLockedCpuObj.socket).toUpperCase()) return false;
                        } else if (formData.brandPreference === 'amd') {
                          if (!sock.includes('AM4') && !sock.includes('AM5') && !sock.includes('AM3') && !sock.includes('FM2')) return false;
                        } else if (formData.brandPreference === 'intel') {
                          if (!sock.includes('LGA')) return false;
                        }
                        const lockedRamDdr = String(selectedLockedRamObj?.speed_type || selectedLockedRamObj?.type || '').toUpperCase().trim();
                        if (lockedRamDdr) {
                          const moboDdr = String(item.ddr_type || item.ram_type || '').toUpperCase().trim();
                          if (moboDdr && moboDdr !== lockedRamDdr) return false;
                        }
                        if (selectedLockedCaseObj) {
                          const caseType = selectedLockedCaseObj.type || selectedLockedCaseObj.form_factor || '';
                          if (!isMoboCompatibleWithCase(item.form_factor, caseType)) return false;
                        }
                        return true;
                      }}
                      renderBadges={(item) => (
                        <>
                          {item.socket && <span className="mini-spec-badge">{item.socket}</span>}
                          {(item.ram_type || item.ddr_type) && <span className="mini-spec-badge">{item.ram_type || item.ddr_type}</span>}
                          {item.form_factor && <span className="mini-spec-badge">{item.form_factor}</span>}
                          {item.wifi && <span className="mini-spec-badge badge-igpu-yes">Wi-Fi</span>}
                        </>
                      )}
                    />

                    {/* 4. Lock RAM */}
                    <SearchableComponentPicker
                      compType="ram"
                      label="4. RAM Memori"
                      subLabel={
                        selectedLockedMoboObj
                          ? `Tipe Wajib: ${selectedLockedMoboObj.ram_type || selectedLockedMoboObj.ddr_type}`
                          : selectedLockedCpuObj?.socket
                          ? `Soket ${selectedLockedCpuObj.socket}`
                          : 'Khusus Desktop DIMM Dual-Channel'
                      }
                      options={filteredRamList}
                      selectedId={formData.lockedComponents.ram || ''}
                      selectedItemObj={selectedLockedRamObj}
                      onSelect={(id, itemObj) => handleLockedChange('ram', id, itemObj)}
                      isOwned={Boolean(formData.ownedComponents.ram)}
                      onToggleOwned={(val) => handleToggleOwned('ram', val)}
                      homePower={effectiveHomePower}
                      purpose={formData.purpose}
                      filterItem={(item) => {
                        const itemDdr = String(item.speed_type || item.type || '').toUpperCase().trim();
                        if (selectedLockedMoboObj) {
                          const targetDdr = String(selectedLockedMoboObj.ddr_type || selectedLockedMoboObj.ram_type || '').toUpperCase().trim();
                          if (targetDdr && itemDdr) return itemDdr === targetDdr;
                        } else if (selectedLockedCpuObj && selectedLockedCpuObj.socket) {
                          if (!isCpuSocketCompatibleWithDdr(selectedLockedCpuObj.socket, itemDdr)) return false;
                        }
                        return true;
                      }}
                      renderBadges={(item) => (
                        <>
                          {item.capacity && <span className="mini-spec-badge">{item.capacity}</span>}
                          {item.type && <span className="mini-spec-badge">{item.type}</span>}
                          {item.speed && <span className="mini-spec-badge">{item.speed}</span>}
                        </>
                      )}
                    />

                    {/* 5. Lock Primary Storage (SSD) */}
                    <SearchableComponentPicker
                      compType="storage"
                      label="5. Penyimpanan Utama SSD"
                      subLabel={
                        formData.storageNeed === 'speed'
                          ? 'Prioritas: SSD NVMe PCIe'
                          : formData.storageNeed === 'capacity'
                          ? 'Prioritas: Kapasitas ≥ 1TB'
                          : 'Media Sistem Operasi & Aplikasi'
                      }
                      options={filteredStorageList}
                      selectedId={formData.lockedComponents.storage || ''}
                      selectedItemObj={selectedLockedStorageObj}
                      onSelect={(id, itemObj) => handleLockedChange('storage', id, itemObj)}
                      isOwned={Boolean(formData.ownedComponents.storage)}
                      onToggleOwned={(val) => handleToggleOwned('storage', val)}
                      homePower={effectiveHomePower}
                      purpose={formData.purpose}
                      filterItem={(item) => {
                        const combined = `${item.type || ''} ${item.interface || ''} ${item.name || ''}`.toUpperCase();
                        return combined.includes('SSD') || combined.includes('NVME') || combined.includes('M.2');
                      }}
                      renderBadges={(item) => (
                        <>
                          {item.capacity && <span className="mini-spec-badge">{item.capacity}</span>}
                          {item.type && <span className="mini-spec-badge">{item.type}</span>}
                          {item.form_factor && <span className="mini-spec-badge">{item.form_factor}</span>}
                        </>
                      )}
                    />

                    {/* 6. Lock Power Supply (PSU) */}
                    <SearchableComponentPicker
                      compType="psu"
                      label="6. Power Supply 80+"
                      subLabel={`Minimum disarankan: ${minRequiredPsuWattForLockedParts}W • Listrik ${effectiveHomePower} VA`}
                      options={filteredPsuList}
                      selectedId={formData.lockedComponents.psu || ''}
                      selectedItemObj={selectedLockedPsuObj}
                      onSelect={(id, itemObj) => handleLockedChange('psu', id, itemObj)}
                      isOwned={Boolean(formData.ownedComponents.psu)}
                      onToggleOwned={(val) => handleToggleOwned('psu', val)}
                      homePower={effectiveHomePower}
                      purpose={formData.purpose}
                      filterItem={(item) => {
                        const eff = String(item.efficiency || '').toLowerCase();
                        return eff.includes('bronze') || eff.includes('gold') || eff.includes('platinum') || eff.includes('titanium') || eff.includes('80+');
                      }}
                      decorateItem={(item) => {
                        const watt = Number(item.wattage || 550);
                        let disabledReason = null;
                        if (watt < minRequiredPsuWattForLockedParts) {
                          disabledReason = `Di bawah batas minimum sistem terkunci sebesar ${minRequiredPsuWattForLockedParts}W`;
                        } else if (watt > maxSafePsuWattageForHome) {
                          disabledReason = `Melebihi batas daya PSU untuk instalasi ${effectiveHomePower} VA sebesar ${maxSafePsuWattageForHome}W`;
                        }
                        return { ...item, disabledReason };
                      }}
                      renderBadges={(item) => (
                        <>
                          {item.wattage && <span className="mini-spec-badge">{item.wattage}W</span>}
                          {item.efficiency && <span className="mini-spec-badge badge-igpu-yes">{item.efficiency}</span>}
                          {item.modular && <span className="mini-spec-badge">Modular: {String(item.modular)}</span>}
                        </>
                      )}
                    />

                    {/* 7. Lock Casing PC */}
                    <SearchableComponentPicker
                      compType="casing"
                      label="7. Casing PC"
                      subLabel={
                        selectedLockedMoboObj
                          ? `Wajib Muat ${selectedLockedMoboObj.form_factor || 'ATX'}`
                          : selectedLockedVgaObj?.length_mm
                          ? `Min. Panjang GPU ${selectedLockedVgaObj.length_mm}mm`
                          : 'Sasis pelindung komponen & sirkulasi udara'
                      }
                      options={filteredCaseList}
                      selectedId={formData.lockedComponents.casing || ''}
                      selectedItemObj={selectedLockedCaseObj}
                      onSelect={(id, itemObj) => handleLockedChange('casing', id, itemObj)}
                      isOwned={Boolean(formData.ownedComponents.casing)}
                      onToggleOwned={(val) => handleToggleOwned('casing', val)}
                      homePower={effectiveHomePower}
                      purpose={formData.purpose}
                      filterItem={(item) => {
                        const caseType = item.type || item.form_factor || '';
                        if (selectedLockedMoboObj && selectedLockedMoboObj.form_factor) {
                          if (!isMoboCompatibleWithCase(selectedLockedMoboObj.form_factor, caseType)) return false;
                        }
                        if (selectedLockedVgaObj && selectedLockedVgaObj.length_mm && item.max_gpu_length) {
                          if (Number(item.max_gpu_length) < Number(selectedLockedVgaObj.length_mm) + 10) return false;
                        }
                        return true;
                      }}
                      renderBadges={(item) => (
                        <>
                          {(item.form_factor || item.type) && (
                            <span className="mini-spec-badge">{item.form_factor || item.type}</span>
                          )}
                          {item.max_gpu_length && (
                            <span className="mini-spec-badge">Max GPU: {item.max_gpu_length}mm</span>
                          )}
                        </>
                      )}
                    />
                  </div>

                  {/* Poin 11 (Revisi 3): Tombol Request Penambahan Komponen ke Admin di Langkah 3 */}
                  <div className="builder-request-component-callout">
                    <div className="builder-req-callout-text">
                      <MessageSquarePlus size={18} className="builder-req-icon" />
                      <div>
                        <strong>Komponen yang ingin Anda kunci belum ada di daftar?</strong>
                        <span>Kirim permintaan penambahan komponen ke Admin agar segera dimasukkan ke database MR-Komputer.</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setRequestModalOpen(true)}
                    >
                      <MessageSquarePlus size={15} />
                      <span>Ajukan Tambah Komponen</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: Anggaran dalam Rupiah (Poin 13: Smart Budget Recommendation, Dynamic Min Floor, & Price Reminder) */}
          {step === 4 && (
            <div className="wizard-step step-budget fade-in">
              <div className="step-intro">
                <div className="step-icon-badge">
                  <DollarSign size={24} />
                </div>
                <div>
                  <h2 className="step-heading">Langkah 4: Target Anggaran Belanja</h2>
                  <p className="step-subheading">
                    Tentukan batas anggaran belanja Anda dalam Rupiah. Sistem akan membagi porsi biaya pada setiap kategori komponen sesuai prioritas penggunaan.
                  </p>
                </div>
              </div>

              {/* Poin 13.1: Kartu Saran Anggaran Cerdas (Smart Budget Recommendation) */}
              <div className="smart-budget-card fade-in">
                <div className="smart-budget-header">
                  <div className="smart-budget-badge">
                    <Sparkles size={16} />
                    <span>Saran Rentang Anggaran • {formData.purpose} • {effectiveHomePower} VA</span>
                  </div>
                  <span className="smart-budget-range">
                    Rentang Acuan: <strong>{formatRupiah(smartBudgetRecommendation.rangeMinIdr)} – {formatRupiah(smartBudgetRecommendation.rangeMaxIdr)}</strong>
                  </span>
                </div>

                <p className="smart-budget-reason">{smartBudgetRecommendation.reason}</p>

                <div className="smart-budget-action-row">
                  <div className="smart-sweetspot-info">
                    <span>Anggaran Acuan:</span>
                    <strong>{formatRupiah(smartBudgetRecommendation.recommendedIdr)}</strong>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary smart-apply-btn"
                    onClick={() => handleQuickBudget(smartBudgetRecommendation.recommendedIdr)}
                  >
                    <Check size={15} />
                    <span>Gunakan {formatRupiah(smartBudgetRecommendation.recommendedIdr)}</span>
                  </button>
                </div>
              </div>

              {/* Budget Controls in Rupiah */}
              <div className="budget-input-area">
                <div className="budget-numeric-row">
                  <div className="budget-display-box">
                    <span className="currency-symbol">Rp</span>
                    <input
                      type="number"
                      className="budget-number-input budget-idr-input"
                      value={formData.budgetIdr}
                      min={lockedBuyBreakdown.dynamicMinBudgetIdr}
                      max={68000000}
                      step={500000}
                      onChange={(e) => setFormData(prev => ({ ...prev, budgetIdr: Number(e.target.value) }))}
                      onBlur={() => {
                        if (formData.budgetIdr < lockedBuyBreakdown.dynamicMinBudgetIdr) {
                          setFormData(prev => ({ ...prev, budgetIdr: lockedBuyBreakdown.dynamicMinBudgetIdr }));
                        }
                      }}
                    />
                  </div>
                  <span className="budget-idr-approx">
                    {formatRupiah(formData.budgetIdr)} • Setara ${Math.round(formData.budgetIdr / getUsdToIdr()).toLocaleString('en-US')} USD
                  </span>
                </div>

                {/* Range Slider in Rupiah */}
                <input
                  type="range"
                  className="budget-slider"
                  min={lockedBuyBreakdown.dynamicMinBudgetIdr}
                  max={effectiveMaxSliderIdr}
                  step={500000}
                  value={Math.min(effectiveMaxSliderIdr, Math.max(lockedBuyBreakdown.dynamicMinBudgetIdr, formData.budgetIdr))}
                  onChange={(e) => setFormData(prev => ({ ...prev, budgetIdr: Number(e.target.value) }))}
                />
                <div className="slider-labels">
                  <span>Batas Bawah {formatRupiah(lockedBuyBreakdown.dynamicMinBudgetIdr)}</span>
                  <span>Menengah Rp 13,5 Juta</span>
                  <span>Kelas Atas Rp 25,5 Juta</span>
                  <span>Maksimal {formatRupiah(effectiveMaxSliderIdr)}+</span>
                </div>

                {/* Poin 13.2: Kotak Penjelasan Berbasis Data ketika Anggaran Minimum Dinaikkan */}
                {lockedBuyBreakdown.dynamicMinBudgetIdr > BASE_MIN_BUDGET_IDR && (
                  <div className="dynamic-min-budget-alert fade-in">
                    <AlertCircle size={19} className="min-alert-icon" />
                    <div className="min-alert-body">
                      <strong>Penyesuaian Batas Minimum Anggaran Menjadi {formatRupiah(lockedBuyBreakdown.dynamicMinBudgetIdr)}</strong>
                      <p>
                        Batas minimum anggaran disesuaikan dari Rp 4.250.000 menjadi <strong>{formatRupiah(lockedBuyBreakdown.dynamicMinBudgetIdr)}</strong> karena terdapat komponen daftar beli senilai <strong>{formatRupiah(lockedBuyBreakdown.lockedBuyTotalIdr)}</strong> yaitu {lockedBuyBreakdown.lockedBuyItems.map(i => `${i.label}: ${formatRupiah(i.priceIdr)}`).join(', ')}, ditambah estimasi kebutuhan komponen pendamping dan power supply 80+ sekitar <strong>{formatRupiah(lockedBuyBreakdown.minCompanionIdr)}</strong>.
                      </p>
                      <span className="min-alert-tip">
                        💡 Jika komponen di Langkah 3 sebenarnya <strong>sudah Anda miliki</strong>, ubah statusnya menjadi <strong>Sudah Ada di Rumah</strong> agar tidak mengurangi anggaran belanja.
                      </span>
                    </div>
                  </div>
                )}

                {lockedBuyBreakdown.lockedOwnedCount > 0 && (
                  <div className="owned-parts-summary-banner fade-in">
                    <PackageCheck size={18} />
                    <span>
                      Anda menandai <strong>{lockedBuyBreakdown.lockedOwnedCount} komponen sebagai milik sendiri</strong>. Seluruh anggaran <strong>{formatRupiah(formData.budgetIdr)}</strong> dialokasikan untuk membeli komponen sisanya.
                    </span>
                  </div>
                )}

                {/* Quick Presets in Rupiah */}
                <div className="quick-budget-presets">
                  <span className="presets-label">Pilihan Anggaran Cepat:</span>
                  <div className="preset-buttons-group">
                    {BUDGET_PRESETS_IDR.map((preset) => {
                      const isBelowMin = preset.value < lockedBuyBreakdown.dynamicMinBudgetIdr;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          disabled={isBelowMin}
                          className={`preset-btn ${formData.budgetIdr === preset.value ? 'active' : ''}`}
                          onClick={() => handleQuickBudget(preset.value)}
                          title={isBelowMin ? `Di bawah batas minimum komponen terkunci sebesar ${formatRupiah(lockedBuyBreakdown.dynamicMinBudgetIdr)}` : ''}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Visual Budget Allocation Preview */}
              <div className="budget-allocation-preview card">
                <h4 className="allocation-title">
                  <Sliders size={18} /> Proyeksi Proporsi Alokasi Dana untuk {formData.purpose}
                </h4>

                {/* Poin 2.2 (Revisi 5): Catatan redistribusi proporsi anggaran jika ada komponen yang sudah dimiliki */}
                {ownedComponentsList.length > 0 && (
                  <div className="allocation-owned-note fade-in">
                    <PackageCheck size={16} />
                    <span>
                      Komponen milik sendiri yaitu <strong>{ownedComponentsList.map((o) => o.name).join(', ')}</strong> dihitung tanpa biaya sehingga seluruh anggaran dialokasikan ke komponen yang belum dimiliki.
                    </span>
                  </div>
                )}

                <div className="allocation-bar-composite">
                  {getBudgetAllocation().map((item, idx) => (
                    <div 
                      key={idx}
                      className="composite-segment"
                      style={{ width: `${item.percent}%`, backgroundColor: item.color }}
                      title={`${item.label}: ${item.percent}% • ${formatRupiah(item.amountIdr)}`}
                    />
                  ))}
                </div>

                <div className="allocation-legend-grid">
                  {getBudgetAllocation().map((item, idx) => (
                    <div key={idx} className={`legend-item ${item.isOwned ? 'legend-item-owned' : ''}`}>
                      <span className="legend-dot" style={{ backgroundColor: item.color }} />
                      <div className="legend-text">
                        <span className="legend-name">{item.label}</span>
                        <span className="legend-val">
                          {item.isOwned ? '0% • Sudah Dimiliki' : `${item.percent}% • ~${formatRupiah(item.amountIdr)}`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Poin 13.3: Pengingat Fluktuasi Harga Pasar */}
                <div className="market-price-reminder-box">
                  <Info size={17} className="reminder-icon" />
                  <div>
                    <strong>Catatan Estimasi Harga Pasar:</strong>
                    <p>
                      Seluruh harga merujuk pada <strong>estimasi pasar dengan kurs 1 USD = {formatExchangeRate(getUsdToIdr())} per Oktober 2026</strong>. Harga aktual pada toko fisik maupun lokapasar dapat berbeda tergantung wilayah, ketersediaan stok, dan program promosi penjual.
                    </p>
                  </div>
                </div>
              </div>

              {/* Poin 10 (Revisi 3): Panel Interaktif Simulasi & Perbandingan Harga Komponen Baru vs Bekas */}
              <div className="second-hand-sim-card card fade-in">
                <div className="sh-sim-header">
                  <div>
                    <div className="sh-sim-badge-row">
                      <span className="badge badge-primary">Simulasi Biaya</span>
                      <span className="badge badge-success">Opsi Pasar Sekunder</span>
                    </div>
                    <h4 className="sh-sim-title">
                      Simulasi Perbandingan Harga Komponen Baru dan Bekas
                    </h4>
                    <p className="sh-sim-desc">
                      Bandingkan estimasi total biaya apabila seluruh komponen dibeli baru dibandingkan membeli kategori tertentu dalam kondisi bekas di pasar sekunder.
                    </p>
                  </div>
                </div>

                {/* 3 Pilihan Mode Simulasi */}
                <div className="sh-sim-modes-grid">
                  <button
                    type="button"
                    className={`sh-sim-mode-card ${secondHandSim.mode === 'new' ? 'active' : ''}`}
                    onClick={() => updateSecondHandSim(prev => ({ ...prev, mode: 'new', enabled: false }))}
                  >
                    <strong>1. Semua Baru</strong>
                    <span>Seluruh komponen dihitung menggunakan harga ritel baru</span>
                  </button>

                  <button
                    type="button"
                    className={`sh-sim-mode-card ${secondHandSim.mode === 'custom' ? 'active' : ''}`}
                    onClick={() => updateSecondHandSim(prev => ({ ...prev, mode: 'custom', enabled: true }))}
                  >
                    <strong>2. Kombinasi Baru & Bekas</strong>
                    <span>Pilih kategori tertentu seperti prosesor, kartu grafis, RAM, atau casing</span>
                  </button>

                  <button
                    type="button"
                    className={`sh-sim-mode-card ${secondHandSim.mode === 'full_second' ? 'active' : ''}`}
                    onClick={() => updateSecondHandSim(prev => ({ ...prev, mode: 'full_second', enabled: true }))}
                  >
                    <strong>3. Maksimalkan Opsi Bekas</strong>
                    <span>Seluruh komponen dihitung dengan estimasi harga bekas kecuali power supply</span>
                  </button>
                </div>

                {/* Pilihan Komponen Second & Aturan Keamanan PSU Wajib Baru */}
                {secondHandSim.mode !== 'new' && (
                  <div className="sh-sim-custom-area fade-in">
                    <div className="sh-sim-checklist-title">
                      Pilih Kategori Komponen untuk Simulasi Harga Bekas:
                    </div>

                    <div className="sh-sim-checkbox-grid">
                      {[
                        { key: 'cpu', label: 'Prosesor', rate: '-22%', tip: 'Risiko kerusakan fisik rendah jika pin dan suhu teruji normal' },
                        { key: 'vga', label: 'Kartu Grafis', rate: '-28%', tip: 'Potensi penghematan terbesar, pastikan uji suhu beban penuh' },
                        { key: 'ram', label: 'Memori RAM', rate: '-20%', tip: 'Umumnya memiliki garansi terbatas seumur hidup distributor' },
                        { key: 'motherboard', label: 'Motherboard', rate: '-25%', tip: 'Pastikan kondisi pin soket dan seluruh slot memori berfungsi' },
                        { key: 'casing', label: 'Casing PC', rate: '-30%', tip: 'Komponen mekanis tanpa komponen kelistrikan utama' },
                        { key: 'cooler', label: 'Pendingin CPU', rate: '-30%', tip: 'Periksa putaran kipas dan kelengkapan dudukan soket' },
                        { key: 'storage', label: 'Penyimpanan SSD', rate: '-25%', tip: 'Pastikan kesehatan media simpan minimal 95% saat dicek' }
                      ].map((item) => {
                        const isOwned = isCategoryOwned(item.key);
                        const ownedEntry = ownedComponentsList.find((o) => o.key === item.key);
                        const isChecked =
                          !isOwned &&
                          (secondHandSim.mode === 'full_second' || Boolean(secondHandSim.selectedCategories?.[item.key]));
                        return (
                          <label
                            key={item.key}
                            className={`sh-sim-check-item ${isChecked ? 'checked' : ''} ${isOwned ? 'owned-disabled-item' : ''} ${secondHandSim.mode === 'full_second' ? 'readonly-mode' : ''}`}
                          >
                            <input
                              type="checkbox"
                              disabled={isOwned || secondHandSim.mode === 'full_second'}
                              checked={isChecked}
                              onChange={(e) => {
                                if (isOwned) return;
                                updateSecondHandSim((prev) => ({
                                  ...prev,
                                  selectedCategories: {
                                    ...prev.selectedCategories,
                                    [item.key]: e.target.checked
                                  }
                                }));
                              }}
                            />
                            <div className="sh-check-text">
                              <div className="sh-check-top">
                                <strong>{item.label}</strong>
                                {isOwned ? (
                                  <span className="sh-owned-badge">
                                    ✓ Sudah Dimiliki
                                  </span>
                                ) : (
                                  <span className="sh-rate-pill">{item.rate}</span>
                                )}
                              </div>
                              <span className="sh-check-tip">
                                {isOwned
                                  ? `Komponen "${ownedEntry?.name || item.label}" sudah dimiliki sehingga tidak masuk daftar belanja.`
                                  : item.tip}
                              </span>
                            </div>
                          </label>
                        );
                      })}

                      {/* Aturan Keamanan Ketat: PSU Dikunci Wajib Baru */}
                      <div className="sh-sim-check-item psu-locked-item">
                        <div className="sh-check-text">
                          <div className="sh-check-top">
                            <strong>🔒 Power Supply — Wajib Baru</strong>
                            <span className="sh-rate-pill psu-new-pill">Unit Baru</span>
                          </div>
                          <span className="sh-check-tip">
                            Unit power supply bekas berisiko mengalami penurunan kualitas kapasitor yang dapat mengganggu kestabilan arus ke komponen lain.
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Kartu Perbandingan Side-by-Side */}
                <div className="sh-sim-comparison-row">
                  <div className="sh-compare-card new-card">
                    <span className="sh-compare-label">Estimasi Total Komponen Baru</span>
                    <strong className="sh-compare-price">{formatRupiah(secondHandPreview.totalNewIdr)}</strong>
                    <span className="sh-compare-sub">Mengacu pada estimasi harga ritel baru</span>
                  </div>

                  <div className="sh-compare-card second-card">
                    <div className="sh-compare-top-row">
                      <span className="sh-compare-label">Estimasi dengan Opsi Bekas</span>
                      {secondHandPreview.totalSavedIdr > 0 && (
                        <span className="sh-saved-badge">
                          Hemat {formatRupiah(secondHandPreview.totalSavedIdr)}
                        </span>
                      )}
                    </div>
                    <strong className="sh-compare-price text-emerald">
                      {formatRupiah(secondHandPreview.totalSecondIdr)}
                    </strong>
                    <span className="sh-compare-sub">
                      {secondHandSim.mode === 'new'
                        ? 'Pilih mode Kombinasi Baru & Bekas di atas untuk melihat selisih biaya'
                        : 'Power supply tetap dihitung baru demi kestabilan suplai arus'}
                    </span>
                  </div>
                </div>

                {/* Toggle Gunakan Estimasi Harga Second Saat Merakit */}
                <label className="sh-apply-toggle-bar">
                  <input
                    type="checkbox"
                    checked={Boolean(secondHandSim.enabled && secondHandSim.mode !== 'new')}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      updateSecondHandSim((prev) => ({
                        ...prev,
                        enabled: checked,
                        mode: checked && prev.mode === 'new' ? 'custom' : prev.mode
                      }));
                    }}
                  />
                  <span>
                    <strong>Tampilkan rincian perbandingan harga bekas ini pada halaman hasil rekomendasi</strong>
                  </span>
                </label>
              </div>

              {errorText && (
                <div className="builder-error-alert fade-in">
                  <AlertCircle size={18} />
                  <span>{errorText}</span>
                </div>
              )}
            </div>
          )}

          {/* Wizard Navigation Bar */}
          <div className="wizard-navigation-bar">
            <button
              type="button"
              className="btn btn-outline btn-nav-back"
              disabled={step === 1 || loadingRecommendation}
              onClick={() => setStep(prev => Math.max(1, prev - 1))}
            >
              <ArrowLeft size={16} /> Sebelumnya
            </button>

            {step < 4 ? (
              <button
                type="button"
                className="btn btn-primary btn-nav-next"
                onClick={() => setStep(prev => Math.min(4, prev + 1))}
              >
                Selanjutnya <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-nav-submit"
                disabled={loadingRecommendation}
                onClick={handleGetRecommendation}
              >
                {loadingRecommendation ? (
                  <>
                    <div className="spinner-sm" />
                    <span>Menganalisis Kompatibilitas...</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={18} />
                    <span>Dapatkan Rekomendasi</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Poin 11 (Revisi 3): Modal Request Penambahan Komponen dari Langkah 3 */}
      <ComponentRequestModal
        isOpen={requestModalOpen}
        onClose={() => setRequestModalOpen(false)}
        defaultCategory="cpu"
      />
    </div>
  );
};

export default Builder;
