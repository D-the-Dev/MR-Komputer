import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { 
  ArrowLeft, 
  Cpu, 
  Zap, 
  Box, 
  ShieldCheck, 
  CheckCircle2, 
  Wrench, 
  Info
} from 'lucide-react';
import { getComponentDetail, getUsdToIdr, formatExchangeRate } from '../api/api';
import './ComponentDetail.css';

const TYPE_NAMES = {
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

const ComponentDetail = () => {
  const { type, id } = useParams();
  const navigate = useNavigate();
  const [component, setComponent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [addedToast, setAddedToast] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const fetchDetail = async () => {
      setLoading(true);
      try {
        const data = await getComponentDetail(type, id);
        if (isMounted) {
          setComponent(data);
        }
      } catch (err) {
        console.error('Error fetching component details:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    fetchDetail();
    return () => { isMounted = false; };
  }, [type, id]);

  const handleUseInBuilder = () => {
    // Task 1 (Revisi 6): Simpan komponen kunci ke sessionStorage (isolasi sesi) & arahkan dengan query ?from=catalog
    try {
      const normType = (() => {
        const t = String(type || '').toLowerCase().trim();
        if (t === 'gpu' || t === 'video_card' || t === 'video-card') return 'vga';
        if (t === 'memory') return 'ram';
        if (t === 'power_supply' || t === 'power-supply') return 'psu';
        if (t === 'case') return 'casing';
        if (t === 'cpu_cooler' || t === 'cpu-cooler') return 'cooler';
        return t;
      })();

      const existing = JSON.parse(sessionStorage.getItem('mr_builder_locked') || '{}');
      existing[normType] = component.id;
      sessionStorage.setItem('mr_builder_locked', JSON.stringify(existing));

      const existingMeta = JSON.parse(sessionStorage.getItem('mr_builder_locked_meta') || '{}');
      existingMeta[normType] = {
        id: component.id,
        name: component.name,
        type: normType,
        typeLabel: TYPE_NAMES[normType] || normType.toUpperCase(),
        price: component.price,
        price_idr: component.price_idr
      };
      sessionStorage.setItem('mr_builder_locked_meta', JSON.stringify(existingMeta));

      setAddedToast(true);
      setTimeout(() => {
        navigate('/builder?step=1&from=catalog');
      }, 500);
    } catch (e) {
      console.error(e);
      navigate('/builder?step=1&from=catalog');
    }
  };

  if (loading) {
    return (
      <div className="container detail-loading-container">
        <div className="spinner"></div>
        <p>Memuat spesifikasi komponen...</p>
      </div>
    );
  }

  if (!component) {
    return (
      <div className="container detail-error-container">
        <h2>Komponen Tidak Ditemukan</h2>
        <p>Komponen yang Anda cari tidak tersedia dalam database kami.</p>
        <Link to="/catalog" className="btn btn-primary">
          <ArrowLeft size={16} /> Kembali ke Katalog
        </Link>
      </div>
    );
  }

  return (
    <div className="component-detail-page fade-in">
      <div className="container">
        {/* Breadcrumb */}
        <div className="detail-breadcrumb">
          <Link to="/catalog">Katalog</Link>
          <span>/</span>
          <Link to={`/catalog?category=${type}`}>{TYPE_NAMES[type] || type}</Link>
          <span>/</span>
          <span className="breadcrumb-current">{component.name}</span>
        </div>

        {/* Header Hero */}
        <div className="detail-hero-card">
          <div className="detail-hero-content">
            <div className="detail-badges">
              <span className="badge badge-primary">{TYPE_NAMES[type] || type}</span>
              {component.brand && <span className="badge badge-warning">{component.brand}</span>}
              {component.tdp && <span className="badge badge-success">TDP {component.tdp}W</span>}
            </div>

            <h1 className="detail-title">{component.name}</h1>

            <p className="detail-subtitle">
              Spesifikasi resmi dan parameter kompatibilitas untuk perakitan sistem komputer berkinerja stabil.
            </p>

            <div className="detail-pricing-box">
              <div>
                <span className="price-label">Estimasi Harga Ritel</span>
                <div className="price-primary">
                  Rp {Number(component.price_idr || Math.round((component.price || 0) * getUsdToIdr())).toLocaleString('id-ID')}
                </div>
                <div className="price-secondary">
                  ≈ ${component.price || 0} USD • Kurs 1 USD = {formatExchangeRate(getUsdToIdr())}
                </div>
              </div>

              <div className="detail-actions">
                <button 
                  className="btn btn-primary btn-use-component"
                  onClick={handleUseInBuilder}
                >
                  <Wrench size={18} />
                  <span>Gunakan Komponen Ini di Builder</span>
                </button>
                <Link to={`/catalog?category=${type}`} className="btn btn-outline">
                  <ArrowLeft size={16} /> Kembali
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Specs and Compatibility Grid */}
        <div className="detail-sections-grid">
          {/* Specs Table */}
          <div className="detail-card specs-card">
            <h3 className="section-card-title">
              <Cpu size={20} className="text-primary" /> Spesifikasi Teknis
            </h3>

            <table className="specs-table">
              <tbody>
                <tr>
                  <td>Nama Produk</td>
                  <td className="spec-val-highlight">{component.name}</td>
                </tr>
                <tr>
                  <td>Kategori</td>
                  <td>{TYPE_NAMES[type] || type}</td>
                </tr>
                {component.brand && (
                  <tr>
                    <td>Merek / Manufaktur</td>
                    <td>{component.brand}</td>
                  </tr>
                )}
                {component.socket && (
                  <tr>
                    <td>Soket CPU / Dudukan</td>
                    <td className="spec-val-highlight">{component.socket}</td>
                  </tr>
                )}
                {component.cores && (
                  <tr>
                    <td>Jumlah Core / Thread</td>
                    <td>{component.cores} Cores / {component.threads} Threads</td>
                  </tr>
                )}
                {component.base_clock && (
                  <tr>
                    <td>Base Clock</td>
                    <td>{component.base_clock}</td>
                  </tr>
                )}
                {component.boost_clock && (
                  <tr>
                    <td>Boost Clock</td>
                    <td>{component.boost_clock}</td>
                  </tr>
                )}
                {component.vram && (
                  <tr>
                    <td>Memori Grafis VRAM</td>
                    <td className="spec-val-highlight">{component.vram}</td>
                  </tr>
                )}
                {component.capacity && (
                  <tr>
                    <td>Kapasitas</td>
                    <td className="spec-val-highlight">{component.capacity}</td>
                  </tr>
                )}
                {component.type && type === 'ram' && (
                  <tr>
                    <td>Generasi Memori</td>
                    <td>{component.type}</td>
                  </tr>
                )}
                {component.speed && (
                  <tr>
                    <td>Frekuensi Memori</td>
                    <td>{component.speed}</td>
                  </tr>
                )}
                {component.form_factor && (
                  <tr>
                    <td>{type === 'casing' ? 'Ukuran Casing' : 'Form Factor'}</td>
                    <td className={type === 'casing' ? 'spec-val-highlight' : ''}>{component.form_factor}</td>
                  </tr>
                )}
                {type === 'casing' && component.supported_mb_text && (
                  <tr>
                    <td>Dukungan Ukuran Motherboard</td>
                    <td className="spec-val-highlight">{component.supported_mb_text}</td>
                  </tr>
                )}
                {type === 'casing' && component.max_gpu_length && (
                  <tr>
                    <td>Panjang Maksimal Kartu Grafis</td>
                    <td className="spec-val-highlight">Hingga {component.max_gpu_length} mm</td>
                  </tr>
                )}
                {type === 'casing' && component.max_cooler_size && (
                  <tr>
                    <td>Dukungan Ukuran Radiator / Pendingin</td>
                    <td>{component.max_cooler_size}</td>
                  </tr>
                )}
                {type === 'casing' && component.side_panel && (
                  <tr>
                    <td>Panel Samping</td>
                    <td>{component.side_panel}</td>
                  </tr>
                )}
                {type === 'cpu' && (
                  <tr>
                    <td>Grafis Terintegrasi</td>
                    <td className="spec-val-highlight">
                      {component.igpu ? `Tersedia • ${component.graphics || 'Grafis Bawaan'}` : 'Tidak Tersedia • Butuh Kartu Grafis'}
                    </td>
                  </tr>
                )}
                {type === 'cooler' && component.cooler_category_label && (
                  <tr>
                    <td>Jenis Pendingin</td>
                    <td className="spec-val-highlight">{component.cooler_category_label}</td>
                  </tr>
                )}
                {type === 'cooler' && component.radiator_or_fan_size && (
                  <tr>
                    <td>Ukuran Radiator / Kipas</td>
                    <td>{component.radiator_or_fan_size}</td>
                  </tr>
                )}
                {component.ram_slots && (
                  <tr>
                    <td>Jumlah Slot RAM</td>
                    <td>{component.ram_slots} Slot • {component.ram_type}</td>
                  </tr>
                )}
                {component.wattage && (
                  <tr>
                    <td>Daya Keluaran</td>
                    <td className="spec-val-highlight">{component.wattage} Watt</td>
                  </tr>
                )}
                {component.efficiency && (
                  <tr>
                    <td>Sertifikasi Efisiensi</td>
                    <td>{component.efficiency}</td>
                  </tr>
                )}
                {component.read_speed && (
                  <tr>
                    <td>Kecepatan Baca / Tulis</td>
                    <td>{component.read_speed}</td>
                  </tr>
                )}
                {component.tdp_rating && (
                  <tr>
                    <td>Rating Disipasi Panas</td>
                    <td className="spec-val-highlight">{component.tdp_rating} Watt TDP</td>
                  </tr>
                )}
                {type === 'cooler' && component.rpm_text && (
                  <tr>
                    <td>Kecepatan Putaran Kipas</td>
                    <td>{component.rpm_text}</td>
                  </tr>
                )}
                {type === 'cooler' && component.noise_text && (
                  <tr>
                    <td>Tingkat Kebisingan</td>
                    <td>{component.noise_text}</td>
                  </tr>
                )}
                {component.length_mm && (
                  <tr>
                    <td>Panjang Kartu Grafis</td>
                    <td>{component.length_mm} mm</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Compatibility & Power Analysis */}
          <div className="detail-sidebar-col">
            <div className="detail-card compatibility-card">
              <h3 className="section-card-title">
                <ShieldCheck size={20} className="text-secondary" /> Panduan Kompatibilitas
              </h3>

              <div className="compatibility-tips-list">
                {component.socket && (
                  <div className="compat-tip-item">
                    <CheckCircle2 size={18} className="text-secondary" />
                    <div>
                      <strong>Kesesuaian Motherboard:</strong>
                      <p>Wajib dipasangkan dengan motherboard bertipe soket <strong>{component.socket}</strong>.</p>
                    </div>
                  </div>
                )}

                {type === 'cpu' && !component.igpu && (
                  <div className="compat-tip-item">
                    <Zap size={18} className="text-accent" />
                    <div>
                      <strong>Memerlukan Kartu Grafis Terpisah:</strong>
                      <p>Prosesor ini tidak memiliki grafis terintegrasi, sehingga memerlukan kartu grafis terpisah agar monitor dapat menampilkan gambar.</p>
                    </div>
                  </div>
                )}

                {type === 'casing' && (
                  <div className="compat-tip-item">
                    <Box size={18} className="text-secondary" />
                    <div>
                      <strong>Kapasitas Ruang Komponen:</strong>
                      <p>
                        Mendukung motherboard ukuran <strong>{component.supported_mb_text}</strong> serta kartu grafis hingga panjang <strong>{component.max_gpu_length} mm</strong>.
                      </p>
                    </div>
                  </div>
                )}

                {type === 'cooler' && (
                  <div className="compat-tip-item">
                    <CheckCircle2 size={18} className="text-secondary" />
                    <div>
                      <strong>Kesesuaian Prosesor & Casing:</strong>
                      <p>
                        Berjenis <strong>{component.cooler_category_label}</strong> berukuran {component.radiator_or_fan_size}, sesuai untuk prosesor dengan TDP hingga <strong>{component.tdp_rating}W</strong>.
                      </p>
                    </div>
                  </div>
                )}

                {component.rec_psu && (
                  <div className="compat-tip-item">
                    <Zap size={18} className="text-accent" />
                    <div>
                      <strong>Rekomendasi Power Supply:</strong>
                      <p>Disarankan menggunakan PSU minimal <strong>{component.rec_psu}W</strong> dengan sertifikasi efisiensi 80+.</p>
                    </div>
                  </div>
                )}

                {component.ram_type && (
                  <div className="compat-tip-item">
                    <Box size={18} className="text-primary" />
                    <div>
                      <strong>Dukungan Memori RAM:</strong>
                      <p>Mendukung modul memori generasi <strong>{component.ram_type}</strong>.</p>
                    </div>
                  </div>
                )}

                <div className="compat-tip-item">
                  <Info size={18} className="text-info" />
                  <div>
                    <strong>Catatan Konsumsi Daya:</strong>
                    <p>
                      {component.tdp && component.tdp > 150 
                        ? 'Komponen ini membutuhkan daya cukup besar. Disarankan pada instalasi listrik rumah minimal 1300 VA.' 
                        : 'Konsumsi daya terukur untuk instalasi listrik rumah 900 VA ke atas.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Action Box */}
            <div className="detail-card builder-callout-card">
              <h4>Ingin Memadukan Komponen Ini?</h4>
              <p>
                Gunakan halaman Rakit PC untuk menyusun komponen pendamping yang sesuai dengan soket, dimensi fisik, dan anggaran Anda.
              </p>
              <button 
                className="btn btn-primary w-full"
                onClick={handleUseInBuilder}
              >
                Kunci Komponen Ini & Mulai Rakit
              </button>
            </div>
          </div>
        </div>
      </div>

      {addedToast && (
        <div className="app-toast success">
          <CheckCircle2 size={18} />
          <span>{component.name} berhasil disimpan untuk Builder! Mengalihkan...</span>
        </div>
      )}
    </div>
  );
};

export default ComponentDetail;
