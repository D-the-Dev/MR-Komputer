import React from 'react';
import { DollarSign, CheckCircle2, AlertCircle, Info, ArrowDownCircle } from 'lucide-react';
import { getUsdToIdr, formatRupiah } from '../api/api';
import './BudgetBar.css';

const NON_CORE_LABELS = {
  casing: 'Casing PC',
  ram: 'Memori RAM',
  motherboard: 'Motherboard',
  storage: 'Penyimpanan SSD',
  cooler: 'Pendingin CPU'
};

const BudgetBar = ({
  totalCost = 800,
  targetBudget = 800,
  components = {},
  onOpenSwap = null,
  isSecondHandActive = false
}) => {
  const rate = getUsdToIdr();
  const totalCostIdr = Math.round((Number(totalCost) || 0) * rate);
  const targetBudgetIdr = Math.round((Number(targetBudget) || 0) * rate);
  const percentage = targetBudget > 0 ? Math.round((totalCost / targetBudget) * 100) : 100;
  const differenceIdr = targetBudgetIdr - totalCostIdr;
  const overAmountIdr = Math.abs(differenceIdr);
  const isOverBudget = differenceIdr < 0;

  // Poin 14: Cari 1-2 komponen non-inti yang paling aman dipermurah lewat tombol "Ganti"
  const costSavingCandidates = React.useMemo(() => {
    if (!isOverBudget || !components) return [];
    const priorityOrder = ['casing', 'motherboard', 'ram', 'storage', 'cooler'];
    const thresholdsUsd = { casing: 42, motherboard: 78, ram: 38, storage: 40, cooler: 22 };
    const list = [];

    for (const key of priorityOrder) {
      const comp = components[key];
      if (!comp || comp.is_owned) continue;
      const priceUsd = Number(comp.price || 0);
      if (priceUsd > (thresholdsUsd[key] || 35)) {
        const estSaveIdr = Math.max(
          75000,
          Math.round((priceUsd - (thresholdsUsd[key] || 30)) * 0.55 * rate / 25000) * 25000
        );
        list.push({
          key,
          label: NON_CORE_LABELS[key] || key.toUpperCase(),
          name: comp.name,
          priceIdr: comp.price_idr || Math.round(priceUsd * rate),
          estSaveIdr
        });
      }
      if (list.length >= 2) break;
    }

    // Fallback jika semua sudah di batas bawah: tampilkan Casing / Motherboard bila tersedia
    if (list.length === 0) {
      for (const key of ['casing', 'motherboard', 'ram']) {
        const comp = components[key];
        if (comp && !comp.is_owned && Number(comp.price || 0) > 0) {
          list.push({
            key,
            label: NON_CORE_LABELS[key],
            name: comp.name,
            priceIdr: comp.price_idr || Math.round(Number(comp.price) * rate),
            estSaveIdr: 100000
          });
        }
        if (list.length >= 2) break;
      }
    }

    return list;
  }, [isOverBudget, components, rate]);

  return (
    <div className={`budget-bar-card ${isOverBudget ? 'is-over' : 'is-within'}`}>
      <div className="budget-bar-header">
        <div className="budget-title-group">
          <div className="budget-icon-wrapper">
            <DollarSign size={20} />
          </div>
          <div>
            <h4 className="budget-header-title">Ringkasan Anggaran</h4>
            <span className="budget-header-sub">
              Target Anggaran: {formatRupiah(targetBudgetIdr)} • Setara ${Number(targetBudget).toLocaleString('en-US')}
            </span>
          </div>
        </div>

        <div className={`budget-status-pill ${isOverBudget ? 'pill-danger' : 'pill-success'}`}>
          {isOverBudget ? (
            <>
              <AlertCircle size={14} />
              <span>Melebihi {formatRupiah(overAmountIdr)}</span>
            </>
          ) : (
            <>
              <CheckCircle2 size={14} />
              <span>Sisa {formatRupiah(differenceIdr)}</span>
            </>
          )}
        </div>
      </div>

      <div className="budget-progress-track">
        <div 
          className={`budget-progress-fill ${isOverBudget ? 'fill-danger' : 'fill-primary'}`}
          style={{ width: `${Math.min(percentage, 100)}%` }}
        />
      </div>

      <div className="budget-details-row">
        <div>
          <span className="budget-meta-label">
            {isSecondHandActive ? 'Total Estimasi Opsi Bekas' : 'Total Harga Komponen'}
          </span>
          <p className="budget-cost-number">{formatRupiah(totalCostIdr)}</p>
        </div>
        <div>
          <span className="budget-meta-label">Penggunaan Anggaran</span>
          <p className="budget-cost-number">{percentage}%</p>
        </div>
        <div>
          <span className="budget-meta-label">Status Biaya</span>
          <p className={`budget-cost-number ${isOverBudget ? 'text-warning-over' : 'text-success'}`}>
            {isOverBudget ? 'Melebihi Target' : 'Sesuai Target'}
          </p>
        </div>
      </div>

      {/* Poin 14: Kotak Analisis Transparan Saat Over Budget & Saran Penghematan */}
      {isOverBudget && (
        <div className="over-budget-analysis-box">
          <div className="over-budget-reason">
            <Info size={16} className="over-budget-icon" />
            <div>
              <strong>Selisih Anggaran Sebesar {formatRupiah(overAmountIdr)}</strong>
              <p>
                Total harga melewati target karena penyesuaian terhadap komponen yang dikunci, kecocokan soket dan generasi memori, atau batas spesifikasi minimum pada power supply bersertifikasi 80+ serta penyimpanan SSD. Anda dapat menekan total biaya dengan memilih alternatif komponen pendukung di bawah ini.
              </p>
            </div>
          </div>

          {costSavingCandidates.length > 0 && (
            <div className="over-budget-suggestions">
              <span className="suggestions-heading">
                <ArrowDownCircle size={14} /> Komponen Pendukung yang Dapat Disesuaikan untuk Menekan Biaya:
              </span>
              <div className="suggestions-chips-row">
                {costSavingCandidates.map((cand) => (
                  <div key={cand.key} className="saving-suggestion-item">
                    <div className="saving-suggestion-text">
                      <strong>{cand.label}:</strong> {cand.name} seharga {formatRupiah(cand.priceIdr)} — <em>potensi penghematan sekitar {formatRupiah(cand.estSaveIdr)}</em>
                    </div>
                    {onOpenSwap && (
                      <button
                        type="button"
                        className="btn-saving-swap no-print"
                        onClick={() => onOpenSwap(cand.key, { cheaperOnly: true })}
                      >
                        Lihat Alternatif Hemat
                      </button>
                    )}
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

export default BudgetBar;
