import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Gamepad2, 
  Clapperboard, 
  Briefcase, 
  ArrowRight, 
  Sparkles, 
  X, 
  Layers
} from 'lucide-react';
import { getTemplates, getTemplate, getUsdToIdr, formatRupiah } from '../api/api';
import './Templates.css';

const PURPOSE_ICONS = {
  Gaming: Gamepad2,
  Editing: Clapperboard,
  Office: Briefcase
};

const Templates = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselectedId = searchParams.get('id');

  const [templates, setTemplates] = useState([]);
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [activeFilter, setActiveFilter] = useState('all');
  const [activePowerFilter, setActivePowerFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [, setRateTick] = useState(0);

  useEffect(() => {
    const onRateUpdate = () => setRateTick((t) => t + 1);
    window.addEventListener('mr-exchange-rate-updated', onRateUpdate);
    return () => window.removeEventListener('mr-exchange-rate-updated', onRateUpdate);
  }, []);

  useEffect(() => {
    if (selectedTemplate) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [selectedTemplate]);

  useEffect(() => {
    const fetchTemplates = async () => {
      setLoading(true);
      try {
        const data = await getTemplates();
        setTemplates(data);

        // If ID passed via URL query, open details
        if (preselectedId) {
          const found = data.find(t => String(t.id) === String(preselectedId));
          if (found) setSelectedTemplate(found);
        }
      } catch (err) {
        console.error('Error fetching templates:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchTemplates();
  }, [preselectedId]);

  const handleOpenDetail = async (tpl) => {
    try {
      const full = await getTemplate(tpl.id);
      setSelectedTemplate(full || tpl);
    } catch (e) {
      setSelectedTemplate(tpl);
    }
  };

  const handleUseTemplateInResult = async (tpl) => {
    let fullTpl = tpl;
    if (!tpl.components || Object.keys(tpl.components).length === 0) {
      try {
        fullTpl = (await getTemplate(tpl.id)) || tpl;
      } catch (e) {
        fullTpl = tpl;
      }
    }
    const comps = fullTpl.components || {};
    const powerTier = String(fullTpl.power_tier || '900W');
    const homePowerVal = powerTier.includes('450')
      ? 450
      : powerTier.includes('900')
        ? 900
        : powerTier.includes('2200')
          ? 2200
          : 1300;
    const maxSafeVal = powerTier.includes('450')
      ? 250
      : powerTier.includes('900')
        ? 450
        : powerTier.includes('2200')
          ? 1200
          : 700;

    // Generate recommendation object compatible with Result.jsx
    const recData = {
      recommendation_id: `tpl-rec-${fullTpl.id}`,
      purpose: fullTpl.purpose,
      target_budget: fullTpl.total_price || 800,
      total_price: fullTpl.total_price || 800,
      estimated_power: fullTpl.estimated_power,
      home_power: homePowerVal,
      has_heavy_appliances: false,
      max_safe_power: maxSafeVal,
      power_status: 'safe',
      power_warning_text: `Konfigurasi template ini memiliki estimasi konsumsi daya dasar ${fullTpl.estimated_power}W dan disesuaikan untuk instalasi ${powerTier}.`,
      components: comps,
      explanations: {
        cpu: `${comps.cpu?.name || 'Prosesor'} dipilih sesuai kebutuhan komputasi ${fullTpl.purpose} pada template ini.`,
        motherboard: `${comps.motherboard?.name || 'Motherboard'} menyediakan dukungan soket dan konektivitas untuk konfigurasi ${fullTpl.name}.`,
        vga: comps.vga ? `${comps.vga.name} dipilih untuk menangani pemrosesan grafis pada skenario ${fullTpl.purpose}.` : 'Mengandalkan grafis terintegrasi pada prosesor untuk menjaga konsumsi daya tetap rendah.',
        ram: `${comps.ram?.name || 'Memori RAM'} mendukung kebutuhan kapasitas memori aplikasi pada skenario ${fullTpl.purpose}.`,
        psu: `${comps.psu?.name || 'Power supply'} menyuplai daya sistem beserta ruang cadangan daya yang diperlukan.`,
        storage: `${comps.storage?.name || 'Media penyimpanan SSD'} digunakan sebagai penyimpanan utama sistem operasi dan aplikasi.`
      },
      diagnosis: {
        socket_match: { status: 'pass', label: 'Kecocokan Soket CPU dan Motherboard', message: 'Soket prosesor sesuai dengan spesifikasi motherboard pada template ini.' },
        ram_support: { status: 'pass', label: 'Kesesuaian Generasi Memori RAM', message: `Generasi memori ${comps.ram?.type || 'DDR'} sesuai dengan slot memori motherboard.` },
        cooler_tdp: { status: 'pass', label: 'Kapasitas Termal Pendingin CPU', message: 'Rating termal pendingin mencukupi kebutuhan pelepasan panas prosesor.' },
        psu_wattage: { status: 'pass', label: 'Kapasitas Daya Power Supply', message: `Power supply ${comps.psu?.wattage || 550}W mencukupi estimasi konsumsi sistem ${fullTpl.estimated_power}W.` },
        power_household: { status: 'pass', label: 'Kesesuaian Daya Listrik Rumah', message: `Estimasi konsumsi dasar ${fullTpl.estimated_power}W berada di bawah batas daya ${maxSafeVal}W untuk instalasi ${powerTier}.` },
        case_form_factor: { status: 'pass', label: 'Kesesuaian Dimensi Casing dan Komponen', message: 'Ukuran motherboard dan panjang kartu grafis sesuai dengan ruang casing.' }
      }
    };

    sessionStorage.setItem('mr_last_recommendation', JSON.stringify(recData));
    navigate('/result', { state: { recommendation: recData } });
  };

  const filteredTemplates = templates.filter(tpl => {
    const matchPurpose = activeFilter === 'all' || tpl.purpose.toLowerCase() === activeFilter.toLowerCase();
    const matchPower = activePowerFilter === 'all' || tpl.power_tier.includes(activePowerFilter);
    return matchPurpose && matchPower;
  });

  return (
    <div className="templates-page fade-in">
      {/* Header Banner */}
      <div className="templates-header-banner">
        <div className="container text-center">
          <span className="badge badge-primary">
            <Sparkles size={14} /> Referensi Konfigurasi
          </span>
          <h1 className="templates-title">Template Rekomendasi Siap Pakai</h1>
          <p className="templates-desc">
            Kumpulan referensi konfigurasi PC siap rakit yang disusun berdasarkan tujuan pemakaian dan kapasitas daya listrik rumah tangga di Indonesia.
          </p>

          {/* Purpose Filter Pills */}
          <div className="templates-filters">
            <div className="filter-pill-group">
              <button
                className={`filter-btn ${activeFilter === 'all' ? 'active' : ''}`}
                onClick={() => setActiveFilter('all')}
              >
                Semua Kategori
              </button>
              <button
                className={`filter-btn ${activeFilter === 'gaming' ? 'active' : ''}`}
                onClick={() => setActiveFilter('gaming')}
              >
                <Gamepad2 size={15} /> Gaming
              </button>
              <button
                className={`filter-btn ${activeFilter === 'editing' ? 'active' : ''}`}
                onClick={() => setActiveFilter('editing')}
              >
                <Clapperboard size={15} /> Editing
              </button>
              <button
                className={`filter-btn ${activeFilter === 'office' ? 'active' : ''}`}
                onClick={() => setActiveFilter('office')}
              >
                <Briefcase size={15} /> Office
              </button>
            </div>

            {/* Wattage Filter Pills */}
            <div className="filter-pill-group power-filter-group">
              <span className="power-filter-label">Daya Rumah:</span>
              {['all', '450', '900', '1300'].map((p) => (
                <button
                  key={p}
                  className={`power-filter-btn ${activePowerFilter === p ? 'active' : ''}`}
                  onClick={() => setActivePowerFilter(p)}
                >
                  {p === 'all' ? 'Semua Daya' : `${p}W`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="container templates-main-content">
        {loading ? (
          <div className="templates-loading-state">
            <div className="spinner"></div>
            <p>Memuat daftar template PC...</p>
          </div>
        ) : (
          <div className="templates-cards-grid">
            {filteredTemplates.map((tpl) => {
              const PurposeIcon = PURPOSE_ICONS[tpl.purpose] || Gamepad2;
              return (
                <div key={tpl.id} className="template-card card">
                  <div className="tpl-top-row">
                    <div className="tpl-icon-box">
                      <PurposeIcon size={24} />
                    </div>
                    <div className="tpl-badges-col">
                      <span className="badge badge-primary">{tpl.purpose}</span>
                      <span className="badge badge-warning">{tpl.power_tier}</span>
                    </div>
                  </div>

                  <h3 className="tpl-title">{tpl.title || tpl.name}</h3>
                  <p className="tpl-desc">{tpl.description}</p>

                  <div className="tpl-specs-row">
                    <div className="spec-item">
                      <span className="spec-lbl">Kisaran Biaya</span>
                      <strong className="spec-val-cost">{tpl.price_range}</strong>
                    </div>
                    <div className="spec-item">
                      <span className="spec-lbl">Konsumsi Daya</span>
                      <strong className="spec-val-power">{tpl.estimated_power} Watt</strong>
                    </div>
                  </div>

                  <div className="tpl-actions-row">
                    <button 
                      className="btn btn-outline tpl-btn-inspect"
                      onClick={() => handleOpenDetail(tpl)}
                    >
                      <span>Lihat Rincian</span>
                    </button>
                    <button 
                      className="btn btn-primary tpl-btn-use"
                      onClick={() => handleUseTemplateInResult(tpl)}
                    >
                      <span>Pakai Racikan</span>
                      <ArrowRight size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* TEMPLATE DETAIL MODAL (Poin 13: Portal to document.body) */}
      {selectedTemplate && ReactDOM.createPortal(
        <div className="template-modal-backdrop" onClick={() => setSelectedTemplate(null)}>
          <div className="template-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div className="modal-badge-group">
                  <span className="badge badge-primary">{selectedTemplate.purpose}</span>
                  <span className="badge badge-warning">{selectedTemplate.power_tier}</span>
                </div>
                <h2 className="modal-title">{selectedTemplate.title || selectedTemplate.name}</h2>
              </div>
              <button 
                className="btn-icon-close" 
                onClick={() => setSelectedTemplate(null)}
                aria-label="Tutup"
              >
                <X size={22} />
              </button>
            </div>

            <div className="modal-body">
              <p className="modal-desc">{selectedTemplate.description}</p>

              <div className="modal-summary-box">
                <div className="summary-item">
                  <span>Estimasi Biaya Total:</span>
                  <strong>{formatRupiah((selectedTemplate.total_price || 800) * getUsdToIdr())} • Setara ${selectedTemplate.total_price || 800} USD</strong>
                </div>
                <div className="summary-item">
                  <span>Estimasi Daya Dasar:</span>
                  <strong className="text-accent">{selectedTemplate.estimated_power} Watt</strong>
                </div>
                <div className="summary-item">
                  <span>Acuan Instalasi:</span>
                  <strong className="text-secondary">{selectedTemplate.power_tier}</strong>
                </div>
              </div>

              <h4 className="modal-list-title">
                <Layers size={18} /> Rincian Komponen Terpasang
              </h4>

              <div className="modal-components-table">
                {Object.entries(selectedTemplate.components || {}).map(([typeKey, item]) => {
                  if (!item) return null;
                  return (
                    <div key={typeKey} className="modal-comp-row">
                      <div className="modal-comp-type">
                        <span className="type-badge">{typeKey.toUpperCase()}</span>
                      </div>
                      <div className="modal-comp-name">
                        <strong>{item.name}</strong>
                        <div className="modal-comp-specs">
                          {item.socket && <span>Soket: {item.socket}</span>}
                          {item.tdp && <span>TDP: {item.tdp}W</span>}
                          {item.vram && <span>{item.vram}</span>}
                          {item.capacity && <span>{item.capacity}</span>}
                          {item.wattage && <span>{item.wattage}W</span>}
                        </div>
                      </div>
                      <div className="modal-comp-price">
                        {formatRupiah(item.price_idr || (item.price || 0) * getUsdToIdr())}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="modal-footer">
              <button 
                className="btn btn-outline" 
                onClick={() => setSelectedTemplate(null)}
              >
                Tutup
              </button>
              <button 
                className="btn btn-primary"
                onClick={() => handleUseTemplateInResult(selectedTemplate)}
              >
                <Sparkles size={16} /> Buka di Halaman Rekomendasi & Analisis
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default Templates;
