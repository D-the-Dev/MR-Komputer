import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Zap,
  ShieldCheck,
  Sliders,
  ArrowRight,
  Sparkles,
  CheckCircle,
  Layers
} from 'lucide-react';
import { getTemplates } from '../api/api';
import './Home.css';

const Home = () => {
  const navigate = useNavigate();
  const homeRef = useRef(null);
  const [templates, setTemplates] = useState([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);

  useEffect(() => {
    const fetchTemplates = async () => {
      try {
        const data = await getTemplates();
        setTemplates(data.slice(0, 3)); // show top 3 templates
      } catch (err) {
        console.error('Error fetching templates:', err);
      } finally {
        setLoadingTemplates(false);
      }
    };
    fetchTemplates();
  }, []);

  // Animasi gulir ringan berbasis IntersectionObserver sekali jalan & ramah perangkat mobile
  useEffect(() => {
    const container = homeRef.current;
    if (!container) return undefined;

    const targets = container.querySelectorAll('.scroll-reveal:not(.is-visible)');
    if (targets.length === 0) return undefined;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      targets.forEach((el) => el.classList.add('is-visible'));
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      {
        threshold: 0.1,
        rootMargin: '0px 0px -32px 0px'
      }
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [templates.length, loadingTemplates]);

  return (
    <div className="home-page" ref={homeRef}>
      {/* Hero Section */}
      <section className="hero-section">
        <div className="hero-glow"></div>
        <div className="container hero-container">
          <div className="hero-badge hero-enter hero-enter-1">
            <Sparkles size={14} className="text-secondary" />
            <span>Sistem Pendukung Keputusan Rakit PC Berbasis Kompatibilitas & Daya Listrik Rumah</span>
          </div>

          <h1 className="hero-title hero-enter hero-enter-2">
            <span className="hero-title-main">MR-Komputer</span>
            <span className="hero-subtitle">Mending Rakit Komputer</span>
          </h1>

          <p className="hero-tagline hero-enter hero-enter-3">
            Panduan Terstruktur untuk Menyusun Rakitan PC Sesuai Kebutuhan
          </p>

          <p className="hero-description hero-enter hero-enter-4">
            Dirancang untuk memudahkan Anda memilih komponen komputer secara terukur. Sistem memeriksa kecocokan soket, dimensi fisik, alokasi anggaran, serta batas kapasitas daya listrik rumah agar proses perakitan berjalan lancar.
          </p>

          <div className="hero-cta-group hero-enter hero-enter-5">
            <button
              className="btn btn-primary btn-hero-primary"
              onClick={() => navigate('/builder')}
            >
              <Sparkles size={18} />
              <span>Mulai Rakit PC</span>
              <ArrowRight size={18} />
            </button>

            <Link to="/templates" className="btn btn-outline btn-hero-secondary">
              <Layers size={18} />
              <span>Lihat Template Siap Pakai</span>
            </Link>
          </div>

          {/* Quick Stats Banner */}
          <div className="stats-banner hero-enter hero-enter-6">
            <div className="stat-card">
              <span className="stat-number">1,400+</span>
              <span className="stat-title">Katalog Prosesor</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">4,900+</span>
              <span className="stat-title">Motherboard</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">6,600+</span>
              <span className="stat-title">Kartu Grafis</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">2,500+</span>
              <span className="stat-title">Modul RAM</span>
            </div>
            <div className="stat-card">
              <span className="stat-number">3,000+</span>
              <span className="stat-title">Power Supply</span>
            </div>
          </div>
        </div>
      </section>

      {/* 3 Core Features */}
      <section className="features-section">
        <div className="container">
          <div className="section-header text-center scroll-reveal">
            <span className="badge badge-primary">Keunggulan Sistem</span>
            <h2 className="section-title">Mengapa Merancang Rakitan di MR-Komputer?</h2>
            <p className="section-subtitle">
              Tiga pendekatan teknis yang membantu meminimalkan kesalahan pemilihan komponen dan perhitungan daya.
            </p>
          </div>

          <div className="features-grid">
            {/* Feature 1: Kompatibilitas */}
            <div className="feature-card scroll-reveal" style={{ '--reveal-delay': '0ms' }}>
              <div className="feature-icon-box icon-compat">
                <ShieldCheck size={28} />
              </div>
              <h3 className="feature-title">Validasi Kompatibilitas Teknis</h3>
              <p className="feature-text">
                Pemeriksaan otomatis terhadap kesesuaian soket prosesor, ukuran form factor motherboard, ruang panjang kartu grafis di dalam casing, hingga dukungan generasi memori DDR3, DDR4, dan DDR5.
              </p>
              <ul className="feature-points">
                <li><CheckCircle size={15} /> Pemeriksaan Soket & Chipset</li>
                <li><CheckCircle size={15} /> Kesesuaian Ukuran Casing & GPU</li>
                <li><CheckCircle size={15} /> Validasi Kapasitas Termal Pendingin</li>
              </ul>
            </div>

            {/* Feature 2: Kelistrikan */}
            <div className="feature-card scroll-reveal" style={{ '--reveal-delay': '90ms' }}>
              <div className="feature-icon-box icon-power">
                <Zap size={28} />
              </div>
              <h3 className="feature-title">Analisis Daya Listrik Rumah</h3>
              <p className="feature-text">
                Sistem menghitung estimasi beban puncak komponen terhadap kapasitas listrik rumah mulai 450 VA hingga 2200 VA ke atas, termasuk menyisihkan ruang daya untuk perangkat rumah tangga lainnya.
              </p>
              <ul className="feature-points">
                <li><CheckCircle size={15} /> Estimasi Lonjakan Beban Puncak</li>
                <li><CheckCircle size={15} /> Cadangan Kapasitas PSU Minimal 30%</li>
                <li><CheckCircle size={15} /> Penyesuaian Batas Daya Meteran Rumah</li>
              </ul>
            </div>

            {/* Feature 3: Rekomendasi */}
            <div className="feature-card scroll-reveal" style={{ '--reveal-delay': '180ms' }}>
              <div className="feature-icon-box icon-rec">
                <Sliders size={28} />
              </div>
              <h3 className="feature-title">Alokasi Anggaran Proporsional</h3>
              <p className="feature-text">
                Pembagian porsi anggaran disesuaikan dengan skenario penggunaan utama agar pemilihan prosesor, kartu grafis, memori, dan media penyimpanan tetap seimbang.
              </p>
              <ul className="feature-points">
                <li><CheckCircle size={15} /> Profil Gaming, Editing, dan Office</li>
                <li><CheckCircle size={15} /> Simulasi Perbandingan Harga Bekas</li>
                <li><CheckCircle size={15} /> Ringkasan Alasan Pemilihan Komponen</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Workflow Step by Step */}
      <section className="workflow-section">
        <div className="container">
          <div className="section-header text-center scroll-reveal">
            <span className="badge badge-success">Alur Penggunaan</span>
            <h2 className="section-title">Empat Langkah Menyusun Konfigurasi PC</h2>
            <p className="section-subtitle">
              Masukkan profil kelistrikan dan kebutuhan kerja Anda untuk mendapatkan daftar komponen yang sesuai.
            </p>
          </div>

          <div className="workflow-grid">
            <div className="step-card scroll-reveal" style={{ '--reveal-delay': '0ms' }}>
              <div className="step-number">1</div>
              <h4 className="step-title">Pilih Daya Listrik</h4>
              <p className="step-desc">Tentukan kapasitas instalasi listrik rumah Anda mulai 450 VA hingga 2200 VA ke atas.</p>
            </div>
            <div className="step-card scroll-reveal" style={{ '--reveal-delay': '75ms' }}>
              <div className="step-number">2</div>
              <h4 className="step-title">Tentukan Kebutuhan</h4>
              <p className="step-desc">Pilih fokus utama penggunaan baik untuk Gaming, penyuntingan konten, maupun pekerjaan kantor.</p>
            </div>
            <div className="step-card scroll-reveal" style={{ '--reveal-delay': '150ms' }}>
              <div className="step-number">3</div>
              <h4 className="step-title">Kunci Komponen</h4>
              <p className="step-desc">Tandai komponen yang sudah dimiliki di rumah atau pilih preferensi merek prosesor dan kartu grafis.</p>
            </div>
            <div className="step-card scroll-reveal" style={{ '--reveal-delay': '225ms' }}>
              <div className="step-number">4</div>
              <h4 className="step-title">Atur Anggaran</h4>
              <p className="step-desc">Sesuaikan target biaya dalam Rupiah lalu tinjau rekomendasi komponen beserta evaluasi dayanya.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Templates Preview */}
      <section className="templates-preview-section">
        <div className="container">
          <div className="templates-preview-header scroll-reveal">
            <div>
              <span className="badge badge-warning">Referensi Populer</span>
              <h2 className="section-title">Template Rakitan Siap Pakai</h2>
              <p className="section-subtitle">
                Butuh gambaran cepat? Lihat referensi konfigurasi berdasarkan tujuan pemakaian dan daya rumah.
              </p>
            </div>
            <Link to="/templates" className="btn btn-outline view-all-btn">
              Lihat Semua Template <ArrowRight size={16} />
            </Link>
          </div>

          <div className="templates-cards-grid">
            {templates.map((tpl, idx) => (
              <div
                key={tpl.id}
                className="preview-template-card scroll-reveal"
                style={{ '--reveal-delay': `${idx * 90}ms` }}
              >
                <div className="tpl-badge-row">
                  <span className="badge badge-primary">{tpl.purpose}</span>
                  <span className="badge badge-warning">{tpl.power_tier}</span>
                </div>
                <h3 className="tpl-card-title">{tpl.title || tpl.name}</h3>
                <p className="tpl-card-desc">{tpl.description}</p>
                <div className="tpl-meta-row">
                  <div>
                    <span className="tpl-meta-label">Estimasi Harga</span>
                    <strong className="tpl-price">{tpl.price_range}</strong>
                  </div>
                  <div>
                    <span className="tpl-meta-label">Estimasi Daya</span>
                    <strong className="tpl-power">{tpl.estimated_power}W</strong>
                  </div>
                </div>
                <button
                  className="btn btn-outline w-full tpl-btn"
                  onClick={() => navigate(`/templates?id=${tpl.id}`)}
                >
                  Lihat Spesifikasi Lengkap
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom CTA Banner */}
      <section className="cta-banner-section">
        <div className="container">
          <div className="cta-banner-card scroll-reveal">
            <div className="cta-content">
              <h2 className="cta-title">Siap Menyusun Konfigurasi PC Anda?</h2>
              <p className="cta-desc">
                Mulai susun daftar komponen sekarang dan sesuaikan pilihan spesifikasi dengan anggaran serta kapasitas listrik di rumah Anda.
              </p>
              <div className="cta-buttons">
                <button
                  className="btn btn-primary btn-lg"
                  onClick={() => navigate('/builder')}
                >
                  <Sparkles size={20} />
                  <span>Mulai Rakit PC</span>
                </button>
                <Link to="/catalog" className="btn btn-outline btn-lg">
                  <Layers size={18} />
                  <span>Telusuri Katalog Komponen</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default Home;
