import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { 
  Cpu, 
  Layers, 
  Zap, 
  Box, 
  HardDrive, 
  Wind, 
  Wifi, 
  ArrowUpDown, 
  Filter, 
  ChevronLeft, 
  ChevronRight,
  Database,
  MessageSquarePlus
} from 'lucide-react';
import { getComponents, formatExchangeRate, getUsdToIdr } from '../api/api';
import ComponentCard from '../components/ComponentCard';
import SearchBar from '../components/SearchBar';
import ComponentRequestModal from '../components/ComponentRequestModal';
import './Catalog.css';

const CATEGORIES = [
  { id: 'cpu', label: 'Prosesor', icon: Cpu },
  { id: 'motherboard', label: 'Motherboard', icon: Layers },
  { id: 'vga', label: 'Kartu Grafis', icon: Zap },
  { id: 'ram', label: 'Memori RAM', icon: Box },
  { id: 'psu', label: 'Power Supply', icon: Zap },
  { id: 'storage', label: 'Penyimpanan', icon: HardDrive },
  { id: 'casing', label: 'Casing PC', icon: Box },
  { id: 'cooler', label: 'Pendingin CPU', icon: Wind },
  { id: 'wireless', label: 'Adaptor Wi-Fi', icon: Wifi }
];

const Catalog = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCategory = searchParams.get('category') || 'cpu';
  
  const [activeCategory, setActiveCategory] = useState(initialCategory);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('popularity');
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [componentsData, setComponentsData] = useState({ items: [], total: 0, total_pages: 1 });
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [, setRateTick] = useState(0);
  const tabsScrollRef = useRef(null);

  useEffect(() => {
    const onRateChange = () => setRateTick((t) => t + 1);
    window.addEventListener('mr-exchange-rate-updated', onRateChange);
    return () => window.removeEventListener('mr-exchange-rate-updated', onRateChange);
  }, []);

  const handleScrollTabs = (direction) => {
    if (!tabsScrollRef.current) return;
    const scrollAmount = direction === 'left' ? -220 : 220;
    tabsScrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
  };

  useEffect(() => {
    setActiveCategory(searchParams.get('category') || 'cpu');
  }, [searchParams]);

  const handleCategoryChange = (catId) => {
    setActiveCategory(catId);
    setCurrentPage(1);
    setSearchParams({ category: catId });
  };

  useEffect(() => {
    let isMounted = true;
    const fetchList = async () => {
      setLoading(true);
      try {
        const data = await getComponents(activeCategory, currentPage, searchQuery, sortBy);
        if (isMounted) {
          const items = Array.isArray(data) ? data : (data.items || []);

          setComponentsData({
            items,
            total: data.total || items.length,
            total_pages: data.total_pages || 1
          });
        }
      } catch (err) {
        console.error('Failed to load components:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    const timer = setTimeout(fetchList, 200);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [activeCategory, currentPage, searchQuery, sortBy]);

  return (
    <div className="catalog-page fade-in">
      <div className="catalog-header-banner">
        <div className="container">
          <div className="catalog-header-content">
            <span className="badge badge-primary">
              <Database size={14} /> Ensiklopedia Hardware
            </span>
            <h1 className="catalog-page-title">Katalog Komponen PC</h1>
            <p className="catalog-page-desc">
              Telusuri katalog komponen PC dengan rincian spesifikasi teknis, konsumsi daya TDP, dan estimasi harga pasar.
            </p>

            <div className="catalog-search-wrapper">
              <SearchBar 
                value={searchQuery}
                onChange={(q) => {
                  setSearchQuery(q);
                  setCurrentPage(1);
                }}
                placeholder={`Cari dalam kategori ${CATEGORIES.find(c => c.id === activeCategory)?.label || ''}...`}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="container catalog-main-content">
        {/* Category Tab Bar (Poin 8: Modern Flex-Wrap Pill Grid & Floating Chevron Nav) */}
        <div className="category-tabs-container">
          <button
            type="button"
            className="category-scroll-nav nav-left"
            onClick={() => handleScrollTabs('left')}
            aria-label="Geser Kategori ke Kiri"
          >
            <ChevronLeft size={18} />
          </button>

          <div className="category-tabs-scroll" ref={tabsScrollRef}>
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  className={`category-tab-btn ${isActive ? 'active' : ''}`}
                  onClick={() => handleCategoryChange(cat.id)}
                >
                  <Icon size={17} />
                  <span>{cat.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="category-scroll-nav nav-right"
            onClick={() => handleScrollTabs('right')}
            aria-label="Geser Kategori ke Kanan"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        {/* Filter & Sort Bar */}
        <div className="catalog-controls-bar">
          <div className="catalog-count-info">
            Menampilkan <strong>{componentsData.items.length}</strong> dari <strong>{componentsData.total}</strong> komponen
            <span style={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
              Harga mengacu pada estimasi pasar dengan kurs 1 USD = {formatExchangeRate(getUsdToIdr())} • Pembaruan Oktober 2026
            </span>
          </div>

          <div className="catalog-sort-wrapper">
            <span className="sort-label">
              <ArrowUpDown size={15} /> Urutkan:
            </span>
            <div className="sort-segmented-pills" role="group" aria-label="Urutkan Komponen">
              {[
                { id: 'popularity', label: '🔥 Populer' },
                { id: 'price_asc', label: '💰 Termurah' },
                { id: 'price_desc', label: '💎 Tertinggi' },
                { id: 'name_asc', label: '🔤 Nama A–Z' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`sort-pill-btn ${sortBy === opt.id ? 'active' : ''}`}
                  onClick={() => {
                    setSortBy(opt.id);
                    setCurrentPage(1);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="catalog-request-top-btn"
              onClick={() => setRequestModalOpen(true)}
              title="Ajukan penambahan komponen yang belum ada di katalog"
            >
              <MessageSquarePlus size={15} />
              <span>+ Ajukan Komponen Baru</span>
            </button>
          </div>
        </div>

        {/* Components Grid */}
        {loading ? (
          <div className="catalog-loading-state">
            <div className="spinner"></div>
            <p>Memuat daftar komponen...</p>
          </div>
        ) : componentsData.items.length === 0 ? (
          <div className="catalog-empty-state">
            <Filter size={40} className="empty-icon" />
            <h3>Tidak Ada Komponen Ditemukan</h3>
            <p>Cobalah mengganti kata kunci pencarian, memilih kategori lain, atau ajukan penambahan komponen baru kepada Admin.</p>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button 
                className="btn btn-outline"
                onClick={() => {
                  setSearchQuery('');
                  setCurrentPage(1);
                }}
              >
                Reset Pencarian
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setRequestModalOpen(true)}
              >
                <MessageSquarePlus size={16} />
                <span>Ajukan Tambah Komponen "{searchQuery || activeCategory.toUpperCase()}" ke Admin</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="catalog-grid">
            {componentsData.items.map((item) => (
              <ComponentCard 
                key={item.id} 
                component={item} 
                type={activeCategory} 
              />
            ))}
          </div>
        )}

        {/* Pagination */}
        {componentsData.total_pages > 1 && (
          <div className="catalog-pagination">
            <button 
              className="btn btn-outline btn-page"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
            >
              <ChevronLeft size={16} /> Sebelumnya
            </button>

            <span className="page-indicator">
              Halaman {currentPage} dari {componentsData.total_pages}
            </span>

            <button 
              className="btn btn-outline btn-page"
              disabled={currentPage >= componentsData.total_pages}
              onClick={() => setCurrentPage(p => Math.min(componentsData.total_pages, p + 1))}
            >
              Selanjutnya <ChevronRight size={16} />
            </button>
          </div>
        )}

        {/* Poin 11 Revisi 3: Banner Feedback / Request Penambahan Komponen */}
        <div
          className="card"
          style={{
            marginTop: '2.5rem',
            padding: '1.25rem 1.5rem',
            background: 'linear-gradient(135deg, rgba(49, 46, 129, 0.35), rgba(15, 23, 42, 0.92))',
            border: '1.5px solid rgba(99, 102, 241, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                background: 'rgba(99, 102, 241, 0.2)',
                border: '1px solid rgba(99, 102, 241, 0.45)',
                color: '#a5b4fc',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <MessageSquarePlus size={22} />
            </div>
            <div>
              <h4 style={{ fontSize: '1rem', fontWeight: 700, color: '#f8fafc', margin: '0 0 0.2rem 0' }}>
                Komponen yang Anda cari belum ada di katalog?
              </h4>
              <p style={{ fontSize: '0.84rem', color: '#cbd5e1', margin: 0 }}>
                Kirimkan usulan komponen kepada Admin agar ditinjau dan ditambahkan ke dalam basis data.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setRequestModalOpen(true)}
          >
            <MessageSquarePlus size={16} />
            <span>Ajukan Tambah Komponen ke Admin</span>
          </button>
        </div>

        <ComponentRequestModal
          isOpen={requestModalOpen}
          onClose={() => setRequestModalOpen(false)}
          defaultCategory={activeCategory}
          defaultQuery={searchQuery}
        />
      </div>
    </div>
  );
};

export default Catalog;
