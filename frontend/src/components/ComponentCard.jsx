import React from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Cpu, 
  Layers, 
  Zap, 
  HardDrive, 
  Box, 
  Wind, 
  Wifi, 
  Check, 
  ExternalLink,
  Plus
} from 'lucide-react';
import { getUsdToIdr } from '../api/api';
import './ComponentCard.css';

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

const ComponentCard = ({ 
  component, 
  type = 'cpu', 
  onSelect, 
  isSelected = false, 
  showSelectButton = false,
  customAction
}) => {
  const navigate = useNavigate();

  if (!component) return null;

  const IconComponent = TYPE_ICONS[type] || Cpu;
  const typeLabel = TYPE_LABELS[type] || type.toUpperCase();

  const handleCardClick = (e) => {
    // If clicked on button or link, don't trigger navigation
    if (e.target.closest('button') || e.target.closest('a')) return;
    navigate(`/catalog/${type}/${component.id}`);
  };

  const renderSpecs = () => {
    switch (type) {
      case 'cpu':
        return (
          <div className="card-specs-list">
            <span className="spec-pill">Soket: {component.socket}</span>
            <span className="spec-pill">{component.cores} Core{component.threads ? ` / ${component.threads}T` : ''}</span>
            <span className="spec-pill">TDP: {component.tdp}W</span>
            <span className="spec-pill">{component.igpu ? 'Grafis Bawaan' : 'Tanpa Grafis Bawaan'}</span>
          </div>
        );
      case 'vga':
        return (
          <div className="card-specs-list">
            <span className="spec-pill">{component.vram}</span>
            <span className="spec-pill">TDP: {component.tdp}W</span>
            <span className="spec-pill">Min PSU: {component.rec_psu}W</span>
            {component.length_mm && <span className="spec-pill">{component.length_mm} mm</span>}
          </div>
        );
      case 'motherboard':
        return (
          <div className="card-specs-list">
            <span className="spec-pill">Soket: {component.socket}</span>
            <span className="spec-pill">{component.form_factor}</span>
            <span className="spec-pill">{component.ram_type}</span>
            {component.wifi && <span className="spec-pill wifi-pill">Wi-Fi Built-in</span>}
          </div>
        );
      case 'ram':
        return (
          <div className="card-specs-list">
            <span className="spec-pill">{component.capacity}</span>
            <span className="spec-pill">{component.type}</span>
            <span className="spec-pill">{component.speed}</span>
          </div>
        );
      case 'psu':
        return (
          <div className="card-specs-list">
            <span className="spec-pill">{component.wattage} Watt</span>
            <span className="spec-pill">{component.efficiency}</span>
            <span className="spec-pill">{component.modular}</span>
          </div>
        );
      case 'storage':
        return (
          <div className="card-specs-list">
            <span className="spec-pill">{component.capacity}</span>
            <span className="spec-pill">{component.type}</span>
            {component.read_speed && <span className="spec-pill">{component.read_speed}</span>}
          </div>
        );
      case 'casing':
        return (
          <div className="card-specs-list">
            <span className="spec-pill">{component.form_factor || component.type}</span>
            {component.max_gpu_length && <span className="spec-pill">Maks VGA: {component.max_gpu_length}mm</span>}
            {component.supported_mb_text && <span className="spec-pill">MB: {component.supported_mb_text}</span>}
          </div>
        );
      case 'cooler':
        return (
          <div className="card-specs-list">
            <span className="spec-pill">
              {component.cooler_type === 'liquid' ? 'Liquid Cooler AIO' : 'Air Cooler'}
            </span>
            {component.radiator_or_fan_size && <span className="spec-pill">{component.radiator_or_fan_size}</span>}
            {component.tdp_rating && <span className="spec-pill">TDP: {component.tdp_rating}W</span>}
            {component.rpm_text && <span className="spec-pill">{component.rpm_text}</span>}
          </div>
        );
      default:
        return (
          <div className="card-specs-list">
            {component.brand && <span className="spec-pill">{component.brand}</span>}
            {component.tdp_rating && <span className="spec-pill">TDP: {component.tdp_rating}W</span>}
            {component.type && <span className="spec-pill">{component.type}</span>}
          </div>
        );
    }
  };

  return (
    <div 
      className={`component-card ${isSelected ? 'is-selected' : ''}`}
      onClick={handleCardClick}
    >
      <div className="component-card-top">
        <div className="card-category-badge">
          <IconComponent size={14} />
          <span>{typeLabel}</span>
        </div>
        {component.brand && (
          <span className="card-brand-badge">{component.brand}</span>
        )}
      </div>

      <div className="component-card-body">
        <h4 className="component-name" title={component.name}>
          {component.name}
        </h4>
        {renderSpecs()}
      </div>

      <div className="component-card-footer">
        <div className="card-price-group">
          <span className="card-price-usd">
            Rp {Number(component.price_idr || Math.round((component.price || 0) * getUsdToIdr())).toLocaleString('id-ID')}
          </span>
          <span className="card-price-idr">
            ≈ ${component.price || 0} USD
          </span>
        </div>

        <div className="card-actions">
          {customAction ? (
            customAction
          ) : showSelectButton ? (
            <button 
              type="button"
              className={`btn btn-sm ${isSelected ? 'btn-secondary' : 'btn-outline'}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect && onSelect(component);
              }}
            >
              {isSelected ? (
                <>
                  <Check size={14} /> Terpilih
                </>
              ) : (
                <>
                  <Plus size={14} /> Pilih
                </>
              )}
            </button>
          ) : (
            <button 
              type="button"
              className="btn btn-sm btn-outline detail-btn"
              onClick={() => navigate(`/catalog/${type}/${component.id}`)}
            >
              <span>Detail</span>
              <ExternalLink size={13} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default ComponentCard;
