import React from 'react';
import { Zap, AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import './PowerIndicator.css';

const PowerIndicator = ({ 
  estimatedWatts = 300, 
  peakWatts = null,
  homePower = 900, 
  maxSafeWatts = 450,
  showDetails = true,
  title = 'Indikator Daya Listrik Rumah',
  warningNote = ''
}) => {
  const normalTdpWatts = Math.round(Number(estimatedWatts) || 0);
  // Poin 17 & Poin 20: Estimasi Beban Puncak (Peak Transient Load +25%)
  const estimatedPeakWatts = peakWatts !== null && peakWatts !== undefined
    ? Math.round(Number(peakWatts))
    : Math.round(normalTdpWatts * 1.25);

  // Gunakan estimatedPeakWatts terhadap maxSafeWatts agar 100% sinkron dengan PowerManager Backend
  const safeLimit = Number(maxSafeWatts) || 450;
  const percentage = Math.min(Math.round((estimatedPeakWatts / safeLimit) * 100), 150);
  const headroomWatts = safeLimit - estimatedPeakWatts;
  
  let status = 'safe'; // 'safe' | 'warning' | 'danger'
  let statusLabel = 'Sangat Aman';
  let StatusIcon = CheckCircle2;
  let statusClass = 'status-safe';

  if (percentage > 100 || estimatedPeakWatts > safeLimit) {
    status = 'danger';
    statusLabel = homePower <= 450
      ? 'Melebihi Batas 450 VA'
      : 'Melebihi Batas Daya';
    StatusIcon = ShieldAlert;
    statusClass = 'status-danger';
  } else if (percentage > 80 || homePower <= 450) {
    status = 'warning';
    statusLabel = homePower <= 450
      ? 'Khusus Sistem Hemat Daya'
      : 'Mendekati Batas Daya';
    StatusIcon = AlertTriangle;
    statusClass = 'status-warning';
  }

  return (
    <div className={`power-indicator-card ${statusClass}`}>
      <div className="power-indicator-header">
        <div className="power-title-group">
          <div className="power-icon-wrapper">
            <Zap size={20} />
          </div>
          <div>
            <h4 className="power-header-title">{title}</h4>
            <span className="power-header-sub">
              Instalasi {homePower} VA • Pemakaian beban puncak {Math.round((estimatedPeakWatts / safeLimit) * 100)}% dari batas aman
            </span>
          </div>
        </div>

        <div className={`power-status-pill ${statusClass}`}>
          <StatusIcon size={14} />
          <span>{statusLabel}</span>
        </div>
      </div>

      {/* Progress Bar (berbasis Beban Puncak +25%) */}
      <div className="power-meter-container">
        <div className="power-meter-track">
          <div 
            className={`power-meter-fill ${statusClass}`}
            style={{ width: `${Math.min(percentage, 100)}%` }}
          />
        </div>
        <div className="power-meter-scale">
          <span>0W</span>
          <span>Beban Puncak: {estimatedPeakWatts}W / Batas Aman: {safeLimit}W</span>
          <span>{homePower} VA PLN</span>
        </div>
      </div>

      {warningNote && (
        <div className={`power-inline-note ${statusClass}`}>
          <StatusIcon size={16} />
          <span>{warningNote}</span>
        </div>
      )}

      {/* Poin 17 & 20: Tampilkan Beban Kerja Normal (TDP), Beban Puncak (+25%), Batas Aman, dan Sisa Headroom */}
      {showDetails && (
        <div className="power-stats-grid power-stats-grid-4">
          <div className="power-stat-item">
            <span className="stat-label">Konsumsi Daya Dasar</span>
            <span className="stat-value">{normalTdpWatts} Watt</span>
            <span className="stat-subtext">CPU, GPU, dan komponen utama</span>
          </div>
          <div className="power-stat-item">
            <span className="stat-label">Estimasi Beban Puncak</span>
            <span className={`stat-value ${estimatedPeakWatts > safeLimit ? 'text-danger' : 'text-warning-accent'}`}>
              {estimatedPeakWatts} Watt
            </span>
            <span className="stat-subtext">Termasuk cadangan lonjakan 25%</span>
          </div>
          <div className="power-stat-item">
            <span className="stat-label">Batas Aman Daya PC</span>
            <span className="stat-value">{safeLimit} Watt</span>
            <span className="stat-subtext">Alokasi dari instalasi {homePower} VA</span>
          </div>
          <div className="power-stat-item">
            <span className="stat-label">Sisa Ruang Daya</span>
            <span className={`stat-value ${headroomWatts < 0 ? 'text-danger' : 'text-success'}`}>
              {headroomWatts < 0 ? `Kurang ${Math.abs(headroomWatts)}W` : `${headroomWatts} Watt`}
            </span>
            <span className="stat-subtext">
              {headroomWatts < 0 ? 'Melebihi batas daya aman' : 'Ruang daya masih mencukupi'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export default PowerIndicator;
