import React from 'react';
import { Link } from 'react-router-dom';
import { Zap, Shield, Heart } from 'lucide-react';
import MrKomputerLogo from './MrKomputerLogo';
import './Footer.css';

const Footer = () => {
  return (
    <footer className="app-footer">
      <div className="footer-container">
        <div className="footer-grid">
          {/* Brand Info */}
          <div className="footer-col brand-col">
            <div className="footer-brand">
              <div className="footer-logo">
                <MrKomputerLogo size={28} />
              </div>
              <div>
                <span className="footer-brand-title">MR-Komputer</span>
                <p className="footer-brand-sub">Mending Rakit Komputer</p>
              </div>
            </div>
            <p className="footer-desc">
              Sistem pendukung keputusan untuk menyusun konfigurasi PC berdasarkan kecocokan spesifikasi teknis, prioritas anggaran, dan kapasitas daya listrik rumah tangga di Indonesia.
            </p>
            <div className="footer-features-pill">
              <span><Zap size={14} /> Analisis Daya</span>
              <span><Shield size={14} /> Validasi Spesifikasi</span>
            </div>
          </div>

          {/* Navigation */}
          <div className="footer-col">
            <h4 className="footer-heading">Navigasi Utama</h4>
            <ul className="footer-links">
              <li><Link to="/">Beranda</Link></li>
              <li><Link to="/catalog">Katalog Komponen</Link></li>
              <li><Link to="/builder">Rakit PC</Link></li>
              <li><Link to="/templates">Template Rekomendasi</Link></li>
              <li><Link to="/admin/login">Portal Admin</Link></li>
            </ul>
          </div>

          {/* Tipe Kelistrikan */}
          <div className="footer-col">
            <h4 className="footer-heading">Acuan Daya Rumah</h4>
            <ul className="footer-power-list">
              <li>
                <span className="power-badge badge-450">450 VA</span>
                <span className="power-desc">PC Kerja & Grafis Terintegrasi</span>
              </li>
              <li>
                <span className="power-badge badge-900">900 VA</span>
                <span className="power-desc">PC Kerja & Gaming Menengah</span>
              </li>
              <li>
                <span className="power-badge badge-1300">1300 VA</span>
                <span className="power-desc">Gaming 1440p & Produksi Konten</span>
              </li>
              <li>
                <span className="power-badge badge-2200">2200 VA+</span>
                <span className="power-desc">Konfigurasi Kelas Atas</span>
              </li>
            </ul>
          </div>

          {/* Info & Penjelasan */}
          <div className="footer-col">
            <h4 className="footer-heading">Metode Evaluasi</h4>
            <p className="footer-disclaimer">
              Rekomendasi komponen dihitung berdasarkan estimasi TDP efektif, ruang cadangan lonjakan daya sesaat, ukuran fisik komponen, serta kecocokan soket dan generasi memori.
            </p>
            <div className="footer-credit">
              <Heart size={14} className="heart-icon" /> Dikembangkan untuk pengguna perakit PC di Indonesia
            </div>
          </div>
        </div>

        <div className="footer-bottom">
          <p>© {new Date().getFullYear()} MR-Komputer — Mending Rakit Komputer. Hak Cipta Dilindungi.</p>
          <div className="footer-bottom-links">
            <span>Kompatibilitas Akurat</span>
            <span>•</span>
            <span>Aman Kelistrikan</span>
            <span>•</span>
            <span>Keputusan Cerdas</span>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
