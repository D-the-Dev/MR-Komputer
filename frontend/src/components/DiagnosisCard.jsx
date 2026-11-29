import React, { useState } from 'react';
import { 
  CheckCircle2, 
  AlertTriangle, 
  XCircle, 
  ChevronDown, 
  ChevronUp, 
  ShieldCheck,
  Info 
} from 'lucide-react';
import './DiagnosisCard.css';

const DiagnosisCard = ({ 
  title = 'Diagnosis Kompatibilitas Sistem', 
  checks = [], 
  explanations = {}, 
  isOverallCompatible = true 
}) => {
  const [expanded, setExpanded] = useState(true);

  // If checks is an object (key -> obj), convert to array
  const checkList = Array.isArray(checks) 
    ? checks 
    : Object.entries(checks).map(([key, val]) => ({
        id: key,
        label: val.label || key,
        status: val.status || (val.passed ? 'pass' : 'error'),
        message: val.message || val.detail || ''
      }));

  const getStatusIcon = (status) => {
    switch (status) {
      case 'pass':
      case true:
        return <CheckCircle2 className="diag-icon diag-pass" size={18} />;
      case 'warning':
        return <AlertTriangle className="diag-icon diag-warning" size={18} />;
      case 'error':
      case false:
      default:
        return <XCircle className="diag-icon diag-error" size={18} />;
    }
  };

  const hasIssues = checkList.some(c => c.status === 'error' || c.status === false);

  return (
    <div className={`diagnosis-card ${hasIssues ? 'has-error' : 'is-healthy'}`}>
      <div className="diagnosis-card-header" onClick={() => setExpanded(!expanded)}>
        <div className="diagnosis-title-wrapper">
          <div className="diagnosis-badge-icon">
            <ShieldCheck size={22} />
          </div>
          <div>
            <h3 className="diagnosis-main-title">{title}</h3>
            <p className="diagnosis-subtitle">
              {hasIssues 
                ? 'Ditemukan ketidakcocokan spesifikasi yang perlu ditinjau' 
                : 'Seluruh pemeriksaan soket, generasi memori, dimensi, dan daya telah sesuai'}
            </p>
          </div>
        </div>

        <div className="diagnosis-header-actions">
          <span className={`diagnosis-overall-badge ${hasIssues ? 'badge-danger' : 'badge-success'}`}>
            {hasIssues ? 'Perlu Ditinjau' : 'Sesuai Spesifikasi'}
          </span>
          <button type="button" className="diag-toggle-btn" aria-label="Toggle details">
            {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="diagnosis-card-content">
          <div className="checks-list">
            {checkList.map((check, idx) => (
              <div key={check.id || idx} className={`check-item status-${check.status}`}>
                <div className="check-icon-area">
                  {getStatusIcon(check.status)}
                </div>
                <div className="check-text-area">
                  <div className="check-item-header">
                    <span className="check-title">{check.label || check.name}</span>
                    <span className={`check-status-tag tag-${check.status}`}>
                      {check.status === 'pass' || check.status === true ? 'Lolos' : check.status === 'warning' ? 'Perhatian' : 'Tidak Cocok'}
                    </span>
                  </div>
                  <p className="check-description">{check.message}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Component Explanations in Indonesian */}
          {explanations && Object.keys(explanations).length > 0 && (
            <div className="explanations-section">
              <h4 className="explanations-heading">
                <Info size={16} /> Alasan Pemilihan Komponen
              </h4>
              <div className="explanations-grid">
                {Object.entries(explanations).map(([compKey, text]) => (
                  <div key={compKey} className="explanation-bubble">
                    <span className="comp-tag">{compKey.toUpperCase()}</span>
                    <p>{text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DiagnosisCard;
