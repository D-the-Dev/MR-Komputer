import React, { useState, useEffect, useMemo, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { 
  ShieldCheck, 
  Cpu, 
  Layers, 
  Zap, 
  Box, 
  HardDrive, 
  Wind, 
  Wifi, 
  Plus, 
  Edit2, 
  Trash2, 
  LogOut, 
  Search, 
  Check, 
  X, 
  LayoutTemplate, 
  AlertCircle,
  CheckCircle2,
  DollarSign,
  MessageSquarePlus,
  ExternalLink,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { 
  getUsdToIdr,
  setUsdToIdr,
  formatExchangeRate,
  formatRupiah,
  fetchSystemSettings,
  adminUpdateExchangeRate,
  adminSyncMarketPrices,
  getComponents,
  adminGetComponents, 
  adminAddComponent, 
  adminUpdateComponent, 
  adminDeleteComponent,
  getTemplates,
  adminCreateTemplate,
  adminUpdateTemplate,
  adminDeleteTemplate,
  adminGetComponentRequests,
  adminUpdateComponentRequestStatus,
  adminDeleteComponentRequest
} from '../api/api';
import './AdminDashboard.css';

const CATEGORIES = [
  { id: 'cpu', label: 'Processor (CPU)', icon: Cpu },
  { id: 'motherboard', label: 'Motherboard', icon: Layers },
  { id: 'vga', label: 'VGA / GPU', icon: Zap },
  { id: 'ram', label: 'RAM Memori', icon: Box },
  { id: 'psu', label: 'Power Supply', icon: Zap },
  { id: 'storage', label: 'Penyimpanan', icon: HardDrive },
  { id: 'casing', label: 'Casing PC', icon: Box },
  { id: 'cooler', label: 'CPU Cooler', icon: Wind },
  { id: 'wireless', label: 'Wireless Card', icon: Wifi }
];

const TEMPLATE_SLOTS = [
  { key: 'cpu', typeLabel: 'CPU', label: '1. Processor (CPU)', defaultTdp: 65 },
  { key: 'motherboard', typeLabel: 'Motherboard', label: '2. Motherboard', defaultTdp: 0 },
  { key: 'vga', typeLabel: 'Video Card', label: '3. Kartu Grafis (VGA / GPU)', defaultTdp: 115 },
  { key: 'ram', typeLabel: 'RAM', label: '4. RAM Memori', defaultTdp: 0 },
  { key: 'storage', typeLabel: 'Storage', label: '5. Penyimpanan (SSD)', defaultTdp: 0 },
  { key: 'psu', typeLabel: 'Power Supply', label: '6. Power Supply (PSU 80+)', defaultTdp: 0 },
  { key: 'cooler', typeLabel: 'CPU Cooler', label: '7. CPU Cooler (Opsional)', defaultTdp: 0 },
  { key: 'casing', typeLabel: 'Case', label: '8. Casing PC (Opsional)', defaultTdp: 0 }
];

// Poin 5 (Revisi 4): Custom Searchable Slot Picker untuk Modal Template Admin (Server-Side Live Search)
const TemplateSlotPicker = ({
  slot,
  selectedPart,
  initialOptions = [],
  safeRate = 17000,
  onSelectPart
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [serverItems, setServerItems] = useState([]);
  const [searching, setSearching] = useState(false);
  const wrapperRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setServerItems([]);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await getComponents(slot.key, 1, q, 'popularity', { page_size: 100 });
        if (active) {
          setServerItems(res?.items || []);
        }
      } catch (err) {
        console.warn('Template slot search failed:', err);
      } finally {
        if (active) setSearching(false);
      }
    }, 280);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery, slot.key]);

  const displayOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const combined = [...serverItems, ...initialOptions];
    const seen = new Set();
    const unique = [];

    for (const item of combined) {
      if (!item || !item.name) continue;
      const key = `${item.id}-${item.name.toLowerCase()}`;
      if (seen.has(key)) continue;
      if (q) {
        const hay = `${item.name || ''} ${item.brand || ''} ${item.chipset || ''} ${item.socket || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      seen.add(key);
      unique.push(item);
      if (unique.length >= 80) break;
    }
    return unique;
  }, [serverItems, initialOptions, searchQuery]);

  const partUsd = Number(selectedPart?.price || 0);
  const partIdr = Math.round(partUsd * safeRate);
  const partTdp = Number(selectedPart?.tdp ?? slot.defaultTdp ?? 0);

  return (
    <div
      className={`vtb-slot-item vtb-slot-card ${selectedPart ? 'has-part is-filled' : ''} ${isOpen ? 'is-open' : ''}`}
      ref={wrapperRef}
    >
      <div className="vtb-slot-header vtb-slot-top">
        <label className="vtb-slot-label">{slot.label}</label>
        <div
          className="vtb-slot-top-actions"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0 }}
        >
          <span className={`vtb-slot-status vtb-slot-status-badge ${selectedPart ? 'status-filled filled' : 'status-empty empty'}`}>
            {selectedPart ? 'Terpilih' : 'Kosong'}
          </span>
          {selectedPart && (
            <button
              type="button"
              className="vtb-slot-clear-btn"
              onClick={(e) => {
                e.stopPropagation();
                onSelectPart(null);
                setIsOpen(false);
              }}
              title="Kosongkan slot ini"
            >
              <X size={12} />
              <span>Kosongkan</span>
            </button>
          )}
        </div>
      </div>

      <button
        type="button"
        className="vtb-slot-trigger"
        onClick={() => setIsOpen(prev => !prev)}
      >
        {selectedPart ? (
          <div className="vtb-selected-info vtb-slot-selected-info">
            <strong className="vtb-selected-name vtb-slot-selected-name">{selectedPart.name}</strong>
            <div className="vtb-selected-meta vtb-slot-selected-meta">
              <span className="vtb-meta-idr vtb-meta-price-idr">{formatRupiah(partIdr)}</span>
              <span className="vtb-meta-sep">•</span>
              <span className="vtb-meta-usd vtb-meta-price-usd">(${partUsd.toFixed(2)})</span>
              {partTdp > 0 && (
                <>
                  <span className="vtb-meta-sep">•</span>
                  <span className="vtb-meta-tdp">{partTdp}W TDP</span>
                </>
              )}
            </div>
          </div>
        ) : (
          <span className="vtb-slot-placeholder">-- Tidak Disertakan / Kosong --</span>
        )}
        <span className="vtb-trigger-action-pill">
          <Search size={13} />
          <span>{selectedPart ? 'Ganti' : 'Cari Part'}</span>
          <ChevronDown size={14} className={isOpen ? 'rotated' : ''} />
        </span>
      </button>

      {isOpen && (
        <div className="vtb-dropdown-menu fade-in">
          <div className="vtb-search-input-wrap">
            <Search size={14} className="vtb-search-icon" />
            <input
              type="text"
              className="vtb-search-input"
              placeholder={`Ketik nama ${slot.typeLabel} (contoh: RX 580, Ryzen 5 7600)...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              autoFocus
            />
            {searchQuery && (
              <button
                type="button"
                className="vtb-search-clear"
                onClick={() => setSearchQuery('')}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="vtb-dropdown-list">
            <div
              className={`vtb-option-row option-none ${!selectedPart ? 'active' : ''}`}
              onClick={() => {
                onSelectPart(null);
                setIsOpen(false);
                setSearchQuery('');
              }}
            >
              <span>-- Tidak Disertakan / Kosongkan Slot Ini --</span>
              {!selectedPart && <Check size={14} className="text-emerald" />}
            </div>

            {searching && (
              <div className="vtb-searching-status">
                Mencari "{searchQuery}" di database...
              </div>
            )}

            {!searching && displayOptions.length === 0 ? (
              <div className="vtb-empty-status">
                Tidak ditemukan komponen dengan kata kunci "{searchQuery}".
              </div>
            ) : (
              displayOptions.map((opt) => {
                const isSelected = selectedPart && String(selectedPart.id) === String(opt.id);
                const optUsd = Number(opt.price || 0);
                const optIdr = Math.round(optUsd * safeRate);
                const optTdp = Number(opt.tdp || 0);
                return (
                  <div
                    key={`${opt.id}-${opt.name}`}
                    className={`vtb-option-row ${isSelected ? 'active' : ''}`}
                    onClick={() => {
                      onSelectPart(opt);
                      setIsOpen(false);
                      setSearchQuery('');
                    }}
                  >
                    <div className="vtb-opt-main">
                      <strong>{opt.name}</strong>
                      <div className="vtb-opt-badges">
                        {opt.socket && <span>{opt.socket}</span>}
                        {opt.vram && <span>{opt.vram}</span>}
                        {opt.capacity && <span>{opt.capacity}</span>}
                        {opt.wattage && <span>{opt.wattage}W</span>}
                        {optTdp > 0 && <span>{optTdp}W TDP</span>}
                      </div>
                    </div>
                    <div className="vtb-opt-price">
                      <strong>{formatRupiah(optIdr)}</strong>
                      <span>${optUsd.toFixed(2)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const getInitialComponentForm = (category, rate) => {
  const defaultUsd = 100;
  return {
    name: '',
    brand: '',
    price: defaultUsd,
    price_idr: Math.round(defaultUsd * rate),
    // CPU & Motherboard
    socket: category === 'cpu' || category === 'motherboard' ? 'AM5' : '',
    cores: category === 'cpu' ? 6 : 0,
    core_clock: category === 'cpu' ? 3.8 : category === 'vga' ? 1830 : '',
    boost_clock: category === 'cpu' ? 5.1 : category === 'vga' ? 2460 : '',
    tdp: category === 'cpu' ? 65 : category === 'vga' ? 130 : category === 'cooler' ? 180 : 0,
    has_igpu: true,
    microarchitecture: category === 'cpu' ? 'Zen 4' : '',
    // Motherboard
    ram_type: 'DDR5',
    form_factor: category === 'motherboard' ? 'Micro ATX' : category === 'storage' ? 'M.2-2280' : 'ATX Mid Tower',
    max_memory: 128,
    memory_slots: 4,
    has_wifi: false,
    // VGA
    chipset: '',
    vram: '8 GB',
    length: 242,
    // RAM
    speed_mhz: 6000,
    total_gb: 16,
    module_count: 2,
    module_gb: 8,
    cas_latency: 30,
    // PSU
    psu_type: 'ATX',
    wattage: 550,
    efficiency: '80+ Bronze',
    modular: 'No',
    // Storage
    capacity_gb: 1000,
    storage_type: 'SSD',
    interface: 'M.2 PCIe 4.0 X4',
    nvme: true,
    // Casing
    side_panel: 'Tempered Glass',
    max_gpu_length: 330,
    psu_wattage: 0,
    // Cooler
    rpm: '1800 RPM',
    noise_level: '25.6 dB',
    radiator_size: '120 mm',
    // Wireless
    protocol: 'Wi-Fi 6E (802.11ax)',
    wireless_interface: 'PCIe x1',
    color: 'Black'
  };
};

const AdminDashboard = () => {
  const navigate = useNavigate();
  const { user, isAuthenticated, logout } = useAuth();

  const [activeTab, setActiveTab] = useState('components'); // 'components' | 'templates' | 'requests'
  const [activeCategory, setActiveCategory] = useState('cpu');
  const [componentsList, setComponentsList] = useState([]);
  const [templatesList, setTemplatesList] = useState([]);
  const [requestsList, setRequestsList] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [compPage, setCompPage] = useState(1);
  const [compTotalPages, setCompTotalPages] = useState(1);
  const [compTotalItems, setCompTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);

  // Poin 14 (Revisi 3) & Poin 1 (Revisi 4): State Pengaturan Kurs Mata Uang Dinamis (USD -> IDR) dengan proteksi anti-NaN
  const [exchangeRate, setExchangeRate] = useState(() => getUsdToIdr());
  const [exchangeRateInput, setExchangeRateInput] = useState(() => getUsdToIdr().toFixed(2));
  const [savingRate, setSavingRate] = useState(false);
  const [syncingPrices, setSyncingPrices] = useState(false);
  const safeRate = Number(exchangeRate) >= 1000 ? Number(exchangeRate) : (getUsdToIdr() || 17000);

  // Poin 11 (Revisi 3): ID Request User yang sedang ditindaklanjuti menjadi komponen baru
  const [fulfillingRequestId, setFulfillingRequestId] = useState(null);

  // Edit / Add Component Modal State (Poin 13)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [formData, setFormData] = useState(() => getInitialComponentForm('cpu', getUsdToIdr()));

  // Poin 12 (Revisi 3): Edit / Add Template Modal State + Visual Component Catalog
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [tplCatalog, setTplCatalog] = useState({
    cpu: [],
    motherboard: [],
    vga: [],
    ram: [],
    storage: [],
    psu: [],
    cooler: [],
    casing: []
  });
  const [tplSelectedParts, setTplSelectedParts] = useState({
    cpu: null,
    motherboard: null,
    vga: null,
    ram: null,
    storage: null,
    psu: null,
    cooler: null,
    casing: null
  });
  const [tplFormData, setTplFormData] = useState({
    name: '',
    purpose: 'Gaming',
    power_tier: 'Rumah 900 VA',
    total_price: 800,
    total_tdp: 280,
    description: '',
    components_json: '[]'
  });
  const [deleteTplConfirmId, setDeleteTplConfirmId] = useState(null);

  // Delete Component Confirmation Modal
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);

  // Notification Toast
  const [toastMsg, setToastMsg] = useState('');
  const triggerToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  useEffect(() => {
    if (!isAuthenticated) {
      navigate('/admin/login');
    }
  }, [isAuthenticated, navigate]);

  // Sinkronisasi kurs & jumlah request pending saat pertama kali masuk dashboard (Poin 1 Revisi 4: Ekstrak usd_to_idr numerik)
  useEffect(() => {
    let isMounted = true;
    const initDashboardMeta = async () => {
      try {
        const settingsData = await fetchSystemSettings();
        const numericRate = Number(settingsData?.usd_to_idr ?? settingsData) || getUsdToIdr();
        if (isMounted && numericRate >= 1000) {
          setExchangeRate(numericRate);
          setExchangeRateInput(numericRate.toFixed(2));
        }
      } catch (e) {
        // ignore
      }
      try {
        const reqs = await adminGetComponentRequests();
        if (isMounted && Array.isArray(reqs)) {
          setRequestsList(reqs);
        }
      } catch (e) {
        // ignore
      }
    };
    initDashboardMeta();
    return () => { isMounted = false; };
  }, []);

  // Lock body scroll when any modal is open
  useEffect(() => {
    const anyModalOpen = modalOpen || tplModalOpen || Boolean(deleteConfirmId) || Boolean(deleteTplConfirmId);
    document.body.style.overflow = anyModalOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [modalOpen, tplModalOpen, deleteConfirmId, deleteTplConfirmId]);

  // Debounce 300ms untuk pencarian server-side di dashboard Admin
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed === debouncedSearchQuery) return;
    const timer = setTimeout(() => {
      setCompPage(1);
      setDebouncedSearchQuery(trimmed);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, debouncedSearchQuery]);

  // Load components (server-side search + pagination), templates, or requests
  useEffect(() => {
    let isMounted = true;
    const loadData = async () => {
      setLoading(true);
      try {
        if (activeTab === 'components') {
          const data = await adminGetComponents(activeCategory, compPage, debouncedSearchQuery, 50);
          const items = Array.isArray(data) ? data : (data?.items || []);
          if (isMounted) {
            setComponentsList(items);
            setCompTotalPages(Math.max(1, Number(data?.total_pages || 1)));
            setCompTotalItems(Number(data?.total ?? items.length));
          }
        } else if (activeTab === 'templates') {
          const data = await getTemplates();
          if (isMounted) setTemplatesList(data || []);
        } else if (activeTab === 'requests') {
          const data = await adminGetComponentRequests();
          if (isMounted) setRequestsList(Array.isArray(data) ? data : []);
        }
      } catch (err) {
        console.error('Failed to load admin data:', err);
        const status = err?.response?.status;
        if (isMounted && status !== 401 && status !== 403) {
          triggerToast(err?.response?.data?.detail || 'Gagal memuat data dari server.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    loadData();
    return () => { isMounted = false; };
  }, [activeTab, activeCategory, compPage, debouncedSearchQuery]);

  // Poin 12: Muat opsi katalog komponen saat modal Template dibuka pertama kali
  const ensureTemplateCatalogLoaded = async () => {
    if (tplCatalog.cpu.length > 0) return tplCatalog;
    try {
      const [cpu, motherboard, vga, ram, storage, psu, cooler, casing] = await Promise.all([
        getComponents('cpu', 1, '', 'popularity', { page_size: 80 }),
        getComponents('motherboard', 1, '', 'popularity', { page_size: 80 }),
        getComponents('vga', 1, '', 'popularity', { page_size: 80 }),
        getComponents('ram', 1, '', 'popularity', { page_size: 80 }),
        getComponents('storage', 1, '', 'popularity', { page_size: 80 }),
        getComponents('psu', 1, '', 'popularity', { page_size: 80 }),
        getComponents('cooler', 1, '', 'popularity', { page_size: 60 }),
        getComponents('casing', 1, '', 'popularity', { page_size: 60 })
      ]);
      const loaded = {
        cpu: cpu.items || [],
        motherboard: motherboard.items || [],
        vga: vga.items || [],
        ram: ram.items || [],
        storage: storage.items || [],
        psu: psu.items || [],
        cooler: cooler.items || [],
        casing: casing.items || []
      };
      setTplCatalog(loaded);
      return loaded;
    } catch (e) {
      console.error('Failed loading template catalog options:', e);
      return tplCatalog;
    }
  };

  // Poin 14: Simpan Kurs Mata Uang Baru (USD -> IDR hingga 2 desimal)
  const handleSaveExchangeRate = async (e) => {
    e.preventDefault();
    const numericVal = Math.round(Number(exchangeRateInput) * 100) / 100;
    if (Number.isNaN(numericVal) || numericVal < 1000 || numericVal > 100000) {
      triggerToast('Nilai kurs harus berada di antara Rp 1.000,00 hingga Rp 100.000,00');
      return;
    }
    setSavingRate(true);
    try {
      const res = await adminUpdateExchangeRate(numericVal);
      const updatedRate = Number(res?.usd_to_idr || numericVal);
      setUsdToIdr(updatedRate);
      setExchangeRate(updatedRate);
      setExchangeRateInput(updatedRate.toFixed(2));
      triggerToast(`Kurs mata uang berhasil diperbarui menjadi 1 USD = ${formatExchangeRate(updatedRate)}!`);
    } catch (err) {
      console.error(err);
      triggerToast('Gagal memperbarui nilai kurs mata uang.');
    } finally {
      setSavingRate(false);
    }
  };

  // Sinkronisasi Ulang Harga Pasar Indonesia (Metode 2 + Metode 1)
  const handleSyncMarketPrices = async () => {
    const ok = window.confirm(
      `Kalibrasi ulang harga komponen di basis data ke acuan pasar Indonesia menggunakan kurs aktif 1 USD = ${formatExchangeRate(safeRate)}?\n\nCatatan: Perubahan harga manual sebelumnya pada komponen kurasi/outlier akan diselaraskan ulang.`
    );
    if (!ok) return;

    setSyncingPrices(true);
    try {
      const res = await adminSyncMarketPrices();
      triggerToast(res?.message || 'Sinkronisasi harga pasar Indonesia selesai!');
      if (activeTab === 'components') {
        const data = await adminGetComponents(activeCategory, compPage, debouncedSearchQuery, 50);
        const items = Array.isArray(data) ? data : (data?.items || []);
        setComponentsList(items);
        setCompTotalPages(Math.max(1, Number(data?.total_pages || 1)));
        setCompTotalItems(Number(data?.total ?? items.length));
      } else if (activeTab === 'templates') {
        const data = await getTemplates();
        setTemplatesList(data || []);
      }
    } catch (err) {
      console.error(err);
      triggerToast('Gagal menyinkronkan harga pasar Indonesia.');
    } finally {
      setSyncingPrices(false);
    }
  };

  // Poin 13: Buka Modal Tambah Komponen
  const handleOpenAddModal = () => {
    setEditingItem(null);
    setFulfillingRequestId(null);
    setFormData(getInitialComponentForm(activeCategory, safeRate));
    setModalOpen(true);
  };

  // Poin 11: Terima Request Komponen dari User & Buka Modal Tambah Komponen Terisi Otomatis
  const handleAcceptRequestAndOpenModal = (reqItem) => {
    const targetCat = CATEGORIES.some(c => c.id === reqItem.category) ? reqItem.category : 'cpu';
    setActiveCategory(targetCat);
    setActiveTab('components');
    setEditingItem(null);
    setFulfillingRequestId(reqItem.id);

    const baseForm = getInitialComponentForm(targetCat, safeRate);
    const estIdr = Number(reqItem.estimated_price_idr || 0);
    const estUsd = estIdr > 0 ? Number((estIdr / safeRate).toFixed(2)) : baseForm.price;

    setFormData({
      ...baseForm,
      name: reqItem.component_name || '',
      brand: reqItem.brand || (reqItem.component_name ? reqItem.component_name.split(' ')[0] : ''),
      price: estUsd,
      price_idr: estIdr > 0 ? Math.round(estIdr) : Math.round(estUsd * safeRate)
    });
    setModalOpen(true);
  };

  const handleUpdateRequestStatus = async (reqId, status) => {
    try {
      const updated = await adminUpdateComponentRequestStatus(reqId, status);
      setRequestsList(prev => prev.map(r => r.id === reqId ? updated : r));
      triggerToast(`Status permintaan komponen diperbarui menjadi "${status}".`);
    } catch (err) {
      console.error(err);
      triggerToast('Gagal memperbarui status permintaan.');
    }
  };

  const handleDeleteRequest = async (reqId) => {
    try {
      await adminDeleteComponentRequest(reqId);
      setRequestsList(prev => prev.filter(r => r.id !== reqId));
      triggerToast('Permintaan komponen berhasil dihapus.');
    } catch (err) {
      console.error(err);
      triggerToast('Gagal menghapus permintaan.');
    }
  };

  // Poin 13: Buka Modal Edit Komponen dengan seluruh field spesifik kategori
  const handleOpenEditModal = (item) => {
    setEditingItem(item);
    setFulfillingRequestId(null);
    const priceUsd = Number(item.price || 0);
    const priceIdr = item.price_idr || Math.round(priceUsd * safeRate);

    setFormData({
      ...getInitialComponentForm(activeCategory, safeRate),
      name: item.name || '',
      brand: item.brand || '',
      price: priceUsd,
      price_idr: priceIdr,
      socket: item.socket || '',
      cores: item.core_count || item.cores || 6,
      core_clock: item.core_clock ?? '',
      boost_clock: item.boost_clock ?? '',
      tdp: item.tdp || item.tdp_rating || 0,
      has_igpu: item.has_igpu !== undefined ? Boolean(item.has_igpu) : Boolean(item.igpu),
      microarchitecture: item.microarchitecture || '',
      ram_type: item.ddr_type || item.ram_type || item.speed_type || 'DDR4',
      form_factor: item.form_factor || item.type || 'ATX',
      max_memory: item.max_memory || 128,
      memory_slots: item.memory_slots || 4,
      has_wifi: Boolean(item.has_wifi ?? item.wifi),
      chipset: item.chipset || '',
      vram: item.vram || (item.memory ? `${item.memory} GB` : '8 GB'),
      length: item.length_mm || item.length || 240,
      speed_mhz: item.speed_mhz || 3200,
      total_gb: item.total_gb || parseInt(String(item.capacity || '16').replace(/[^0-9]/g, ''), 10) || 16,
      module_count: item.module_count || 2,
      module_gb: item.module_gb || 8,
      cas_latency: item.cas_latency || 16,
      psu_type: item.type || 'ATX',
      wattage: item.wattage || 550,
      efficiency: item.efficiency || '80+ Bronze',
      modular: item.modular || 'No',
      capacity_gb: parseInt(String(item.capacity || '1000').replace(/[^0-9]/g, ''), 10) || 1000,
      storage_type: item.raw_storage_type || (String(item.type || '').includes('HDD') ? 'HDD' : 'SSD'),
      interface: item.interface || 'M.2 PCIe 4.0 X4',
      nvme: item.nvme !== undefined ? Boolean(item.nvme) : true,
      side_panel: item.side_panel || 'Tempered Glass',
      max_gpu_length: item.max_gpu_length || 330,
      psu_wattage: item.psu_wattage || 0,
      rpm: item.rpm || '1800 RPM',
      noise_level: item.noise_level || '25.6 dB',
      radiator_size: item.radiator_size || '120 mm',
      protocol: item.protocol || 'Wi-Fi 6 (802.11ax)',
      wireless_interface: item.interface || 'PCIe x1',
      color: item.color || 'Black'
    });
    setModalOpen(true);
  };

  // Poin 13: Simpan Komponen dengan pemetaan lengkap ke Backend
  const handleSaveComponent = async (e) => {
    e.preventDefault();
    if (!formData.name) return;

    const parseNumeric = (val) => {
      const m = String(val ?? '').match(/(\d+(?:\.\d+)?)/);
      return m ? Number(m[1]) : null;
    };

    const payload = {
      name: formData.name,
      brand: formData.brand,
      price: Number(formData.price || 0),
      color: formData.color || 'Black'
    };

    if (activeCategory === 'cpu') {
      payload.socket = formData.socket || 'AM5';
      payload.core_count = Number(formData.cores || 6);
      payload.core_clock = formData.core_clock !== '' ? Number(formData.core_clock) : 3.5;
      payload.boost_clock = formData.boost_clock !== '' ? Number(formData.boost_clock) : 4.6;
      payload.tdp = Number(formData.tdp || 65);
      payload.has_igpu = Boolean(formData.has_igpu);
      payload.microarchitecture = formData.microarchitecture || '';
    } else if (activeCategory === 'motherboard') {
      payload.socket = formData.socket || 'AM5';
      payload.ddr_type = formData.ram_type || 'DDR5';
      payload.form_factor = formData.form_factor || 'Micro ATX';
      payload.max_memory = Number(formData.max_memory || 128);
      payload.memory_slots = Number(formData.memory_slots || 4);
      payload.has_wifi = Boolean(formData.has_wifi);
    } else if (activeCategory === 'vga') {
      payload.chipset = formData.chipset || formData.name;
      payload.memory = parseNumeric(formData.vram) || 8;
      payload.tdp = Number(formData.tdp || 130);
      payload.core_clock = formData.core_clock !== '' ? Number(formData.core_clock) : null;
      payload.boost_clock = formData.boost_clock !== '' ? Number(formData.boost_clock) : null;
      payload.length = Number(formData.length || 240);
    } else if (activeCategory === 'ram') {
      payload.speed_type = formData.ram_type || 'DDR5';
      payload.speed_mhz = Number(formData.speed_mhz || 6000);
      payload.total_gb = Number(formData.total_gb || 16);
      payload.module_count = Number(formData.module_count || 2);
      payload.module_gb = Number(formData.module_gb || Math.max(4, Math.round(Number(formData.total_gb || 16) / Number(formData.module_count || 2))));
      payload.cas_latency = Number(formData.cas_latency || 30);
    } else if (activeCategory === 'psu') {
      payload.type = formData.psu_type || 'ATX';
      payload.wattage = Number(formData.wattage || 550);
      payload.efficiency = formData.efficiency || '80+ Bronze';
      payload.modular = formData.modular || 'No';
    } else if (activeCategory === 'storage') {
      payload.capacity = Number(formData.capacity_gb || 1000);
      payload.storage_type = formData.storage_type || 'SSD';
      payload.form_factor = formData.form_factor || 'M.2-2280';
      payload.interface = formData.interface || 'M.2 PCIe 4.0 X4';
      payload.nvme = Boolean(formData.nvme);
    } else if (activeCategory === 'casing') {
      payload.form_factor = formData.form_factor || 'ATX Mid Tower';
      payload.side_panel = formData.side_panel || 'Tempered Glass';
      payload.max_gpu_length = Number(formData.max_gpu_length || 330);
      payload.psu_wattage = Number(formData.psu_wattage || 0);
    } else if (activeCategory === 'cooler') {
      payload.tdp_rating = Number(formData.tdp || 180);
      payload.rpm = formData.rpm || '1800 RPM';
      payload.noise_level = formData.noise_level || '25.6 dB';
      payload.radiator_size = formData.radiator_size || '120 mm';
    } else if (activeCategory === 'wireless') {
      payload.protocol = formData.protocol || 'Wi-Fi 6 (802.11ax)';
      payload.interface = formData.wireless_interface || 'PCIe x1';
    }

    try {
      if (editingItem) {
        const updated = await adminUpdateComponent(activeCategory, editingItem.id, payload);
        setComponentsList(prev => 
          prev.map(c => c.id === editingItem.id ? (updated || { ...c, ...payload }) : c)
        );
        triggerToast(`Komponen "${formData.name}" berhasil diperbarui!`);
      } else {
        const created = await adminAddComponent(activeCategory, payload);
        setComponentsList(prev => [created, ...prev]);
        setCompTotalItems(prev => prev + 1);
        if (fulfillingRequestId) {
          try {
            const updatedReq = await adminUpdateComponentRequestStatus(fulfillingRequestId, 'added');
            setRequestsList(prev => prev.map(r => r.id === fulfillingRequestId ? updatedReq : r));
          } catch (e) {
            // ignore
          }
          setFulfillingRequestId(null);
        }
        triggerToast(`Komponen baru "${formData.name}" berhasil ditambahkan ke database!`);
      }
      setModalOpen(false);
    } catch (err) {
      console.error(err);
      triggerToast(err?.response?.data?.detail || 'Gagal menyimpan komponen.');
    }
  };

  const handleDeleteComponent = async (id) => {
    try {
      await adminDeleteComponent(activeCategory, id);
      setComponentsList(prev => prev.filter(c => c.id !== id));
      setCompTotalItems(prev => Math.max(0, prev - 1));
      setDeleteConfirmId(null);
      triggerToast('Komponen berhasil dihapus dari database.');
    } catch (err) {
      console.error(err);
      triggerToast(err?.response?.data?.detail || 'Gagal menghapus komponen.');
    }
  };

  // Poin 12: Kalkulasi Otomatis Total Harga, Total TDP, dan JSON Array ketika komponen Template dipilih
  const syncTemplateFromSelectedParts = (partsMap) => {
    const arr = [];
    let sumPrice = 0;
    let cpuTdp = 65;
    let vgaTdp = 0;

    for (const slot of TEMPLATE_SLOTS) {
      const part = partsMap[slot.key];
      if (!part) continue;
      const pUsd = Number(part.price || 0);
      const pTdp = Number(part.tdp || slot.defaultTdp || 0);
      sumPrice += pUsd;
      if (slot.key === 'cpu') cpuTdp = pTdp || 65;
      if (slot.key === 'vga') vgaTdp = pTdp || 115;
      arr.push({
        type: slot.typeLabel,
        id: part.id,
        name: part.name,
        price: Number(pUsd.toFixed(2)),
        tdp: pTdp
      });
    }

    const totalPriceUsd = Number(sumPrice.toFixed(2));
    const totalTdpWatt = arr.length > 0 ? (cpuTdp + vgaTdp + 50) : 250;

    // Rekomendasi tier daya otomatis berdasarkan beban puncak (+25%)
    const peakW = Math.round(totalTdpWatt * 1.25);
    const suggestedTier =
      peakW <= 200
        ? 'Rumah 450 VA'
        : peakW <= 420
        ? 'Rumah 900 VA'
        : peakW <= 680
        ? 'Rumah 1300 VA'
        : 'Rumah 2200 VA+';

    setTplFormData((prev) => ({
      ...prev,
      total_price: totalPriceUsd || prev.total_price,
      total_tdp: totalTdpWatt,
      power_tier: prev.power_tier || suggestedTier,
      components_json: JSON.stringify(arr)
    }));
  };

  const handleSelectTemplateSlot = (slotKey, selectedPartOrId, catalogSource = tplCatalog) => {
    let found = null;
    if (selectedPartOrId && typeof selectedPartOrId === 'object') {
      found = selectedPartOrId;
    } else if (selectedPartOrId) {
      const list = catalogSource[slotKey] || [];
      found = list.find(item => String(item.id) === String(selectedPartOrId) || item.name === selectedPartOrId) || null;
    }
    setTplSelectedParts((prev) => {
      const next = { ...prev, [slotKey]: found };
      syncTemplateFromSelectedParts(next);
      return next;
    });
  };

  // Poin 12: Buka Modal Tambah Template dengan Pemilih Komponen Visual
  const handleOpenAddTemplate = async () => {
    setEditingTemplate(null);
    const loaded = await ensureTemplateCatalogLoaded();
    const initialParts = {
      cpu: loaded.cpu[0] || null,
      motherboard: loaded.motherboard[0] || null,
      vga: loaded.vga[0] || null,
      ram: loaded.ram[0] || null,
      storage: loaded.storage[0] || null,
      psu: loaded.psu[0] || null,
      cooler: null,
      casing: loaded.casing[0] || null
    };
    setTplSelectedParts(initialParts);
    setTplFormData({
      name: '',
      purpose: 'Gaming',
      power_tier: 'Rumah 900 VA',
      total_price: 850,
      total_tdp: 280,
      description: '',
      components_json: '[]'
    });
    syncTemplateFromSelectedParts(initialParts);
    setTplModalOpen(true);
  };

  // Poin 12: Buka Modal Edit Template & Petakan Komponen ke Pemilih Visual
  const handleOpenEditTemplate = async (tpl) => {
    setEditingTemplate(tpl);
    const loaded = await ensureTemplateCatalogLoaded();

    let parsedArr = [];
    if (Array.isArray(tpl.components_detail) && tpl.components_detail.length > 0) {
      parsedArr = tpl.components_detail;
    } else if (tpl.components_json) {
      try {
        parsedArr = JSON.parse(tpl.components_json);
      } catch (e) {
        parsedArr = [];
      }
    }

    const mappedParts = {
      cpu: null,
      motherboard: null,
      vga: null,
      ram: null,
      storage: null,
      psu: null,
      cooler: null,
      casing: null
    };

    const typeToKey = {
      cpu: 'cpu',
      processor: 'cpu',
      motherboard: 'motherboard',
      'video card': 'vga',
      vga: 'vga',
      gpu: 'vga',
      ram: 'ram',
      memory: 'ram',
      storage: 'storage',
      ssd: 'storage',
      'power supply': 'psu',
      psu: 'psu',
      'cpu cooler': 'cooler',
      cooler: 'cooler',
      case: 'casing',
      casing: 'casing'
    };

    for (const entry of parsedArr) {
      const normType = String(entry.type || '').toLowerCase().trim();
      const slotKey = typeToKey[normType];
      if (!slotKey) continue;
      const catItems = loaded[slotKey] || [];
      const match = catItems.find(
        c => (entry.id && String(c.id) === String(entry.id)) ||
             (entry.name && c.name.toLowerCase() === String(entry.name).toLowerCase())
      );
      mappedParts[slotKey] = match || {
        id: entry.id || `custom-${slotKey}`,
        name: entry.name || slotKey.toUpperCase(),
        price: Number(entry.price || 0),
        tdp: Number(entry.tdp || 0)
      };
    }

    setTplSelectedParts(mappedParts);

    // Normalisasi label power_tier ke format VA lengkap
    let normTier = tpl.power_tier || 'Rumah 900 VA';
    if (normTier === 'Rumah 450W') normTier = 'Rumah 450 VA';
    if (normTier === 'Rumah 900W') normTier = 'Rumah 900 VA';
    if (normTier === 'Rumah 1300W+') normTier = 'Rumah 1300 VA';

    setTplFormData({
      name: tpl.name || tpl.title || '',
      purpose: tpl.purpose || 'Gaming',
      power_tier: normTier,
      total_price: Number(tpl.total_price || 0),
      total_tdp: Number(tpl.total_tdp ?? tpl.estimated_power ?? 250),
      description: tpl.description || '',
      components_json: JSON.stringify(parsedArr)
    });
    setTplModalOpen(true);
  };

  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    if (!tplFormData.name) return;

    try {
      if (editingTemplate) {
        const updated = await adminUpdateTemplate(editingTemplate.id, tplFormData);
        setTemplatesList(prev => prev.map(t => t.id === editingTemplate.id ? updated : t));
        triggerToast(`Template "${tplFormData.name}" berhasil diperbarui!`);
      } else {
        const created = await adminCreateTemplate(tplFormData);
        setTemplatesList(prev => [created, ...prev]);
        triggerToast(`Template baru "${tplFormData.name}" berhasil ditambahkan!`);
      }
      setTplModalOpen(false);
    } catch (err) {
      console.error(err);
      triggerToast('Gagal menyimpan template rakitan.');
    }
  };

  const handleDeleteTemplate = async (id) => {
    try {
      await adminDeleteTemplate(id);
      setTemplatesList(prev => prev.filter(t => t.id !== id));
      setDeleteTplConfirmId(null);
      triggerToast('Template rakitan berhasil dihapus.');
    } catch (err) {
      console.error(err);
      triggerToast('Gagal menghapus template.');
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/admin/login');
  };

  const pendingRequestsCount = useMemo(
    () => requestsList.filter(r => r.status === 'pending').length,
    [requestsList]
  );

  return (
    <div className="admin-dashboard-page fade-in">
      {/* Top Bar */}
      <header className="dashboard-topbar">
        <div className="topbar-container">
          <div className="dashboard-brand">
            <div className="dash-icon-shield">
              <ShieldCheck size={22} />
            </div>
            <div>
              <span className="dash-brand-title">Dashboard Admin MR-Komputer</span>
              <span className="dash-user-label">Login sebagai: {user?.email || user?.username || 'admin'}</span>
            </div>
          </div>

          <div className="topbar-actions">
            <button className="btn btn-outline btn-dash-logout" onClick={handleLogout}>
              <LogOut size={16} />
              <span>Keluar (Logout)</span>
            </button>
          </div>
        </div>
      </header>

      <div className="dashboard-body">
        {/* Sidebar */}
        <aside className="dashboard-sidebar">
          <div className="sidebar-group-title">Menu Utama</div>
          <button
            className={`sidebar-nav-btn ${activeTab === 'components' ? 'active' : ''}`}
            onClick={() => setActiveTab('components')}
          >
            <Cpu size={18} />
            <span>Manajemen Komponen</span>
          </button>
          <button
            className={`sidebar-nav-btn ${activeTab === 'templates' ? 'active' : ''}`}
            onClick={() => setActiveTab('templates')}
          >
            <LayoutTemplate size={18} />
            <span>Template Rakitan</span>
          </button>
          <button
            className={`sidebar-nav-btn ${activeTab === 'requests' ? 'active' : ''}`}
            onClick={() => setActiveTab('requests')}
          >
            <MessageSquarePlus size={18} />
            <span>Permintaan Komponen</span>
            {pendingRequestsCount > 0 && (
              <span className="sidebar-pending-badge">{pendingRequestsCount}</span>
            )}
          </button>

          {activeTab === 'components' && (
            <>
              <div className="sidebar-group-title" style={{ marginTop: '1.5rem' }}>
                Kategori Hardware
              </div>
              <nav className="sidebar-category-nav">
                {CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  const isCurrent = activeCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      className={`sidebar-cat-btn ${isCurrent ? 'active' : ''}`}
                      onClick={() => {
                        setActiveCategory(cat.id);
                        setCompPage(1);
                        setSearchQuery('');
                        setDebouncedSearchQuery('');
                      }}
                    >
                      <Icon size={16} />
                      <span>{cat.label}</span>
                    </button>
                  );
                })}
              </nav>
            </>
          )}
        </aside>

        {/* Main Content Area */}
        <main className="dashboard-main-content">
          {/* Poin 14 (Revisi 3): Panel Pengaturan Kurs Mata Uang Dinamis (USD -> IDR hingga 2 Desimal) */}
          <div className="exchange-rate-settings-card card">
            <div className="ers-left">
              <div className="ers-icon-box">
                <DollarSign size={20} />
              </div>
              <div>
                <h3 className="ers-title">Pengaturan Kurs Mata Uang (USD ➔ IDR)</h3>
                <p className="ers-sub">
                  Kurs aktif saat ini: <strong>1 USD = {formatExchangeRate(safeRate)}</strong> (Mendukung presisi hingga 2 angka di belakang koma). Perubahan kurs otomatis memperbarui seluruh harga Rupiah di Katalog, Wizard, dan Hasil SPK.
                </p>
              </div>
            </div>

            <form className="ers-form" onSubmit={handleSaveExchangeRate}>
              <div className="ers-input-wrap">
                <span className="ers-prefix">1 USD = Rp</span>
                <input
                  type="number"
                  step="0.01"
                  min="1000"
                  max="100000"
                  required
                  value={exchangeRateInput}
                  onChange={(e) => setExchangeRateInput(e.target.value)}
                  className="ers-number-input"
                />
              </div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={savingRate}>
                <Check size={15} />
                <span>{savingRate ? 'Menyimpan...' : 'Simpan Kurs Baru'}</span>
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={handleSyncMarketPrices}
                disabled={syncingPrices}
                title="Kalibrasi harga komponen database ke harga pasar Indonesia"
              >
                <RefreshCw size={15} className={syncingPrices ? 'spin-icon' : ''} />
                <span>{syncingPrices ? 'Menyinkronkan...' : 'Sinkronkan Harga Pasar ID'}</span>
              </button>
            </form>
          </div>

          {activeTab === 'components' && (
            <div className="dashboard-panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">
                    Kelola {CATEGORIES.find(c => c.id === activeCategory)?.label}
                  </h2>
                  <p className="panel-subtitle">
                    Menampilkan {componentsList.length} dari {compTotalItems.toLocaleString('id-ID')} komponen dalam database (Halaman {compPage} dari {compTotalPages}).
                  </p>
                </div>

                <div className="panel-actions">
                  <div className="panel-search-box">
                    <Search size={16} className="search-icon" />
                    <input
                      type="text"
                      placeholder="Cari komponen di seluruh database..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>

                  <button className="btn btn-primary btn-add-comp" onClick={handleOpenAddModal}>
                    <Plus size={16} />
                    <span>Tambah Komponen</span>
                  </button>
                </div>
              </div>

              {/* Data Table */}
              <div className="table-responsive-wrapper card">
                {loading ? (
                  <div className="table-loading-box">
                    <div className="spinner"></div>
                    <p>Memuat database...</p>
                  </div>
                ) : componentsList.length === 0 ? (
                  <div className="table-empty-box">
                    <p>Tidak ada komponen ditemukan.</p>
                  </div>
                ) : (
                  <table className="admin-data-table">
                    <thead>
                      <tr>
                        <th>Nama Komponen</th>
                        <th>Merek</th>
                        <th>Spesifikasi Utama</th>
                        <th>Daya (TDP)</th>
                        <th>Harga (USD)</th>
                        <th>Harga (IDR)</th>
                        <th className="text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {componentsList.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <strong>{item.name}</strong>
                          </td>
                          <td>
                            <span className="badge badge-primary">{item.brand || 'N/A'}</span>
                          </td>
                          <td>
                            <div className="table-spec-chips">
                              {item.socket && <span>Soket: {item.socket}</span>}
                              {item.cores && <span>{item.cores}C/{item.threads}T</span>}
                              {item.vram && <span>{item.vram}</span>}
                              {item.capacity && <span>{item.capacity}</span>}
                              {item.wattage && <span>{item.wattage}W</span>}
                              {item.efficiency && <span>{item.efficiency}</span>}
                              {item.protocol && <span>{item.protocol}</span>}
                            </div>
                          </td>
                          <td>
                            {item.tdp || item.tdp_rating ? (
                              <span className="text-warning">
                                {item.tdp || item.tdp_rating} Watt
                              </span>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td>
                            <strong>${item.price || 0}</strong>
                          </td>
                          <td>
                            <span className="text-secondary">
                              {formatRupiah((item.price || 0) * safeRate)}
                            </span>
                          </td>
                          <td>
                            <div className="table-action-btns">
                              <button
                                className="btn-table-action btn-edit"
                                onClick={() => handleOpenEditModal(item)}
                                title="Edit Komponen"
                              >
                                <Edit2 size={16} />
                              </button>
                              <button
                                className="btn-table-action btn-delete"
                                onClick={() => setDeleteConfirmId(item.id)}
                                title="Hapus Komponen"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {!loading && compTotalPages > 1 && (
                <div className="admin-pagination-bar">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={compPage <= 1}
                    onClick={() => setCompPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft size={15} />
                    <span>Sebelumnya</span>
                  </button>

                  <span className="admin-pagination-info">
                    Halaman <strong>{compPage}</strong> dari <strong>{compTotalPages}</strong>
                    {' '}({compTotalItems.toLocaleString('id-ID')} total item)
                  </span>

                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={compPage >= compTotalPages}
                    onClick={() => setCompPage((p) => Math.min(compTotalPages, p + 1))}
                  >
                    <span>Selanjutnya</span>
                    <ChevronRight size={15} />
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'templates' && (
            /* Templates Management View (Poin 12: Visual Builder & Full CRUD) */
            <div className="dashboard-panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Manajemen Template Rekomendasi</h2>
                  <p className="panel-subtitle">
                    Kelola daftar template racikan resmi yang tampil di halaman rekomendasi cepat.
                  </p>
                </div>

                <div className="panel-actions">
                  <button className="btn btn-primary btn-add-comp" onClick={handleOpenAddTemplate}>
                    <Plus size={16} />
                    <span>Tambah Template</span>
                  </button>
                </div>
              </div>

              <div className="templates-admin-grid">
                {templatesList.map((tpl) => (
                  <div key={tpl.id} className="admin-tpl-card card">
                    <div className="admin-tpl-header">
                      <span className="badge badge-primary">{tpl.purpose}</span>
                      <span className="badge badge-warning">{tpl.power_tier}</span>
                    </div>
                    <h3 className="admin-tpl-name">{tpl.title || tpl.name}</h3>
                    <p className="admin-tpl-desc">{tpl.description}</p>
                    <div className="admin-tpl-meta">
                      <span>Harga: <strong>{formatRupiah((tpl.total_price || 0) * safeRate)} (${tpl.total_price})</strong></span>
                      <span>Daya: <strong>{tpl.estimated_power ?? tpl.total_tdp}W</strong></span>
                    </div>
                    <div className="table-action-btns" style={{ marginTop: '1rem', justifyContent: 'flex-end' }}>
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() => handleOpenEditTemplate(tpl)}
                        title="Edit Template"
                      >
                        <Edit2 size={14} /> <span>Edit</span>
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        onClick={() => setDeleteTplConfirmId(tpl.id)}
                        title="Hapus Template"
                      >
                        <Trash2 size={14} /> <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'requests' && (
            /* Poin 11 (Revisi 3): Panel Permintaan Komponen Baru dari User */
            <div className="dashboard-panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Permintaan Penambahan Komponen (Feedback User)</h2>
                  <p className="panel-subtitle">
                    Daftar usulan komponen baru yang dikirim pengguna dari halaman Katalog maupun Langkah 3 PC Builder.
                  </p>
                </div>
              </div>

              <div className="table-responsive-wrapper card">
                {loading ? (
                  <div className="table-loading-box">
                    <div className="spinner"></div>
                    <p>Memuat daftar permintaan komponen...</p>
                  </div>
                ) : requestsList.length === 0 ? (
                  <div className="table-empty-box">
                    <p>Belum ada permintaan penambahan komponen dari pengguna.</p>
                  </div>
                ) : (
                  <table className="admin-data-table">
                    <thead>
                      <tr>
                        <th>Kategori</th>
                        <th>Nama Komponen & Merek</th>
                        <th>Estimasi Harga Pasar</th>
                        <th>Catatan / Link Referensi</th>
                        <th>Status</th>
                        <th className="text-right">Tindakan Admin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {requestsList.map((req) => {
                        const catLabel = CATEGORIES.find(c => c.id === req.category)?.label || req.category?.toUpperCase();
                        return (
                          <tr key={req.id}>
                            <td>
                              <span className="badge badge-primary">{catLabel}</span>
                            </td>
                            <td>
                              <strong>{req.component_name}</strong>
                              {req.brand && (
                                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                                  Merek: {req.brand}
                                </div>
                              )}
                            </td>
                            <td>
                              {req.estimated_price_idr ? (
                                <span className="text-secondary">{formatRupiah(req.estimated_price_idr)}</span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)' }}>-</span>
                              )}
                            </td>
                            <td style={{ maxWidth: '280px' }}>
                              {req.notes && (
                                <p style={{ fontSize: '0.8rem', margin: '0 0 0.25rem', color: '#cbd5e1' }}>
                                  {req.notes}
                                </p>
                              )}
                              {req.reference_url && (
                                <a
                                  href={req.reference_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: '#818cf8' }}
                                >
                                  <ExternalLink size={12} /> Lihat Link Referensi
                                </a>
                              )}
                              {!req.notes && !req.reference_url && '-'}
                            </td>
                            <td>
                              <span
                                className={`badge ${
                                  req.status === 'added'
                                    ? 'badge-success'
                                    : req.status === 'rejected'
                                    ? 'badge-danger'
                                    : 'badge-warning'
                                }`}
                              >
                                {req.status === 'added'
                                  ? 'Sudah Ditambahkan'
                                  : req.status === 'rejected'
                                  ? 'Ditolak'
                                  : 'Menunggu (Pending)'}
                              </span>
                            </td>
                            <td>
                              <div className="table-action-btns" style={{ justifyContent: 'flex-end' }}>
                                {req.status !== 'added' && (
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => handleAcceptRequestAndOpenModal(req)}
                                    title="Buka form tambah komponen dengan data ini"
                                  >
                                    <Plus size={14} />
                                    <span>Terima & Tambahkan</span>
                                  </button>
                                )}
                                {req.status === 'pending' && (
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    onClick={() => handleUpdateRequestStatus(req.id, 'rejected')}
                                  >
                                    Tolak
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn-table-action btn-delete"
                                  onClick={() => handleDeleteRequest(req.id)}
                                  title="Hapus Permintaan"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Poin 13 (Revisi 3): ADD / EDIT COMPONENT MODAL DENGAN SPESIFIKASI LENGKAP 9 KATEGORI */}
      {modalOpen && ReactDOM.createPortal(
        <div className="admin-modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="admin-modal-dialog admin-modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>
                  {editingItem ? 'Edit Spesifikasi Komponen' : 'Tambah Komponen Baru'} — {CATEGORIES.find(c => c.id === activeCategory)?.label}
                </h3>
                {fulfillingRequestId && (
                  <span style={{ fontSize: '0.78rem', color: '#34d399' }}>
                    Menindaklanjuti permintaan komponen dari pengguna (Status akan otomatis berubah menjadi "Sudah Ditambahkan" setelah disimpan)
                  </span>
                )}
              </div>
              <button 
                className="btn-icon-close" 
                onClick={() => setModalOpen(false)}
                aria-label="Tutup"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveComponent} className="modal-form-body">
              {/* Baris Umum: Nama, Brand, Harga IDR & USD Tersinkronisasi */}
              <div className="form-row">
                <div className="modal-input-group">
                  <label>Nama Lengkap Komponen *</label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Contoh: AMD Ryzen 5 7600 / ASUS Dual RTX 4060 OC"
                  />
                </div>
                <div className="modal-input-group">
                  <label>Merek / Pabrikan (Brand) *</label>
                  <input
                    type="text"
                    required
                    value={formData.brand}
                    onChange={(e) => setFormData(prev => ({ ...prev, brand: e.target.value }))}
                    placeholder="Contoh: AMD / Intel / ASUS / MSI / Corsair"
                  />
                </div>
              </div>

              <div className="form-row">
                <div className="modal-input-group">
                  <label>Harga Ritel Pasar (Rupiah / IDR) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="any"
                    value={formData.price_idr ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        setFormData(prev => ({ ...prev, price_idr: '', price: '' }));
                        return;
                      }
                      const valIdr = Number(raw);
                      if (!Number.isNaN(valIdr)) {
                        setFormData(prev => ({ 
                          ...prev, 
                          price_idr: valIdr,
                          price: Number((valIdr / safeRate).toFixed(2))
                        }));
                      }
                    }}
                  />
                </div>
                <div className="modal-input-group">
                  <label>Harga Basis (USD • Kurs {formatExchangeRate(safeRate)}) *</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="0.01"
                    value={formData.price ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        setFormData(prev => ({ ...prev, price: '', price_idr: '' }));
                        return;
                      }
                      const valUsd = Number(raw);
                      if (!Number.isNaN(valUsd)) {
                        setFormData(prev => ({ 
                          ...prev, 
                          price: valUsd,
                          price_idr: Math.round(valUsd * safeRate)
                        }));
                      }
                    }}
                  />
                </div>
              </div>

              {/* SPESIFIKASI KHUSUS KATEGORI 1: PROCESSOR (CPU) */}
              {activeCategory === 'cpu' && (
                <>
                  <div className="form-row">
                    <div className="modal-input-group">
                      <label>Soket CPU *</label>
                      <select
                        value={formData.socket}
                        onChange={(e) => setFormData(prev => ({ ...prev, socket: e.target.value }))}
                      >
                        <option value="AM5">AM5 (AMD Ryzen 7000/8000/9000)</option>
                        <option value="AM4">AM4 (AMD Ryzen 3000/4000/5000)</option>
                        <option value="LGA1700">LGA1700 (Intel Core Gen 12/13/14)</option>
                        <option value="LGA1851">LGA1851 (Intel Core Ultra Series 2)</option>
                        <option value="LGA1200">LGA1200 (Intel Core Gen 10/11)</option>
                        <option value="LGA1151">LGA1151 (Intel Core Gen 6/7/8/9)</option>
                        <option value="LGA1150">LGA1150 (Intel Core Gen 4/5)</option>
                        <option value="LGA1155">LGA1155 (Intel Core Gen 2/3)</option>
                        <option value="LGA1156">LGA1156 (Intel Core Gen 1)</option>
                        <option value="LGA775">LGA775 (Intel Core 2 Duo/Quad)</option>
                        <option value="FM2+">FM2+ (AMD A-Series / Athlon X4)</option>
                        <option value="AM3+">AM3+ (AMD FX / Phenom II)</option>
                      </select>
                    </div>
                    <div className="modal-input-group">
                      <label>Jumlah Core Fisik *</label>
                      <input
                        type="number"
                        min={2}
                        max={64}
                        value={formData.cores}
                        onChange={(e) => setFormData(prev => ({ ...prev, cores: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>TDP / Konsumsi Daya (Watt) *</label>
                      <input
                        type="number"
                        min={15}
                        max={300}
                        value={formData.tdp}
                        onChange={(e) => setFormData(prev => ({ ...prev, tdp: Number(e.target.value) }))}
                      />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="modal-input-group">
                      <label>Base Clock (GHz)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={formData.core_clock}
                        onChange={(e) => setFormData(prev => ({ ...prev, core_clock: e.target.value }))}
                        placeholder="3.8"
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>Boost Clock (GHz)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={formData.boost_clock}
                        onChange={(e) => setFormData(prev => ({ ...prev, boost_clock: e.target.value }))}
                        placeholder="5.1"
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>Grafis Terintegrasi (iGPU) *</label>
                      <select
                        value={formData.has_igpu ? 'yes' : 'no'}
                        onChange={(e) => setFormData(prev => ({ ...prev, has_igpu: e.target.value === 'yes' }))}
                      >
                        <option value="yes">Ya — Memiliki iGPU Bawaan (Bisa Tampil Tanpa VGA)</option>
                        <option value="no">Tidak — Tanpa iGPU (Seri F / Wajib VGA Diskrit)</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              {/* SPESIFIKASI KHUSUS KATEGORI 2: MOTHERBOARD */}
              {activeCategory === 'motherboard' && (
                <>
                  <div className="form-row">
                    <div className="modal-input-group">
                      <label>Soket CPU *</label>
                      <select
                        value={formData.socket}
                        onChange={(e) => setFormData(prev => ({ ...prev, socket: e.target.value }))}
                      >
                        <option value="AM5">AM5</option>
                        <option value="AM4">AM4</option>
                        <option value="LGA1700">LGA1700</option>
                        <option value="LGA1851">LGA1851</option>
                        <option value="LGA1200">LGA1200</option>
                        <option value="LGA1151">LGA1151 (Gen 6/7/8/9)</option>
                        <option value="LGA1150">LGA1150 (Gen 4/5)</option>
                        <option value="LGA1155">LGA1155 (Gen 2/3)</option>
                        <option value="LGA1156">LGA1156 (Gen 1)</option>
                        <option value="LGA775">LGA775 (Core 2)</option>
                        <option value="FM2+">FM2+ (AMD A-Series / Athlon X4)</option>
                        <option value="AM3+">AM3+ (AMD FX / Phenom II)</option>
                      </select>
                    </div>
                    <div className="modal-input-group">
                      <label>Generasi Memori DDR *</label>
                      <select
                        value={formData.ram_type}
                        onChange={(e) => setFormData(prev => ({ ...prev, ram_type: e.target.value }))}
                      >
                        <option value="DDR5">DDR5</option>
                        <option value="DDR4">DDR4</option>
                        <option value="DDR3">DDR3</option>
                      </select>
                    </div>
                    <div className="modal-input-group">
                      <label>Ukuran Form Factor *</label>
                      <select
                        value={formData.form_factor}
                        onChange={(e) => setFormData(prev => ({ ...prev, form_factor: e.target.value }))}
                      >
                        <option value="ATX">ATX</option>
                        <option value="Micro ATX">Micro ATX (mATX)</option>
                        <option value="Mini ITX">Mini ITX</option>
                      </select>
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="modal-input-group">
                      <label>Jumlah Slot RAM</label>
                      <input
                        type="number"
                        min={2}
                        max={8}
                        value={formData.memory_slots}
                        onChange={(e) => setFormData(prev => ({ ...prev, memory_slots: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>Kapasitas RAM Maksimal (GB)</label>
                      <input
                        type="number"
                        min={8}
                        max={512}
                        value={formData.max_memory}
                        onChange={(e) => setFormData(prev => ({ ...prev, max_memory: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>Modul Wi-Fi & Bluetooth Bawaan</label>
                      <select
                        value={formData.has_wifi ? 'yes' : 'no'}
                        onChange={(e) => setFormData(prev => ({ ...prev, has_wifi: e.target.value === 'yes' }))}
                      >
                        <option value="no">Tidak Ada Wi-Fi Bawaan (LAN Saja)</option>
                        <option value="yes">Ya — Dilengkapi Wi-Fi Onboard</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              {/* SPESIFIKASI KHUSUS KATEGORI 3: KARTU GRAFIS (VGA / GPU) */}
              {activeCategory === 'vga' && (
                <>
                  <div className="form-row">
                    <div className="modal-input-group">
                      <label>Chipset GPU *</label>
                      <input
                        type="text"
                        required
                        value={formData.chipset}
                        onChange={(e) => setFormData(prev => ({ ...prev, chipset: e.target.value }))}
                        placeholder="Contoh: GeForce RTX 4060 / Radeon RX 7600"
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>Kapasitas VRAM (GB) *</label>
                      <input
                        type="text"
                        required
                        value={formData.vram}
                        onChange={(e) => setFormData(prev => ({ ...prev, vram: e.target.value }))}
                        placeholder="Contoh: 8 GB / 12 GB / 16 GB"
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>TDP / Konsumsi Daya (Watt) *</label>
                      <input
                        type="number"
                        min={30}
                        max={600}
                        value={formData.tdp}
                        onChange={(e) => setFormData(prev => ({ ...prev, tdp: Number(e.target.value) }))}
                      />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="modal-input-group">
                      <label>Panjang Fisik Kartu (mm) *</label>
                      <input
                        type="number"
                        min={140}
                        max={420}
                        value={formData.length}
                        onChange={(e) => setFormData(prev => ({ ...prev, length: Number(e.target.value) }))}
                        placeholder="242"
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>Core Clock (MHz)</label>
                      <input
                        type="number"
                        value={formData.core_clock}
                        onChange={(e) => setFormData(prev => ({ ...prev, core_clock: e.target.value }))}
                        placeholder="1830"
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>Boost Clock (MHz)</label>
                      <input
                        type="number"
                        value={formData.boost_clock}
                        onChange={(e) => setFormData(prev => ({ ...prev, boost_clock: e.target.value }))}
                        placeholder="2460"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* SPESIFIKASI KHUSUS KATEGORI 4: RAM MEMORI */}
              {activeCategory === 'ram' && (
                <>
                  <div className="form-row">
                    <div className="modal-input-group">
                      <label>Generasi DDR *</label>
                      <select
                        value={formData.ram_type}
                        onChange={(e) => setFormData(prev => ({ ...prev, ram_type: e.target.value }))}
                      >
                        <option value="DDR5">DDR5</option>
                        <option value="DDR4">DDR4</option>
                        <option value="DDR3">DDR3</option>
                      </select>
                    </div>
                    <div className="modal-input-group">
                      <label>Kecepatan Frekuensi (MHz) *</label>
                      <input
                        type="number"
                        min={800}
                        max={8400}
                        value={formData.speed_mhz}
                        onChange={(e) => setFormData(prev => ({ ...prev, speed_mhz: Number(e.target.value) }))}
                        placeholder="1600 / 3200 / 6000"
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>Kapasitas Total (GB) *</label>
                      <input
                        type="number"
                        min={2}
                        max={256}
                        value={formData.total_gb}
                        onChange={(e) => {
                          const tot = Number(e.target.value);
                          const cnt = Number(formData.module_count || 2);
                          setFormData(prev => ({
                            ...prev,
                            total_gb: tot,
                            module_gb: Math.max(2, Math.round(tot / cnt))
                          }));
                        }}
                      />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="modal-input-group">
                      <label>Jumlah Keping (Modul)</label>
                      <select
                        value={formData.module_count}
                        onChange={(e) => {
                          const cnt = Number(e.target.value);
                          setFormData(prev => ({
                            ...prev,
                            module_count: cnt,
                            module_gb: Math.max(2, Math.round(Number(prev.total_gb || 16) / cnt))
                          }));
                        }}
                      >
                        <option value={2}>2 Keping (Dual-Channel Kit)</option>
                        <option value={1}>1 Keping (Single Stick)</option>
                        <option value={4}>4 Keping (Quad Kit)</option>
                      </select>
                    </div>
                    <div className="modal-input-group">
                      <label>Kapasitas per Keping (GB)</label>
                      <input
                        type="number"
                        value={formData.module_gb}
                        onChange={(e) => setFormData(prev => ({ ...prev, module_gb: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="modal-input-group">
                      <label>CAS Latency (CL)</label>
                      <input
                        type="number"
                        min={7}
                        max={46}
                        value={formData.cas_latency}
                        onChange={(e) => setFormData(prev => ({ ...prev, cas_latency: Number(e.target.value) }))}
                        placeholder="16 / 30"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* SPESIFIKASI KHUSUS KATEGORI 5: POWER SUPPLY (PSU) */}
              {activeCategory === 'psu' && (
                <div className="form-row">
                  <div className="modal-input-group">
                    <label>Kapasitas Daya Murni (Watt) *</label>
                    <input
                      type="number"
                      min={400}
                      max={1600}
                      step={50}
                      value={formData.wattage}
                      onChange={(e) => setFormData(prev => ({ ...prev, wattage: Number(e.target.value) }))}
                    />
                  </div>
                  <div className="modal-input-group">
                    <label>Sertifikasi Efisiensi 80+ *</label>
                    <select
                      value={formData.efficiency}
                      onChange={(e) => setFormData(prev => ({ ...prev, efficiency: e.target.value }))}
                    >
                      <option value="80+ Bronze">80+ Bronze</option>
                      <option value="80+ Gold">80+ Gold</option>
                      <option value="80+ Platinum">80+ Platinum</option>
                      <option value="80+ Titanium">80+ Titanium</option>
                    </select>
                  </div>
                  <div className="modal-input-group">
                    <label>Tipe Kabel Modular</label>
                    <select
                      value={formData.modular}
                      onChange={(e) => setFormData(prev => ({ ...prev, modular: e.target.value }))}
                    >
                      <option value="No">Non-Modular</option>
                      <option value="Semi">Semi-Modular</option>
                      <option value="Full">Full-Modular</option>
                    </select>
                  </div>
                  <div className="modal-input-group">
                    <label>Ukuran Form Factor PSU</label>
                    <select
                      value={formData.psu_type}
                      onChange={(e) => setFormData(prev => ({ ...prev, psu_type: e.target.value }))}
                    >
                      <option value="ATX">ATX (Standar Desktop)</option>
                      <option value="SFX">SFX (Mini-ITX)</option>
                    </select>
                  </div>
                </div>
              )}

              {/* SPESIFIKASI KHUSUS KATEGORI 6: PENYIMPANAN (STORAGE) */}
              {activeCategory === 'storage' && (
                <div className="form-row">
                  <div className="modal-input-group">
                    <label>Kapasitas Penyimpanan (GB) *</label>
                    <input
                      type="number"
                      min={120}
                      max={16000}
                      value={formData.capacity_gb}
                      onChange={(e) => setFormData(prev => ({ ...prev, capacity_gb: Number(e.target.value) }))}
                      placeholder="500 / 1000 / 2000"
                    />
                  </div>
                  <div className="modal-input-group">
                    <label>Tipe Media *</label>
                    <select
                      value={formData.storage_type}
                      onChange={(e) => setFormData(prev => ({ ...prev, storage_type: e.target.value }))}
                    >
                      <option value="SSD">SSD (Solid State Drive)</option>
                      <option value="HDD">HDD (Hard Disk Drive)</option>
                    </select>
                  </div>
                  <div className="modal-input-group">
                    <label>Form Factor</label>
                    <select
                      value={formData.form_factor}
                      onChange={(e) => setFormData(prev => ({ ...prev, form_factor: e.target.value }))}
                    >
                      <option value="M.2-2280">M.2-2280</option>
                      <option value='2.5"'>2.5" SATA</option>
                      <option value='3.5"'>3.5" Desktop</option>
                    </select>
                  </div>
                  <div className="modal-input-group">
                    <label>Antarmuka (Interface)</label>
                    <select
                      value={formData.interface}
                      onChange={(e) => {
                        const iface = e.target.value;
                        setFormData(prev => ({
                          ...prev,
                          interface: iface,
                          nvme: iface.includes('PCIe')
                        }));
                      }}
                    >
                      <option value="M.2 PCIe 4.0 X4">M.2 PCIe 4.0 X4 (NVMe)</option>
                      <option value="M.2 PCIe 3.0 X4">M.2 PCIe 3.0 X4 (NVMe)</option>
                      <option value="M.2 PCIe 5.0 X4">M.2 PCIe 5.0 X4 (NVMe)</option>
                      <option value="SATA 6.0 Gb/s">SATA 6.0 Gb/s</option>
                    </select>
                  </div>
                </div>
              )}

              {/* SPESIFIKASI KHUSUS KATEGORI 7: CASING PC */}
              {activeCategory === 'casing' && (
                <div className="form-row">
                  <div className="modal-input-group">
                    <label>Tipe / Ukuran Casing *</label>
                    <select
                      value={formData.form_factor}
                      onChange={(e) => setFormData(prev => ({ ...prev, form_factor: e.target.value }))}
                    >
                      <option value="ATX Mid Tower">ATX Mid Tower</option>
                      <option value="MicroATX Mid Tower">MicroATX Mid Tower</option>
                      <option value="MicroATX Mini Tower">MicroATX Mini Tower</option>
                      <option value="Mini ITX Desktop">Mini ITX Desktop</option>
                      <option value="ATX Full Tower">ATX Full Tower</option>
                    </select>
                  </div>
                  <div className="modal-input-group">
                    <label>Panjang Maksimal VGA (mm) *</label>
                    <input
                      type="number"
                      min={200}
                      max={450}
                      value={formData.max_gpu_length}
                      onChange={(e) => setFormData(prev => ({ ...prev, max_gpu_length: Number(e.target.value) }))}
                      placeholder="330"
                    />
                  </div>
                  <div className="modal-input-group">
                    <label>Panel Samping (Side Panel)</label>
                    <select
                      value={formData.side_panel}
                      onChange={(e) => setFormData(prev => ({ ...prev, side_panel: e.target.value }))}
                    >
                      <option value="Tempered Glass">Tempered Glass</option>
                      <option value="Mesh">Mesh Airflow</option>
                      <option value="Solid">Solid Steel</option>
                    </select>
                  </div>
                  <div className="modal-input-group">
                    <label>Warna Casing</label>
                    <input
                      type="text"
                      value={formData.color}
                      onChange={(e) => setFormData(prev => ({ ...prev, color: e.target.value }))}
                      placeholder="Black / White"
                    />
                  </div>
                </div>
              )}

              {/* SPESIFIKASI KHUSUS KATEGORI 8: CPU COOLER */}
              {activeCategory === 'cooler' && (
                <div className="form-row">
                  <div className="modal-input-group">
                    <label>Kapasitas TDP Rating (Watt) *</label>
                    <input
                      type="number"
                      min={65}
                      max={350}
                      value={formData.tdp}
                      onChange={(e) => setFormData(prev => ({ ...prev, tdp: Number(e.target.value) }))}
                    />
                  </div>
                  <div className="modal-input-group">
                    <label>Ukuran Radiator / Tinggi Heatsink</label>
                    <input
                      type="text"
                      value={formData.radiator_size}
                      onChange={(e) => setFormData(prev => ({ ...prev, radiator_size: e.target.value }))}
                      placeholder="120 mm / 240 mm / 360 mm"
                    />
                  </div>
                  <div className="modal-input-group">
                    <label>Kecepatan Kipas (RPM)</label>
                    <input
                      type="text"
                      value={formData.rpm}
                      onChange={(e) => setFormData(prev => ({ ...prev, rpm: e.target.value }))}
                      placeholder="600 - 1800 RPM"
                    />
                  </div>
                  <div className="modal-input-group">
                    <label>Tingkat Kebisingan (Noise dB)</label>
                    <input
                      type="text"
                      value={formData.noise_level}
                      onChange={(e) => setFormData(prev => ({ ...prev, noise_level: e.target.value }))}
                      placeholder="25.6 dB"
                    />
                  </div>
                </div>
              )}

              {/* SPESIFIKASI KHUSUS KATEGORI 9: WIRELESS CARD (WI-FI) */}
              {activeCategory === 'wireless' && (
                <div className="form-row">
                  <div className="modal-input-group">
                    <label>Standar Protokol Wi-Fi *</label>
                    <select
                      value={formData.protocol}
                      onChange={(e) => setFormData(prev => ({ ...prev, protocol: e.target.value }))}
                    >
                      <option value="Wi-Fi 6E (802.11ax)">Wi-Fi 6E (802.11ax)</option>
                      <option value="Wi-Fi 6 (802.11ax)">Wi-Fi 6 (802.11ax)</option>
                      <option value="Wi-Fi 7 (802.11be)">Wi-Fi 7 (802.11be)</option>
                      <option value="Wi-Fi 5 (802.11ac)">Wi-Fi 5 (802.11ac)</option>
                    </select>
                  </div>
                  <div className="modal-input-group">
                    <label>Slot / Antarmuka (Interface) *</label>
                    <select
                      value={formData.wireless_interface}
                      onChange={(e) => setFormData(prev => ({ ...prev, wireless_interface: e.target.value }))}
                    >
                      <option value="PCIe x1">PCIe x1</option>
                      <option value="M.2 PCIe">M.2 PCIe Key-E</option>
                      <option value="USB 3.0">USB 3.0 Adapter</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="modal-footer-actions">
                <button 
                  type="button" 
                  className="btn btn-outline" 
                  onClick={() => setModalOpen(false)}
                >
                  Batal
                </button>
                <button type="submit" className="btn btn-primary">
                  <Check size={16} /> Simpan Komponen
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Poin 12 (Revisi 3): ADD / EDIT TEMPLATE MODAL DENGAN PEMILIH KOMPONEN VISUAL & KALKULASI OTOMATIS */}
      {tplModalOpen && ReactDOM.createPortal(
        <div className="admin-modal-backdrop" onClick={() => setTplModalOpen(false)}>
          <div className="admin-modal-dialog admin-modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>{editingTemplate ? 'Edit Template Rakitan' : 'Tambah Template Rakitan Baru'}</h3>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Pilih komponen dari database di bawah — Total Harga dan Estimasi Daya (Watt) dihitung secara otomatis!
                </span>
              </div>
              <button
                className="btn-icon-close"
                onClick={() => setTplModalOpen(false)}
                aria-label="Tutup"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveTemplate} className="modal-form-body">
              <div className="form-row">
                <div className="modal-input-group">
                  <label>Nama Template *</label>
                  <input
                    type="text"
                    required
                    value={tplFormData.name}
                    onChange={(e) => setTplFormData(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Contoh: PC Gaming 1080p Efisien — Rumah 900 VA"
                  />
                </div>
                <div className="modal-input-group">
                  <label>Kategori Keperluan *</label>
                  <select
                    value={tplFormData.purpose}
                    onChange={(e) => setTplFormData(prev => ({ ...prev, purpose: e.target.value }))}
                  >
                    <option value="Gaming">Gaming</option>
                    <option value="Editing">Editing</option>
                    <option value="Office">Office</option>
                  </select>
                </div>
                <div className="modal-input-group">
                  <label>Tier Daya Listrik Rumah *</label>
                  <select
                    value={tplFormData.power_tier}
                    onChange={(e) => setTplFormData(prev => ({ ...prev, power_tier: e.target.value }))}
                  >
                    <option value="Rumah 450 VA">Rumah 450 VA</option>
                    <option value="Rumah 900 VA">Rumah 900 VA</option>
                    <option value="Rumah 1300 VA">Rumah 1300 VA</option>
                    <option value="Rumah 2200 VA+">Rumah 2200 VA+</option>
                  </select>
                </div>
              </div>

              <div className="modal-input-group">
                <label>Deskripsi Singkat Template *</label>
                <input
                  type="text"
                  required
                  value={tplFormData.description}
                  onChange={(e) => setTplFormData(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="Deskripsi keunggulan kombinasi komponen dan kecocokan daya listrik..."
                />
              </div>

              {/* Pemilih Komponen Visual (Visual Template Component Builder — Poin 5 Revisi 4) */}
              <div className="visual-template-builder-box">
                <div className="vtb-header">
                  <strong>Susunan Komponen Rakitan Template (Pencarian Penuh Database)</strong>
                  <span>Ketik nama part pada setiap slot — otomatis menjumlahkan harga & daya TDP</span>
                </div>

                <div className="vtb-slots-grid">
                  {TEMPLATE_SLOTS.map((slot) => (
                    <TemplateSlotPicker
                      key={slot.key}
                      slot={slot}
                      selectedPart={tplSelectedParts[slot.key]}
                      initialOptions={tplCatalog[slot.key] || []}
                      safeRate={safeRate}
                      onSelectPart={(partObj) => handleSelectTemplateSlot(slot.key, partObj)}
                    />
                  ))}
                </div>

                {/* Ringkasan Kalkulasi Otomatis Harga & Daya */}
                <div className="vtb-auto-summary-bar">
                  <div className="vtb-metric">
                    <span>Total Harga Otomatis (IDR):</span>
                    <strong className="text-emerald">
                      {formatRupiah((tplFormData.total_price || 0) * safeRate)}
                    </strong>
                  </div>
                  <div className="vtb-metric">
                    <span>Total Harga Basis (USD):</span>
                    <strong>${Number(tplFormData.total_price || 0).toFixed(2)} USD</strong>
                  </div>
                  <div className="vtb-metric">
                    <span>Estimasi Daya Sistem (TDP + 50W):</span>
                    <strong className="text-warning">{tplFormData.total_tdp} Watt</strong>
                  </div>
                </div>
              </div>

              <div className="modal-footer-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setTplModalOpen(false)}
                >
                  Batal
                </button>
                <button type="submit" className="btn btn-primary">
                  <Check size={16} /> Simpan Template
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* DELETE COMPONENT CONFIRMATION DIALOG */}
      {deleteConfirmId && ReactDOM.createPortal(
        <div className="admin-modal-backdrop" onClick={() => setDeleteConfirmId(null)}>
          <div className="delete-modal-dialog card" onClick={(e) => e.stopPropagation()}>
            <div className="delete-warning-icon">
              <AlertCircle size={32} />
            </div>
            <h3>Konfirmasi Penghapusan</h3>
            <p>
              Apakah Anda yakin ingin menghapus komponen ini dari database sistem? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="delete-modal-actions">
              <button 
                className="btn btn-outline" 
                onClick={() => setDeleteConfirmId(null)}
              >
                Batal
              </button>
              <button 
                className="btn btn-danger" 
                onClick={() => handleDeleteComponent(deleteConfirmId)}
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* DELETE TEMPLATE CONFIRMATION DIALOG */}
      {deleteTplConfirmId && ReactDOM.createPortal(
        <div className="admin-modal-backdrop" onClick={() => setDeleteTplConfirmId(null)}>
          <div className="delete-modal-dialog card" onClick={(e) => e.stopPropagation()}>
            <div className="delete-warning-icon">
              <AlertCircle size={32} />
            </div>
            <h3>Hapus Template Rakitan?</h3>
            <p>
              Apakah Anda yakin ingin menghapus template ini? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="delete-modal-actions">
              <button
                className="btn btn-outline"
                onClick={() => setDeleteTplConfirmId(null)}
              >
                Batal
              </button>
              <button
                className="btn btn-danger"
                onClick={() => handleDeleteTemplate(deleteTplConfirmId)}
              >
                Ya, Hapus Template
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="app-toast success">
          <CheckCircle2 size={18} />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
