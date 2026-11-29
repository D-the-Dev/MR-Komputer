import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom';
import {
  MessageSquarePlus,
  X,
  CheckCircle,
  AlertCircle,
  Send,
  Cpu,
  Zap,
  Layers,
  Box,
  HardDrive,
  Wind,
  Wifi,
  Tag,
  ShieldCheck
} from 'lucide-react';
import { submitComponentRequest } from '../api/api';
import './ComponentRequestModal.css';

const REQUEST_CATEGORIES = [
  { id: 'cpu', label: 'Prosesor', shortLabel: 'Prosesor', icon: Cpu },
  { id: 'vga', label: 'Kartu Grafis', shortLabel: 'Kartu Grafis', icon: Zap },
  { id: 'motherboard', label: 'Motherboard', shortLabel: 'Motherboard', icon: Layers },
  { id: 'ram', label: 'Memori RAM', shortLabel: 'Memori RAM', icon: Box },
  { id: 'storage', label: 'Penyimpanan SSD / HDD', shortLabel: 'Penyimpanan', icon: HardDrive },
  { id: 'psu', label: 'Power Supply', shortLabel: 'Power Supply', icon: Zap },
  { id: 'casing', label: 'Casing PC', shortLabel: 'Casing PC', icon: Box },
  { id: 'cooler', label: 'Pendingin CPU', shortLabel: 'Pendingin CPU', icon: Wind },
  { id: 'wireless', label: 'Adaptor Wi-Fi', shortLabel: 'Adaptor Wi-Fi', icon: Wifi }
];

// Client-side guard matching backend anti-SQLi / anti-XSS validation
const CLIENT_DANGEROUS_PATTERN =
  /(<\s*\/?\s*script\b|javascript\s*:|on\w+\s*=|--|\/\*|\*\/|;\s*(drop|delete|update|insert|alter|create|truncate)\b|\b(union\s+select|select\s+.*\s+from|drop\s+table|insert\s+into|delete\s+from|update\s+\w+\s+set|or\s+1\s*=\s*1|and\s+1\s*=\s*1|xp_cmdshell|information_schema)\b)/i;

const ComponentRequestModal = ({
  isOpen,
  onClose,
  defaultCategory = 'cpu',
  defaultQuery = ''
}) => {
  const [category, setCategory] = useState(defaultCategory || 'cpu');
  const [componentName, setComponentName] = useState(defaultQuery || '');
  const [brand, setBrand] = useState('');
  const [estimatedPriceIdr, setEstimatedPriceIdr] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setCategory(defaultCategory || 'cpu');
      setComponentName(defaultQuery || '');
      setBrand('');
      setEstimatedPriceIdr('');
      setNotes('');
      setSuccessMsg('');
      setErrorMsg('');
    }
  }, [isOpen, defaultCategory, defaultQuery]);

  // Poin 6.1 Revisi 4: Lock body scroll while modal is open
  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = componentName.trim();
    const trimmedBrand = brand.trim();
    const trimmedNotes = notes.trim();

    if (!trimmedName) {
      setErrorMsg('Nama komponen wajib diisi.');
      return;
    }

    if (
      CLIENT_DANGEROUS_PATTERN.test(trimmedName) ||
      CLIENT_DANGEROUS_PATTERN.test(trimmedBrand) ||
      CLIENT_DANGEROUS_PATTERN.test(trimmedNotes)
    ) {
      setErrorMsg('Input mengandung pola karakter atau sintaks terlarang demi keamanan sistem.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      await submitComponentRequest({
        category,
        component_name: trimmedName.slice(0, 120),
        brand: trimmedBrand ? trimmedBrand.slice(0, 60) : null,
        estimated_price_idr: estimatedPriceIdr ? Number(estimatedPriceIdr) : null,
        notes: trimmedNotes ? trimmedNotes.slice(0, 400) : null
      });
      setSuccessMsg(
        'Terima kasih! Permintaan komponen Anda telah dikirim ke Admin untuk ditinjau dan ditambahkan ke basis data.'
      );
      setTimeout(() => {
        onClose();
      }, 2200);
    } catch (err) {
      console.error('Failed to submit component request:', err);
      const serverDetail = err?.response?.data?.detail;
      setErrorMsg(
        typeof serverDetail === 'string'
          ? serverDetail
          : 'Gagal mengirim permintaan komponen. Pastikan input valid dan server backend aktif.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const modalNode = (
    <div
      className="crm-portal-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="crm-modal-title"
    >
      <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="crm-modal-header">
          <div className="crm-header-left">
            <div className="crm-header-icon-box">
              <MessageSquarePlus size={20} />
            </div>
            <div>
              <h3 id="crm-modal-title" className="crm-modal-title">
                Ajukan Tambah Komponen Baru
              </h3>
              <p className="crm-modal-subtitle">
                Usulkan hardware yang belum tersedia di katalog agar segera ditambahkan Admin
              </p>
            </div>
          </div>

          <button
            type="button"
            className="crm-close-btn"
            onClick={onClose}
            aria-label="Tutup Modal"
          >
            <X size={18} />
          </button>
        </div>

        {successMsg ? (
          <div className="crm-success-box">
            <CheckCircle size={38} color="#34d399" />
            <strong style={{ fontSize: '1.02rem', color: '#ffffff' }}>
              Permintaan Berhasil Dikirim!
            </strong>
            <p style={{ fontSize: '0.86rem', color: '#d1fae5', margin: 0 }}>{successMsg}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="crm-form">
            {errorMsg && (
              <div className="crm-alert-error">
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Poin 6.2 Revisi 4: Interactive 9-Category Pills Grid with Icons */}
            <div className="crm-field-group">
              <div className="crm-label-row">
                <label className="crm-label">Pilih Kategori Komponen *</label>
                <span className="crm-char-counter">
                  {REQUEST_CATEGORIES.find((c) => c.id === category)?.label}
                </span>
              </div>
              <div className="crm-category-pills-grid" role="radiogroup" aria-label="Kategori Komponen">
                {REQUEST_CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  const isSelected = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      className={`crm-category-pill ${isSelected ? 'active' : ''}`}
                      onClick={() => setCategory(cat.id)}
                    >
                      <Icon size={15} />
                      <span>{cat.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="crm-field-group">
              <div className="crm-label-row">
                <label className="crm-label" htmlFor="crm-comp-name">
                  Nama / Seri Lengkap Komponen *
                </label>
                <span className="crm-char-counter">{componentName.length}/120</span>
              </div>
              <div className="crm-input-wrap">
                <Cpu size={16} className="crm-input-prefix-icon" />
                <input
                  id="crm-comp-name"
                  type="text"
                  required
                  maxLength={120}
                  className="crm-input"
                  placeholder="Contoh: AMD Ryzen 5 7500F / Sapphire Pulse Radeon RX 580 8GB"
                  value={componentName}
                  onChange={(e) => setComponentName(e.target.value)}
                />
              </div>
            </div>

            <div className="crm-two-col">
              <div className="crm-field-group">
                <div className="crm-label-row">
                  <label className="crm-label" htmlFor="crm-comp-brand">
                    Merek — Opsional
                  </label>
                  <span className="crm-char-counter">{brand.length}/60</span>
                </div>
                <div className="crm-input-wrap">
                  <Tag size={15} className="crm-input-prefix-icon" />
                  <input
                    id="crm-comp-brand"
                    type="text"
                    maxLength={60}
                    className="crm-input"
                    placeholder="Contoh: AMD / ASUS / MSI"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                  />
                </div>
              </div>

              <div className="crm-field-group">
                <div className="crm-label-row">
                  <label className="crm-label" htmlFor="crm-comp-price">
                    Perkiraan Harga — Opsional
                  </label>
                </div>
                <div className="crm-input-wrap">
                  <span className="crm-input-prefix-text">Rp</span>
                  <input
                    id="crm-comp-price"
                    type="number"
                    min="0"
                    max="500000000"
                    step="50000"
                    className="crm-input"
                    placeholder="Contoh: 2450000"
                    value={estimatedPriceIdr}
                    onChange={(e) => setEstimatedPriceIdr(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="crm-field-group">
              <div className="crm-label-row">
                <label className="crm-label" htmlFor="crm-comp-notes">
                  Spesifikasi Singkat — Opsional
                </label>
                <span className="crm-char-counter">{notes.length}/400</span>
              </div>
              <textarea
                id="crm-comp-notes"
                rows={3}
                maxLength={400}
                className="crm-textarea"
                placeholder="Contoh: Soket AM5, 6 Core / 12 Thread, 65W TDP, tanpa iGPU..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="crm-security-note">
              <ShieldCheck size={15} color="#34d399" style={{ flexShrink: 0 }} />
              <span>
                Formulir dilindungi filter keamanan otomatis terhadap karakter berbahaya & injeksi skrip.
              </span>
            </div>

            <div className="crm-footer-actions">
              <button type="button" className="btn btn-outline" onClick={onClose}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                <Send size={15} />
                <span>{submitting ? 'Mengirim...' : 'Kirim Permintaan ke Admin'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  return ReactDOM.createPortal(modalNode, document.body);
};

export default ComponentRequestModal;
