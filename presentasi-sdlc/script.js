/* ============================================================================
   MR-Komputer — Static Web Presentation Controller & PPTX Download Handler
   ============================================================================ */
(function () {
  const slides = Array.from(document.querySelectorAll('.slide'));
  const total = slides.length;
  let current = 0;

  const counterEl = document.getElementById('slideCounter');
  const progressFill = document.getElementById('progressFill');
  const progressRail = document.getElementById('progressRail');
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const notesBtn = document.getElementById('notesBtn');
  const notesDrawer = document.getElementById('notesDrawer');
  const notesText = document.getElementById('notesText');
  const notesClose = document.getElementById('notesClose');
  const overviewBtn = document.getElementById('overviewBtn');
  const overviewModal = document.getElementById('overviewModal');
  const overviewClose = document.getElementById('overviewClose');
  const overviewGrid = document.getElementById('overviewGrid');
  const fullscreenBtn = document.getElementById('fullscreenBtn');
  const printBtn = document.getElementById('printBtn');
  const downloadPptxBtn = document.getElementById('downloadPptxBtn');
  const toastEl = document.getElementById('deckToast');

  let toastTimer = null;
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
  }

  function formatNum(n) {
    return String(n).padStart(2, '0');
  }

  function buildOverview() {
    if (!overviewGrid) return;
    overviewGrid.innerHTML = '';
    slides.forEach((s, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ov-card' + (idx === current ? ' current' : '');
      const title = s.dataset.title || `Slide ${idx + 1}`;
      const stage = s.dataset.stage || 'SDLC MR-Komputer';
      btn.innerHTML = `
        <div class="ov-num">${formatNum(idx + 1)} / ${formatNum(total)}</div>
        <div class="ov-title">${title}</div>
        <div class="ov-stage">${stage}</div>
      `;
      btn.addEventListener('click', () => {
        goTo(idx);
        closeOverview();
      });
      overviewGrid.appendChild(btn);
    });
  }

  function updateUI() {
    slides.forEach((s, idx) => {
      s.classList.remove('is-active', 'is-prev');
      if (idx === current) {
        s.classList.add('is-active');
        s.scrollTop = 0;
      } else if (idx < current) {
        s.classList.add('is-prev');
      }
    });

    if (counterEl) counterEl.textContent = `${formatNum(current + 1)} / ${formatNum(total)}`;
    if (progressFill) progressFill.style.width = `${((current + 1) / total) * 100}%`;
    if (prevBtn) prevBtn.disabled = current === 0;
    if (nextBtn) nextBtn.disabled = current === total - 1;

    if (notesText) {
      notesText.textContent = slides[current]?.dataset.notes || 'Tidak ada catatan khusus untuk slide ini.';
    }

    // Sync URL hash cleanly
    try {
      history.replaceState(null, '', `#slide-${current + 1}`);
    } catch {
      // ignore on restricted file:// environments
    }

    // Update active state inside overview grid if open
    if (overviewModal && overviewModal.classList.contains('open')) {
      buildOverview();
    }
  }

  function goTo(index) {
    const clamped = Math.max(0, Math.min(total - 1, index));
    if (clamped === current && slides[current].classList.contains('is-active')) return;
    current = clamped;
    updateUI();
  }

  function next() { goTo(current + 1); }
  function prev() { goTo(current - 1); }

  function toggleNotes() {
    if (!notesDrawer || !notesBtn) return;
    const isOpen = notesDrawer.classList.toggle('open');
    notesBtn.classList.toggle('active', isOpen);
  }

  function openOverview() {
    if (!overviewModal) return;
    buildOverview();
    overviewModal.classList.add('open');
    overviewBtn?.classList.add('active');
  }

  function closeOverview() {
    if (!overviewModal) return;
    overviewModal.classList.remove('open');
    overviewBtn?.classList.remove('active');
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {
        showToast('Mode layar penuh tidak didukung oleh peramban ini.');
      });
    } else {
      document.exitFullscreen?.();
    }
  }

  // Event listeners
  prevBtn?.addEventListener('click', prev);
  nextBtn?.addEventListener('click', next);
  notesBtn?.addEventListener('click', toggleNotes);
  notesClose?.addEventListener('click', toggleNotes);
  overviewBtn?.addEventListener('click', () => {
    overviewModal.classList.contains('open') ? closeOverview() : openOverview();
  });
  overviewClose?.addEventListener('click', closeOverview);
  overviewModal?.addEventListener('click', (e) => {
    if (e.target === overviewModal) closeOverview();
  });
  fullscreenBtn?.addEventListener('click', toggleFullscreen);
  printBtn?.addEventListener('click', () => window.print());

  progressRail?.addEventListener('click', (e) => {
    const rect = progressRail.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    goTo(Math.round(ratio * (total - 1)));
  });

  // PPTX Download Feedback (native anchor downloads ./Presentasi_SDLC_SPK_MR_Komputer.pptx offline & online)
  downloadPptxBtn?.addEventListener('click', () => {
    showToast('Mengunduh file PowerPoint Presentasi_SDLC_SPK_MR_Komputer.pptx...');
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === 'Escape') {
      closeOverview();
      if (notesDrawer?.classList.contains('open')) toggleNotes();
      return;
    }
    if (overviewModal?.classList.contains('open')) return;

    switch (e.key) {
      case 'ArrowRight':
      case ' ':
      case 'PageDown':
        e.preventDefault();
        next();
        break;
      case 'ArrowLeft':
      case 'PageUp':
        e.preventDefault();
        prev();
        break;
      case 'Home':
        e.preventDefault();
        goTo(0);
        break;
      case 'End':
        e.preventDefault();
        goTo(total - 1);
        break;
      case 'f':
      case 'F':
        toggleFullscreen();
        break;
      case 'g':
      case 'G':
        openOverview();
        break;
      case 'n':
      case 'N':
        toggleNotes();
        break;
      default:
        break;
    }
  });

  // Touch swipe for mobile/tablet
  let touchStartX = 0;
  let touchStartY = 0;
  document.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0].clientX;
    touchStartY = e.changedTouches[0].clientY;
  }, { passive: true });

  document.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - touchStartX;
    const dy = e.changedTouches[0].clientY - touchStartY;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) next();
      else prev();
    }
  }, { passive: true });

  // Restore initial slide from URL hash if present
  const hashMatch = window.location.hash.match(/slide-(\d+)/);
  if (hashMatch) {
    const parsed = parseInt(hashMatch[1], 10) - 1;
    if (!Number.isNaN(parsed) && parsed >= 0 && parsed < total) {
      current = parsed;
    }
  }

  updateUI();
})();
