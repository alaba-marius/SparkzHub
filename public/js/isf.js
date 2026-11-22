/* Sparkz Hub — ISF page.
 *
 * One ISF sheet per shipment: a title, DOP date, parcels and per-item-type ISF
 * rates (PC defaults to ₱20 per item, other types blank). One row per buyer with
 * a qty and total column per item type present in the parcels, ordered by the
 * managed ISF types, plus Remarks/Status and row totals. Rates and parcels are
 * edited in the sheet modal; locked sheets show a frozen snapshot.
 * Rates live on the sheet (sheet.rates, keyed by ISF type id), not in Settings.
 */

/* Skeleton markup — must be defined before init() so the initial un-hide can inject it */
const ISF_SKELETON = `
  <div class="row g-3 mb-4">
    <div class="col-12 col-md-6 col-lg-3"><div class="sk sk-stat" style="padding:1rem 1.25rem;"><div class="sk" style="width:45%;height:10px;margin-bottom:0.25rem;"></div><div class="sk" style="width:70%;height:24px;"></div></div></div>
    <div class="col-12 col-md-6 col-lg-3"><div class="sk sk-stat" style="padding:1rem 1.25rem;"><div class="sk" style="width:45%;height:10px;margin-bottom:0.25rem;"></div><div class="sk" style="width:70%;height:24px;"></div></div></div>
    <div class="col-12 col-md-6 col-lg-3"><div class="sk sk-stat" style="padding:1rem 1.25rem;"><div class="sk" style="width:45%;height:10px;margin-bottom:0.25rem;"></div><div class="sk" style="width:70%;height:24px;"></div></div></div>
    <div class="col-12 col-md-6 col-lg-3"><div class="sk sk-stat" style="padding:1rem 1.25rem;"><div class="sk" style="width:45%;height:10px;margin-bottom:0.25rem;"></div><div class="sk" style="width:70%;height:24px;"></div></div></div>
    <div class="col-12 col-md-6 col-lg-3"><div class="sk sk-stat" style="padding:1rem 1.25rem;"><div class="sk" style="width:45%;height:10px;margin-bottom:0.25rem;"></div><div class="sk" style="width:70%;height:24px;"></div></div></div>
  </div>
  <div class="sk-card" style="min-height:120px;margin-bottom:1rem;">
    <div class="sk" style="height:24px;width:40%;margin:1rem auto;"></div>
    <div class="sk" style="height:16px;width:60%;margin:0 auto 1rem;"></div>
  </div>
  <div class="sk-card" style="min-height:200px;margin-bottom:1rem;">
    <div class="sk" style="height:20px;width:80%;margin:1rem auto;"></div>
    <div class="sk" style="height:20px;width:80%;margin:0.5rem auto;"></div>
    <div class="sk" style="height:20px;width:80%;margin:0.5rem auto;"></div>
    <div class="sk" style="height:20px;width:80%;margin:0.5rem auto;"></div>
    <div class="sk" style="height:20px;width:80%;margin:0.5rem auto 1rem;"></div>
  </div>
  <div class="sk-card" style="min-height:180px;">
    <div class="sk" style="height:24px;width:50%;margin:1rem auto;"></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:1rem;padding:1rem;">
      <div class="sk" style="aspect-ratio:4/3;"></div>
      <div class="sk" style="aspect-ratio:4/3;"></div>
      <div class="sk" style="aspect-ratio:4/3;"></div>
      <div class="sk" style="aspect-ratio:4/3;"></div>
    </div>
  </div>
`;

async function init() {
  /* Show skeleton immediately so slow loads never flash "No ISF sheets yet" */
  const skeleton = document.getElementById('isfSkeleton');
  skeleton.innerHTML = ISF_SKELETON;
  skeleton.classList.remove('d-none');
  skeleton.setAttribute('aria-hidden', 'false');
  /* Force paint so skeleton is visible before any async error handling */
  skeleton.offsetHeight;

  try { await SparkzStore.ready; } catch { skeleton.innerHTML = ''; skeleton.classList.add('d-none'); skeleton.setAttribute('aria-hidden', 'true'); SparkzStore.showServerUnavailable(); return; }
  const { formatPeso, escapeHtml, showToast, showConfirm } = Sparkz;
  const ISF_STATUSES = SparkzStore.ISF_STATUSES;
  const LAST_SHEET_KEY = 'sparkz-hub:last-isf-sheet';

  const sheetSelect = document.getElementById('isfSheet');
  const newSheetBtn = document.getElementById('newSheet');
  const newSheetFromEmptyBtn = document.getElementById('newSheetFromEmpty');
  const menuBtn = document.getElementById('isfMenu');
  const menuList = document.getElementById('isfMenuList');
  const emptyNoSheets = document.getElementById('isfEmptyNoSheets');
  const view = document.getElementById('isfSheetView');
  const sheetTitleEl = document.getElementById('isfSheetTitle');
  const sheetMetaEl = document.getElementById('isfSheetMeta');
  const noteAlert = document.getElementById('isfNoteAlert');
  const missingRatesAlert = document.getElementById('isfMissingRatesAlert');
  const parcelChipsEl = document.getElementById('isfParcelChips');
  const editParcelsLink = document.getElementById('isfEditParcels');
  const unsheetedBanner = document.getElementById('isfUnsheetedBanner');
  const unsheetedText = document.getElementById('isfUnsheetedText');
  const unsheetedButtons = document.getElementById('isfUnsheetedButtons');
  const buyersCountEl = document.getElementById('isfBuyersCount');
  const tableWrap = document.getElementById('isfTableWrap');
  const tableEl = document.getElementById('isfTable');
  const emptySheet = document.getElementById('isfEmptySheet');
  const errorEl = document.getElementById('isfError');
  const retryBtn = document.getElementById('isfRetry');

  const modalEl = document.getElementById('isfSheetModal');
  const modal = new bootstrap.Modal(modalEl);
  const form = document.getElementById('isfSheetForm');
  const modalId = document.getElementById('isfSheetId');
  const modalTitle = document.getElementById('isfSheetTitleInput');
  const modalDop = document.getElementById('isfSheetDop');
  const modalParcels = document.getElementById('isfSheetParcels');
  const modalParcelToggle = document.getElementById('isfParcelToggle');
  const modalParcelChipsEl = document.getElementById('isfModalParcelChips');
  const modalRateFieldsEl = document.getElementById('isfSheetRates');
  const modalNote = document.getElementById('isfSheetNote');
  const parcelError = document.getElementById('isfParcelError');
  const rateError = document.getElementById('isfRateError');

  const confirmEl = document.getElementById('isfConfirmModal');
  const confirmModal = new bootstrap.Modal(confirmEl);
  const confirmBtn = document.getElementById('isfConfirmAction');
  let confirmAction = null; // 'delete' | 'regenerate'

  const shareBtn = document.getElementById('isfShare');
  const shareModalEl = document.getElementById('isfShareModal');
  const shareModal = new bootstrap.Modal(shareModalEl);
  const shareToggle = document.getElementById('isfShareToggle');
  const shareLinkGroup = document.getElementById('isfShareLinkGroup');
  const shareOff = document.getElementById('isfShareOff');
  const shareLink = document.getElementById('isfShareLink');
  const shareCopy = document.getElementById('isfShareCopy');
  const shareOpen = document.getElementById('isfShareOpen');
  const shareRegen = document.getElementById('isfShareRegen');

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/jpeg,image/png,image/webp,image/*';
  fileInput.hidden = true;
  fileInput.setAttribute('aria-label', 'Parcel photo');
  document.body.appendChild(fileInput);

  let pendingUploadCode = null;
  fileInput.addEventListener('change', async () => {
    const code = pendingUploadCode;
    pendingUploadCode = null;
    if (!code) return;
    await handleUploadPhoto(code);
  });

  let sheets = [];
  let activeId = null;
  let editingSheet = null;
  let modalSelected = []; // parcel codes picked in the new/edit sheet modal

  const today = () => new Date().toISOString().slice(0, 10);

  /* Parcel photos live in their own server table (parcel_photos), not in
     SparkzStore/app state. The list is loaded once on init and refreshed after
     every upload or removal. */
  let photos = [];
  let photosLoaded = false;
  let busyTiles = new Set(); // order codes whose tile is mid-upload

  async function loadPhotos() {
    try {
      const res = await fetch('/api/photos', { credentials: 'same-origin' });
      if (!res.ok) { photos = []; photosLoaded = true; return; }
      const body = await res.json();
      photos = Array.isArray(body.photos) ? body.photos : [];
    } catch { photos = []; }
    photosLoaded = true;
  }

  await loadPhotos();

  const content = document.getElementById('isfSheetView');
  let firstRender = true;

  /* Retry handler for error state */
  retryBtn.addEventListener('click', () => {
    errorEl.classList.add('d-none');
    /* Show skeleton for retry */
    skeleton.innerHTML = ISF_SKELETON;
    skeleton.classList.remove('d-none');
    skeleton.setAttribute('aria-hidden', 'false');
    const r = Sparkz.skeletonLoader({
      container: skeleton,
      skeleton: ISF_SKELETON,
      onReady() {
        content.classList.remove('d-none');
        if (!sessionStorage.getItem('sz-motion-seen')) {
          content.classList.add('sz-animate-in');
          sessionStorage.setItem('sz-motion-seen', '1');
        }
        errorEl.classList.add('d-none');
      },
      onError() {
        errorEl.classList.remove('d-none');
      },
    });
    r.start();
    SparkzStore.reload()
      .then(() => {
        const showedSheet = render();
        if (showedSheet) r.ready();
        else r.settle();
      })
      .catch(() => r.fail());
  });

  function setTileBusy(code, busy) {
    if (busy) busyTiles.add(code); else busyTiles.delete(code);
    const tile = document.querySelector(`#isfPhotosSection [data-code="${code}"]`);
    if (!tile) return;
    const nowBusy = busyTiles.has(code);
    tile.toggleAttribute('aria-busy', nowBusy);
    tile.querySelectorAll('button').forEach((btn) => { btn.disabled = nowBusy; });
    const status = tile.querySelector('.isf-photo-status');
    if (status) status.textContent = nowBusy ? 'Uploading…' : '';
  }

  const storedLast = () => {
    try { return localStorage.getItem(LAST_SHEET_KEY); } catch { return null; }
  };
  const saveLast = (id) => {
    try { localStorage.setItem(LAST_SHEET_KEY, id); } catch { }
  };

  function loadSheets() {
    sheets = SparkzStore.getIsfSheets();
  }
  function findSheet(id) {
    return sheets.find((s) => s.id === id);
  }
  function populateSelect(keepId) {
    sheetSelect.innerHTML = '';
    let hasKeep = false;
    sheets.forEach((s) => {
      const option = new Option(s.title, s.id);
      if (s.id === keepId) { option.selected = true; hasKeep = true; }
      sheetSelect.add(option);
    });
    if (!hasKeep && sheets.length) sheetSelect.selectedIndex = 0;
    return hasKeep ? keepId : (sheets.length ? sheets[0].id : null);
  }
  function resolveActiveId() {
    if (sheets.some((s) => s.id === activeId)) return activeId;
    const last = storedLast();
    if (last && sheets.some((s) => s.id === last)) return last;
    return sheets.length ? sheets[0].id : null;
  }

  function renderMenu(sheet) {
    const locked = Boolean(sheet.locked);
    menuList.innerHTML = `
      <li><button class="dropdown-item" id="menuEdit">Edit details</button></li>
      <li><button class="dropdown-item" id="menuLock">${locked ? 'Unlock sheet' : 'Lock sheet'}</button></li>
      <li><button class="dropdown-item" id="menuArchive">Archive parcels on this sheet</button></li>
      <li><hr class="dropdown-divider"></li>
      <li><button class="dropdown-item" id="menuXlsx">Export Excel (.xlsx)</button></li>
      <li><button class="dropdown-item" id="menuCsv">Export CSV</button></li>
      <li><button class="dropdown-item text-danger" id="menuDelete">Delete sheet</button></li>`;
  }

  function renderStats(totals) {
    const qtyTotal = Object.values(totals.byType).reduce((s, t) => s + t.qty, 0);
    document.getElementById('statBuyers').textContent = totals.buyerCount;
    document.getElementById('statPCs').textContent = qtyTotal;
    document.getElementById('statTotalIsf').textContent = formatPeso(totals.grandTotal);
    document.getElementById('statCollectedIsf').textContent = formatPeso(totals.paidTotal);
    document.getElementById('statOutstandingIsf').textContent = formatPeso(totals.outstanding);
  }

  /* Capture the focused table cell so full re-renders don't steal focus. */
  function captureFocus() {
    const el = document.activeElement;
    if (!el || !el.matches('[data-field]')) return null;
    const row = el.closest('[data-key]');
    if (!row) return null;
    return { type: 'cell', key: row.dataset.key, field: el.dataset.field, typeId: el.dataset.type || '' };
  }
  function restoreFocus(target) {
    if (!target || target.type !== 'cell') return;
    const candidates = document.getElementById('isfRows').querySelectorAll('[data-field]');
    for (const el of candidates) {
      const row = el.closest('[data-key]');
      if (row && row.dataset.key === target.key && el.dataset.field === target.field && (el.dataset.type || '') === target.typeId) {
        el.focus();
        return;
      }
    }
  }

  function renderParcels(sheet, locked) {
    parcelChipsEl.innerHTML = (sheet.parcelCodes || []).map((code) => `<span class="isf-parcel-chip">${escapeHtml(code)}</span>`).join('');
    editParcelsLink.style.pointerEvents = locked ? 'none' : 'auto';
    editParcelsLink.classList.toggle('text-muted', locked);
  }

  function renderUnsheetedBanner(sheet, locked) {
    const unsheeted = SparkzStore.getUnsheetedParcels();
    if (!unsheeted.length) { unsheetedBanner.hidden = true; return; }
    unsheetedBanner.hidden = false;
    unsheetedText.textContent = `These parcels aren’t on any ISF sheet: ${unsheeted.map((b) => escapeHtml(b.code)).join(', ')}`;
    unsheetedButtons.innerHTML = unsheeted.map((b) =>
      `<button type="button" class="btn btn-sm btn-light-soft${locked ? ' disabled' : ''}" data-add-parcel="${escapeHtml(b.code)}">${escapeHtml('Add ' + b.code)}</button>`,
    ).join('');
    unsheetedButtons.querySelectorAll('button[data-add-parcel]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        if (locked) return;
        const code = btn.dataset.addParcel;
        const sheet = findSheet(activeId);
        const codes = [...(sheet.parcelCodes || []), code];
        SparkzStore.updateIsfSheet(sheet.id, { parcelCodes: codes });
        render();
      });
    });
  }

  /* ---------- modal: parcel multi-select ---------- */

  /* Whether archived parcels are currently revealed in the picker (untickable). */
  let archivedRevealed = false;

  /* Renders the parcel dropdown menu: non-archived parcels not already on
     another sheet, grouped by prefix. When archived parcels are revealed they
     show as untickable (disabled) checkboxes. The menu stays open when a
     checkbox is clicked (data-bs-auto-close="outside"). */
  const renderParcelPicker = (sheetId, selected = [], disabled = false) => {
    const { available, archived } = SparkzStore.getParcelPickerParcels(sheetId);
    const items = archivedRevealed ? [...available, ...archived] : available;
    if (!items.length) {
      modalParcels.innerHTML = '<p class="text-muted small p-2">No parcels yet — create one in Add Orders first.</p>';
      return;
    }
    const prefixes = SparkzStore.getPrefixes().map((p) => p.prefix);
    const byPrefix = {};
    items.forEach((b) => { if (!byPrefix[b.prefix]) byPrefix[b.prefix] = []; byPrefix[b.prefix].push(b); });
    let html = '';
    prefixes.forEach((prefix) => {
      const group = byPrefix[prefix] || [];
      if (!group.length) return;
      html += `<li><span class="dropdown-header text-muted small mx-2 mb-2">${escapeHtml(prefix)}</span></li>`;
      group.forEach((item) => {
        const checked = selected.includes(item.code);
        const untickable = item.archived || disabled;
        const checkboxId = `parcel-picker-${item.code}`;
        html += `<li><label class="dropdown-item d-flex align-items-center gap-2 py-2 mb-0" for="${checkboxId}"><input type="checkbox" id="${checkboxId}" value="${escapeHtml(item.code)}"${checked ? ' checked' : ''}${untickable ? ' disabled' : ''}><span>${escapeHtml(item.code)}${item.archived ? ' <span class="archived-badge">Archived</span>' : ''}</span></label></li>`;
      });
    });
    if (archived.length && !archivedRevealed) {
      html += `<li><button type="button" class="dropdown-item" data-action="show-archived">Show archived parcels…</button></li>`;
    } else if (archived.length && archivedRevealed) {
      html += `<li><button type="button" class="dropdown-item" data-action="hide-archived">Hide archived parcels</button></li>`;
    }
    modalParcels.innerHTML = html;
  };

  const renderModalParcelChips = () => {
    modalParcelChipsEl.innerHTML = modalSelected.map((code) => `
      <span class="isf-parcel-chip d-inline-flex align-items-center gap-1">${escapeHtml(code)}
        <button type="button" class="btn btn-link text-danger p-0 text-decoration-none small" data-action="remove-parcel" data-code="${escapeHtml(code)}" aria-label="Remove parcel ${escapeHtml(code)}">×</button>
      </span>`).join('');
  };

  const renderParcelToggleText = () => {
    const joined = modalSelected.join(', ');
    modalParcelToggle.textContent = modalSelected.length
      ? (joined.length <= 36 ? joined : `${modalSelected.length} parcels selected`)
      : 'Select parcels';
  };

  /* ---------- modal: ISF rates per item type ---------- */

  /* Rates for a brand-new sheet: prefill from the most recent sheet's rates,
     types missing from it blank. */
  const lastSheetRates = () => {
    const last = (SparkzStore.getIsfSheets() || [])[0];
    return last && last.rates ? last.rates : {};
  };

  const renderRateInputs = (sheet, disabled) => {
    const types = SparkzStore.getIsfTypes();
    const rates = sheet ? (sheet.rates || {}) : lastSheetRates();
    let html = '';
    types.forEach((type) => {
      const value = rates[type.id] == null ? '' : String(rates[type.id]);
      html += `
        <div class="col-12 col-sm-6">
          <label class="form-label small mb-1">${escapeHtml(type.label)}</label>
          <div class="input-group"><span class="input-group-text">₱</span><input type="number" min="0" step="0.01" class="form-control" data-type="${escapeHtml(type.id)}" value="${escapeHtml(value)}" placeholder="0.00"${disabled ? ' disabled' : ''}><span class="input-group-text">/ item</span></div>
        </div>`;
    });
    modalRateFieldsEl.innerHTML = html;
  };

  /* ---------- render ---------- */
  /* Returns true if sheet view was shown, false if empty state (no sheets) */

  function render() {
    loadSheets();
    activeId = resolveActiveId();
    const keep = populateSelect(activeId);

    if (!keep) {
      view.classList.add('d-none');
      emptyNoSheets.classList.remove('d-none');
      menuBtn.classList.add('d-none');
      sheetSelect.classList.add('d-none');
      newSheetBtn.classList.add('d-none');
      shareBtn.classList.add('d-none');
      document.getElementById('isfPhotosSection').innerHTML = '';
      /* Hide skeleton on first render (no sheets path) */
      if (firstRender) {
        skeleton.innerHTML = '';
        skeleton.classList.add('d-none');
        skeleton.setAttribute('aria-hidden', 'true');
      }
      return false;
    }
    activeId = keep;
    saveLast(activeId);
    emptyNoSheets.classList.add('d-none');
    view.classList.remove('d-none');
    if (!sessionStorage.getItem('sz-motion-seen')) {
      view.classList.add('sz-animate-in');
      sessionStorage.setItem('sz-motion-seen', '1');
    }
    menuBtn.classList.remove('d-none');
    sheetSelect.classList.remove('d-none');
    newSheetBtn.classList.remove('d-none');
    shareBtn.classList.remove('d-none');

    /* Hide skeleton on first render (sheet view path) */
    if (firstRender) {
      skeleton.innerHTML = '';
      skeleton.classList.add('d-none');
      skeleton.setAttribute('aria-hidden', 'true');
    }

    const sheet = findSheet(activeId);
    sheetTitleEl.textContent = sheet.title;
    const meta = [];
    if (sheet.dop) meta.push(`ISF DoP ${sheet.dop}`);
    meta.push(sheet.locked ? 'Locked' : 'Open');
    meta.push((sheet.parcelCodes || []).length ? `${(sheet.parcelCodes || []).length} parcels` : '0 parcels');
    sheetMetaEl.textContent = meta.join(' · ');
    renderMenu(sheet);
    noteAlert.classList.toggle('d-none', !sheet.note);
    noteAlert.innerHTML = `<i class="bi bi-info-circle" aria-hidden="true"></i>${escapeHtml(sheet.note)}`;

    const entries = SparkzStore.getEntries();
    const locked = Boolean(sheet.locked);
    const viewData = locked && sheet.snapshot ? sheet.snapshot : SparkzStore.computeIsfSheet(sheet, entries);

    renderParcels(sheet, locked);
    renderUnsheetedBanner(sheet, locked);
    renderPhotos(sheet);
    renderStats(viewData.totals);
    buyersCountEl.textContent = `${viewData.totals.buyerCount} buyer${viewData.totals.buyerCount === 1 ? '' : 's'}`;

    /* All-paid nudge: offer to archive the sheet's parcels, once per transition
       into the all-paid state (remembered in sessionStorage so it doesn't spam).
       Never offered when every parcel is already archived. */
    const sheetCodes = sheet.parcelCodes || [];
    const allPaid = viewData.rows.length > 0 && viewData.rows.every((r) => r.status === 'Paid');
    const canArchive = sheetCodes.some((c) => !SparkzStore.isArchived(c));
    const allPaidKey = `sparkz-hub:isf-allpaid:${activeId}`;
    if (allPaid && canArchive && sessionStorage.getItem(allPaidKey) === null) {
      showToast(`All paid. Archive these ${sheetCodes.length} parcels?`, {
        variant: 'dark',
        action: {
          label: 'Archive',
          onClick: () => {
            const toArchive = sheetCodes.filter((c) => !SparkzStore.isArchived(c));
            const changed = SparkzStore.archiveBatches(toArchive);
            sessionStorage.setItem(allPaidKey, 'dismissed');
            render();
            showToast(`${changed.length} parcel${changed.length === 1 ? '' : 's'} archived.`, {
              variant: 'dark',
              delay: 6000,
              action: {
                label: 'Undo',
                onClick: () => {
                  const back = SparkzStore.unarchiveBatches(changed);
                  render();
                  showToast(back.length ? 'Undid.' : 'Nothing to undo.');
                },
              },
            });
          },
        },
      });
      sessionStorage.setItem(allPaidKey, '1');
    } else if (!allPaid || !canArchive) {
      sessionStorage.removeItem(allPaidKey);
    }

    missingRatesAlert.classList.toggle('d-none', !viewData.totals.missingRates.length);
    missingRatesAlert.textContent = viewData.totals.missingRates.map((m) => `${m.label} has ${m.qty} items but no rate`).join('  ·  ');

    const focusTarget = captureFocus();
    const scroll = tableWrap.scrollTop;
    renderTable(viewData, locked);
    tableWrap.scrollTop = scroll;
    restoreFocus(focusTarget);

    const hasBuyers = viewData.rows.length > 0;
    tableEl.classList.toggle('d-none', !hasBuyers);
    emptySheet.classList.toggle('d-none', hasBuyers);

    /* First-render: count-up stat tiles (runs once when content has .sz-animate-in) */
    if (firstRender && view.classList.contains('sz-animate-in')) {
      firstRender = false;
      Sparkz.countUp(document.getElementById('statBuyers'));
      Sparkz.countUp(document.getElementById('statPCs'));
      Sparkz.countUp(document.getElementById('statTotalIsf'));
      Sparkz.countUp(document.getElementById('statCollectedIsf'));
      Sparkz.countUp(document.getElementById('statOutstandingIsf'));
    }

    return true;
  }

  /* ---------- sheet actions ---------- */

  sheetSelect.addEventListener('change', (event) => {
    activeId = event.target.value || null;
    render();
  });

  const toggleLock = () => {
    const wasLocked = Boolean(findSheet(activeId)?.locked);
    const ok = wasLocked ? SparkzStore.unlockIsfSheet(activeId) : SparkzStore.lockIsfSheet(activeId);
    if (!ok) return;
    showToast(wasLocked ? 'Sheet unlocked.' : 'Sheet locked.');
    render();
  };

  const doExport = () => {
    const sheet = findSheet(activeId);
    if (!sheet) return;
    const entries = SparkzStore.getEntries();
    const locked = Boolean(sheet.locked);
    const viewData = locked && sheet.snapshot ? sheet.snapshot : SparkzStore.computeIsfSheet(sheet, entries);
    const headers = ['Username', ...viewData.types.flatMap((t) => [`${t.label} qty`, `${t.label} total`]), 'Remarks', 'Total', 'Status'];
    const rows = [headers];
    viewData.rows.forEach((row) => {
      const vals = [row.username];
      row.rates.forEach((r) => {
        vals.push(String(r.qty));
        vals.push(r.boxTotal === null ? '' : r.boxTotal.toFixed(2));
      });
      vals.push(row.remarks, row.total.toFixed(2), row.status);
      rows.push(vals);
    });
    const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${safeTitle(sheet.title)}.csv` });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('ISF sheet exported as CSV.');
  };

  /* Lazy-load ExcelJS from the CDN on first Excel export (not on page load).
     Resolves to the ExcelJS global, or rejects when the script fails to load. */
  let exceljsPromise = null;
  const loadExceljs = () => {
    if (exceljsPromise) return exceljsPromise;
    exceljsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
      script.onload = () => resolve(window.exceljs || window.ExcelJS);
      script.onerror = () => {
        exceljsPromise = null; // allow a retry when the connection recovers
        reject(new Error('Couldn\'t load the Excel exporter.'));
      };
      document.head.appendChild(script);
    });
    return exceljsPromise;
  };

  const doXlsxExport = async () => {
    const sheet = findSheet(activeId);
    if (!sheet) return;
    let ExcelJS;
    try {
      ExcelJS = await loadExceljs();
    } catch {
      showToast("Couldn't load the Excel exporter. Check your internet connection.", { variant: 'danger' });
      return;
    }
    if (!ExcelJS) {
      showToast("Couldn't load the Excel exporter. Check your internet connection.", { variant: 'danger' });
      return;
    }
    try {
      const entries = SparkzStore.getEntries();
      const locked = Boolean(sheet.locked);
      const viewData = locked && sheet.snapshot ? sheet.snapshot : SparkzStore.computeIsfSheet(sheet, entries);
      const byCode = new Map(photos.map((p) => [p.order_code, p]));
      const photosMap = {};
      const skipped = [];
      await Promise.all((sheet.parcelCodes || []).map(async (code) => {
        const entry = byCode.get(code);
        if (!entry) return;
        let extension = 'jpeg';
        if (entry.mime === 'image/png') extension = 'png';
        else if (entry.mime && entry.mime !== 'image/jpeg') { skipped.push(code); return; }
        try {
          const res = await fetch(`/api/photos/${encodeURIComponent(code)}`, { credentials: 'same-origin' });
          if (!res.ok) { skipped.push(code); return; }
          const buffer = await res.arrayBuffer();
          let width = entry.width;
          let height = entry.height;
          if (!width || !height) {
            const bitmap = await createImageBitmap(new Blob([buffer]));
            width = bitmap.width;
            height = bitmap.height;
            bitmap.close();
          }
          if (width > 0 && height > 0) photosMap[code] = { buffer, extension, width, height };
          else skipped.push(code);
        } catch { skipped.push(code); }
      }));

      const workbook = SparkzIsfExport.buildWorkbook(ExcelJS, sheet, viewData, entries, {
        normalizeUsername: SparkzStore.normalizeUsername,
        photos: photosMap,
      });
      const xlsxBuffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([xlsxBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: `${safeTitle(sheet.title)}.xlsx` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('ISF sheet exported as Excel.');
      if (skipped.length) {
        showToast('Exported, but couldn\'t load photos for: ' + skipped.map(escapeHtml).join(', ') + '.');
      }
    } catch (error) {
      console.error(error);
      showToast("Couldn't build the Excel file: " + error.message, { variant: 'danger' });
    }
  };

  const safeTitle = (title) => String(title).replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'isf-sheet';

  const prepareDelete = () => {
    const sheet = findSheet(activeId);
    document.getElementById('isfConfirmBody').textContent = `Delete “${escapeHtml(sheet.title)}”? This cannot be undone.`;
    confirmModal.show();
  };

  confirmBtn.addEventListener('click', () => {
    confirmModal.hide();
    const action = confirmAction;
    confirmAction = null;
    if (!activeId) return;
    if (action === 'regenerate') {
      const sheet = findSheet(activeId);
      if (!sheet) return;
      SparkzStore.regenerateIsfShareToken(sheet.id);
      showToast('Link regenerated.');
      /* regenerateIsfShareToken mutates the store; reload the sheets cache so
         openShare() shows the new link immediately. */
      loadSheets();
      if (shareModalEl.classList.contains('show')) openShare();
      return;
    }
    SparkzStore.deleteIsfSheet(activeId);
    showToast('ISF sheet deleted.');
    render();
  });

  /* ---------- share (public read-only link) ---------- */

  const openShare = () => {
    const sheet = findSheet(activeId);
    if (!sheet) return;
    const enabled = Boolean(sheet.shareEnabled);
    shareToggle.checked = enabled;
    shareLinkGroup.classList.toggle('d-none', !enabled);
    shareOff.classList.toggle('d-none', enabled);
    shareLink.value = enabled ? `${window.location.origin}/isf/${sheet.shareToken}` : '';
    shareModal.show();
  };

  shareBtn.addEventListener('click', openShare);

  shareToggle.addEventListener('change', () => {
    const sheet = findSheet(activeId);
    if (!sheet) return;
    if (!SparkzStore.setIsfSharing(activeId, shareToggle.checked)) {
      shareToggle.checked = !shareToggle.checked;
      return;
    }
    showToast(shareToggle.checked ? 'Sharing enabled — link is live.' : 'Sharing disabled.');
    /* setIsfSharing mutates the store; the local `sheets` clone is stale, so
       reload it before openShare() reads shareEnabled / shareToken. */
    loadSheets();
    openShare();
  });

  shareCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareLink.value);
      shareCopy.textContent = 'Copied!';
      showToast('Link copied.');
      setTimeout(() => { shareCopy.textContent = 'Copy'; }, 1500);
    } catch {
      showToast("Couldn't copy the link.", { variant: 'danger' });
    }
  });

  shareOpen.addEventListener('click', () => {
    if (!shareLink.value) return;
    window.open(shareLink.value, '_blank', 'noopener');
  });

  shareRegen.addEventListener('click', () => {
    shareModal.hide();
    document.getElementById('isfConfirmBody').textContent = 'Regenerate the share link? The old link will stop working.';
    confirmAction = 'regenerate';
    confirmModal.show();
  });

  /* ---------- post to Discord ---------- */

  const LONG_MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  const postDiscordBtn = document.getElementById('isfPostDiscord');
  const postDiscordModalEl = document.getElementById('isfPostDiscordModal');
  const postDiscordModal = new bootstrap.Modal(postDiscordModalEl);
  const postDiscordAlreadyAnnounced = document.getElementById('isfPostDiscordAlreadyAnnounced');
  const postDiscordAlreadyAnnouncedAt = document.getElementById('isfPostDiscordAnnouncedAt');
  const postDiscordConfirmReannounce = document.getElementById('isfPostDiscordConfirmReannounce');
  const postDiscordShareWarning = document.getElementById('isfPostDiscordShareWarning');
  const postDiscordEnableSharing = document.getElementById('isfPostDiscordEnableSharing');
  const postDiscordNotConfigured = document.getElementById('isfPostDiscordNotConfigured');
  const postDiscordParcels = document.getElementById('isfPostDiscordParcels');
  const postDiscordDueDate = document.getElementById('isfPostDiscordDueDate');
  const postDiscordNoteCb = document.getElementById('isfPostDiscordNote');
  const postDiscordMentionHereCb = document.getElementById('isfPostDiscordMentionHere');
  const postDiscordMessage = document.getElementById('isfPostDiscordMessage');
  const postDiscordCharCount = document.getElementById('isfPostDiscordCharCount');
  const postDiscordCharWarn = document.getElementById('isfPostDiscordCharWarn');
  const postDiscordResetMsg = document.getElementById('isfPostDiscordResetMsg');
  const postDiscordPreview = document.getElementById('isfPostDiscordPreview');
  const postDiscordSend = document.getElementById('isfPostDiscordSend');
  const postDiscordSending = document.getElementById('isfPostDiscordSending');

  let postDiscordConfigured = false;
  let postDiscordUserEdited = false;
  let postDiscordReannounceConfirmed = false;
  let postDiscordSelectedParcels = new Set();
  let postDiscordSheet = null;

  async function loadDiscordConfigured() {
    try {
      const res = await fetch('/api/discord', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        postDiscordConfigured = Boolean(data.configured);
        postDiscordBtn.classList.toggle('d-none', !postDiscordConfigured);
      }
    } catch {
      postDiscordBtn.classList.add('d-none');
    }
  }

  function dueDateText(dop) {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dop ?? ''));
    if (!parts) return dop || 'TBA';
    return `${LONG_MONTHS[Number(parts[2]) - 1].toUpperCase()} ${Number(parts[3])}, ${parts[1]}, 11:59 pm`;
  }

  function renderParcelChips(parcelCodes) {
    postDiscordParcels.innerHTML = '';
    parcelCodes.forEach((code) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'btn btn-sm' + (postDiscordSelectedParcels.has(code) ? ' btn-outline-secondary' : ' btn-light-soft');
      chip.textContent = code;
      chip.addEventListener('click', () => {
        if (postDiscordSelectedParcels.has(code)) postDiscordSelectedParcels.delete(code);
        else postDiscordSelectedParcels.add(code);
        renderParcelChips(parcelCodes);
        if (!postDiscordUserEdited) renderPostDiscordMessage();
      });
      postDiscordParcels.appendChild(chip);
    });
  }

  function updatePostDiscordCharCount() {
    const len = postDiscordMessage.value.length;
    postDiscordCharCount.textContent = String(len);
    const tooLong = len > 2000;
    postDiscordCharWarn.classList.toggle('d-none', !tooLong);
    postDiscordSend.disabled = tooLong || !postDiscordConfigured || !postDiscordHasLink() || (postDiscordSheet.announcedAt && !postDiscordReannounceConfirmed);
    postDiscordPreview.textContent = postDiscordMessage.value;
  }

  function postDiscordHasLink() {
    return Boolean(postDiscordSheet && postDiscordSheet.shareEnabled && postDiscordSheet.shareToken);
  }

  function postDiscordSheetLink() {
    if (!postDiscordHasLink()) return '—';
    return `${window.location.origin}/isf/${postDiscordSheet.shareToken}`;
  }

  function renderPostDiscordMessage() {
    if (!postDiscordSheet) return;

    const settings = SparkzStore.getSettings();
    const methods = (settings.paymentMethods || []).filter((m) => m.enabled);
    const paymentMethods = SparkzStore.formatPaymentMethods(settings);

    const selectedParcels = [...postDiscordSelectedParcels].length
      ? [...postDiscordSelectedParcels].join(', ')
      : '—';

    const due = postDiscordDueDate.value.trim() || dueDateText(postDiscordSheet.dop) || 'TBA';

    const values = {
      '{sheet_title}': postDiscordSheet.title,
      '{due_date}': due,
      '{dop}': postDiscordSheet.dop || 'TBA',
      '{parcels}': selectedParcels,
      '{payment_methods}': paymentMethods,
      '{sheet_link}': postDiscordSheetLink(),
    };

    let text = SparkzStore.renderDiscordTemplate(
      settings.discordTemplate || SparkzStore.DEFAULT_DISCORD_TEMPLATE,
      values
    );

    if (postDiscordNoteCb.checked && postDiscordSheet.note) {
      text += '\n' + postDiscordSheet.note;
    }

    if (postDiscordMentionHereCb.checked) {
      text = '@here ' + text;
    }

    if (!postDiscordUserEdited) {
      postDiscordMessage.value = text;
    }
    updatePostDiscordCharCount();
  }

  function openPostDiscordModal() {
    postDiscordSheet = findSheet(activeId);
    if (!postDiscordSheet) return;

    postDiscordUserEdited = false;
    postDiscordReannounceConfirmed = false;
    postDiscordSelectedParcels = new Set(postDiscordSheet.parcelCodes || []);

    postDiscordResetMsg.classList.add('d-none');
    postDiscordMentionHereCb.checked = false;

    const settings = SparkzStore.getSettings();
    postDiscordDueDate.value = dueDateText(postDiscordSheet.dop);

    renderParcelChips([...postDiscordSheet.parcelCodes || []]);
    renderPostDiscordMessage();

    // Not configured
    postDiscordNotConfigured.classList.toggle('d-none', postDiscordConfigured);
    postDiscordSend.disabled = !postDiscordConfigured;

    // Already announced
    const announcedAt = postDiscordSheet.announcedAt;
    if (announcedAt) {
      postDiscordAlreadyAnnouncedAt.textContent = announcedAt;
      postDiscordAlreadyAnnounced.classList.remove('d-none');
      postDiscordSend.disabled = true;
    } else {
      postDiscordAlreadyAnnounced.classList.add('d-none');
    }

    // Sharing / link
    if (postDiscordHasLink()) {
      postDiscordShareWarning.classList.add('d-none');
    } else {
      postDiscordShareWarning.classList.remove('d-none');
      postDiscordSend.disabled = true;
    }

    postDiscordModal.show();
  }

  postDiscordBtn.addEventListener('click', openPostDiscordModal);

  postDiscordDueDate.addEventListener('input', () => {
    if (!postDiscordUserEdited) renderPostDiscordMessage();
  });

  postDiscordNoteCb.addEventListener('change', () => {
    if (!postDiscordUserEdited) renderPostDiscordMessage();
  });

  postDiscordMentionHereCb.addEventListener('change', () => {
    if (!postDiscordUserEdited) renderPostDiscordMessage();
  });

  postDiscordMessage.addEventListener('input', () => {
    postDiscordUserEdited = true;
    postDiscordResetMsg.classList.remove('d-none');
    updatePostDiscordCharCount();
  });

  postDiscordResetMsg.addEventListener('click', (event) => {
    event.preventDefault();
    postDiscordUserEdited = false;
    postDiscordResetMsg.classList.add('d-none');
    renderPostDiscordMessage();
  });

  postDiscordConfirmReannounce.addEventListener('click', () => {
    postDiscordReannounceConfirmed = true;
    postDiscordAlreadyAnnounced.classList.add('d-none');
    postDiscordSend.disabled = !postDiscordConfigured || !postDiscordHasLink() || (postDiscordMessage.value.length > 2000);
  });

  postDiscordEnableSharing.addEventListener('click', async () => {
    const result = SparkzStore.setIsfSharing(activeId, true);
    if (!result) return;
    loadSheets();
    postDiscordSheet = findSheet(activeId);
    if (!postDiscordSheet) return;
    postDiscordSelectedParcels = new Set(postDiscordSheet.parcelCodes || []);
    renderParcelChips([...postDiscordSheet.parcelCodes || []]);
    postDiscordShareWarning.classList.add('d-none');
    renderPostDiscordMessage();
    postDiscordSend.disabled = !postDiscordConfigured || (postDiscordMessage.value.length > 2000);
    showToast('Sharing enabled — link is live.');
  });

  postDiscordSend.addEventListener('click', async () => {
    const message = postDiscordMessage.value;
    if (!message || !postDiscordConfigured) return;

    postDiscordSend.disabled = true;
    postDiscordSending.classList.remove('d-none');

    try {
      const res = await fetch('/api/discord/post', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sheetId: activeId,
          message,
          mentionHere: postDiscordMentionHereCb.checked,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        if (data.announcedAt) {
          SparkzStore.setIsfAnnouncedAt(activeId, data.announcedAt);
          loadSheets();
        }
        postDiscordModal.hide();
        const extra = data.recorded ? '' : ' (announcement not recorded in app state)';
        showToast(`ISF sheet posted to Discord (${data.parcelCount ?? 0} parcels announced).${extra}`);
      } else {
        postDiscordSend.disabled = false;
        postDiscordSending.classList.add('d-none');
        showToast('Failed to post to Discord: ' + (data.error || 'unknown error'), { variant: 'danger' });
      }
    } catch {
      postDiscordSend.disabled = false;
      postDiscordSending.classList.add('d-none');
      showToast('Failed to post to Discord.', { variant: 'danger' });
    }
  });

  loadDiscordConfigured();

  menuList.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    bootstrap.Dropdown.getInstance(menuBtn)?.hide();
    if (btn.id === 'menuEdit') openModal();
    else if (btn.id === 'menuLock') toggleLock();
    else if (btn.id === 'menuXlsx') doXlsxExport();
    else if (btn.id === 'menuCsv') doExport();
    else if (btn.id === 'menuArchive') archiveParcelsOnSheet();
    else if (btn.id === 'menuDelete') prepareDelete();
  });

  /* Archive every not-yet-archived parcel on this sheet. Works on locked
     sheets too — archiving never requires an open sheet. */
  function archiveParcelsOnSheet() {
    const sheet = findSheet(activeId);
    if (!sheet) return;
    const codes = sheet.parcelCodes || [];
    const toArchive = codes.filter((c) => !SparkzStore.isArchived(c));
    if (!toArchive.length) { showToast('All parcels on this sheet are already archived.'); return; }
    showConfirm({
      title: 'Archive parcels on this sheet?',
      body: `This archives <strong>${toArchive.length}</strong> parcel${toArchive.length === 1 ? '' : 's'} on “${escapeHtml(sheet.title)}”.`,
      label: 'Archive parcels',
      onConfirm: () => {
        const changed = SparkzStore.archiveBatches(toArchive);
        render();
        showToast(`${changed.length} parcel${changed.length === 1 ? '' : 's'} archived.`, {
          variant: 'dark',
          delay: 6000,
          action: {
            label: 'Undo',
            onClick: () => {
              const back = SparkzStore.unarchiveBatches(changed);
              render();
              showToast(back.length ? 'Undid.' : 'Nothing to undo.');
            },
          },
        });
      },
    });
  }

  /* Delete moved into the ⋮ menu only (removed from the buyers card). */

  newSheetBtn.addEventListener('click', () => openModal());
  newSheetFromEmptyBtn.addEventListener('click', () => openModal());

  /* ---------- new / edit sheet modal ---------- */

  const openModal = (sheet = null) => {
    editingSheet = sheet;
    const locked = Boolean(sheet && sheet.locked);
    modalId.value = sheet ? sheet.id : '';
    modalTitle.value = sheet ? sheet.title : `ISF sheet ${today()}`;
    modalDop.value = sheet ? sheet.dop : '';
    modalNote.value = sheet ? sheet.note : '';
    /* Edited sheets keep their own parcels ticked even if archived; new sheets
       start with no pre-ticked parcels. */
    modalSelected = sheet ? sheet.parcelCodes.slice() : [];
    renderParcelPicker(sheet ? sheet.id : null, modalSelected, locked);
    renderModalParcelChips();
    renderParcelToggleText();
    renderRateInputs(sheet, locked);
    parcelError.classList.add('d-none');
    rateError.classList.add('d-none');
    modal.show();
    modalTitle.focus();
  };

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const title = modalTitle.value.trim();
    const dop = modalDop.value;
    const note = modalNote.value.trim();
    if (!title) { modalTitle.focus(); return; }
    if (modalSelected.length === 0) { parcelError.classList.remove('d-none'); return; }
    parcelError.classList.add('d-none');

    const rates = {};
    let rateInvalid = null;
    modalRateFieldsEl.querySelectorAll('input[data-type]').forEach((input) => {
      const raw = input.value.trim();
      if (raw === '') { rates[input.dataset.type] = null; return; }
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0) { rateInvalid = input; return; }
      rates[input.dataset.type] = num;
    });
    if (rateInvalid) {
      rateError.textContent = Number(rateInvalid.value) < 0 ? 'Rate can’t be negative.' : 'Enter a valid number.';
      rateError.classList.remove('d-none');
      rateInvalid.focus();
      return;
    }
    rateError.classList.add('d-none');

    const payload = { title, dop, parcelCodes: modalSelected.slice(), note, rates };
    if (editingSheet) {
      SparkzStore.updateIsfSheet(editingSheet.id, payload);
      showToast('ISF sheet saved.');
    } else {
      const created = SparkzStore.createIsfSheet(payload);
      activeId = created.id;
      showToast('ISF sheet created.');
    }
    editingSheet = null;
    modalSelected = [];
    modal.hide();
    render();
  });

  /* Keep the parcel picker, chips and toggle in sync while the modal is open. */
  form.addEventListener('change', (event) => {
    if (!event.target.matches('#isfSheetParcels input[type=checkbox]')) return;
    const code = event.target.value;
    if (event.target.checked) {
      if (!modalSelected.includes(code)) modalSelected.push(code);
    } else {
      modalSelected = modalSelected.filter((c) => c !== code);
    }
    renderModalParcelChips();
    renderParcelToggleText();
  });

  form.addEventListener('click', (event) => {
    const reveal = event.target.closest('[data-action="show-archived"], [data-action="hide-archived"]');
    if (reveal) {
      /* Re-rendering replaces the menu's innerHTML mid-click, which makes
         Bootstrap's document-level click listener see a detached target and
         close the dropdown. Stop propagation and re-open after re-render. */
      event.preventDefault();
      event.stopPropagation();
      archivedRevealed = reveal.dataset.action === 'show-archived';
      renderParcelPicker(editingSheet ? editingSheet.id : null, modalSelected, Boolean(editingSheet?.locked));
      renderModalParcelChips();
      renderParcelToggleText();
      /* Keep the picker open across the re-render (show() is a no-op when open). */
      bootstrap.Dropdown.getInstance(document.getElementById('isfParcelToggle'))?.show();
      return;
    }
    const remove = event.target.closest('[data-action="remove-parcel"]');
    if (!remove) return;
    event.preventDefault();
    if (editingSheet && Boolean(findSheet(editingSheet.id)?.locked)) return;
    modalSelected = modalSelected.filter((c) => c !== remove.dataset.code);
    modalParcels.querySelectorAll('input[type=checkbox]').forEach((input) => {
      input.checked = input.value !== remove.dataset.code;
    });
    renderModalParcelChips();
    renderParcelToggleText();
  });

  /* ---------- row editing (instant save, no toast per keystroke) ---------- */

  document.getElementById('isfRows').addEventListener('input', (event) => {
    if (!activeId) return;
    const input = event.target.closest('[data-field]');
    if (!input) return;
    const row = input.closest('[data-key]');
    if (!row) return;
    const key = row.dataset.key;
    const field = input.dataset.field;
    if (field === 'qty') {
      const v = Number(input.value);
      const patch = v === '' || !Number.isFinite(v) || v < 0 ? null : v;
      SparkzStore.setIsfRow(activeId, key, { qtyOverrides: { [input.dataset.type]: patch } });
    } else if (field === 'remarks') {
      SparkzStore.setIsfRow(activeId, key, { remarks: input.value });
    } else if (field === 'status') {
      SparkzStore.setIsfRow(activeId, key, { status: input.value });
    }
    render();
  });

  document.getElementById('isfRows').addEventListener('click', (event) => {
    if (!activeId) return;
    const btn = event.target.closest('[data-action="reset-qty"]');
    if (!btn) return;
    const row = btn.closest('[data-key]');
    SparkzStore.setIsfRow(activeId, row.dataset.key, { qtyOverrides: { [btn.dataset.type]: null } });
    render();
  });

  editParcelsLink.addEventListener('click', (event) => {
    event.preventDefault();
    if (Boolean(findSheet(activeId)?.locked)) return;
    openModal(findSheet(activeId));
  });

  /* ---------- parcel photos (own server table, not app state) ---------- */

  function renderPhotos(sheet) {
    const container = document.getElementById('isfPhotosSection');
    container.innerHTML = '';
    const codes = (sheet && sheet.parcelCodes) || [];
    if (!codes.length) {
      const p = document.createElement('p');
      p.className = 'text-muted small';
      p.textContent = 'No parcels on this sheet.';
      container.appendChild(p);
      return;
    }

    const section = document.createElement('div');
    section.className = 'isf-photos';

    const heading = document.createElement('h2');
    heading.className = 'h5 fw-semibold mb-3';
    heading.textContent = 'Parcel photos';
    section.appendChild(heading);

    const byCode = new Map(photos.map((p) => [p.order_code, p]));
    codes.forEach((code) => {
      const photo = byCode.get(code);

      const tile = document.createElement('div');
      tile.className = 'isf-photo-tile';
      tile.dataset.code = code;

      const codeEl = document.createElement('div');
      codeEl.className = 'isf-photo-code';
      codeEl.textContent = code;
      tile.appendChild(codeEl);

      const thumb = document.createElement('div');
      thumb.className = 'isf-photo-thumb';
      if (photo) {
        const img = document.createElement('img');
        img.src = `/api/photos/${encodeURIComponent(code)}?v=${encodeURIComponent(photo.updated_at)}`;
        img.alt = `Photo for ${code}`;
        img.decoding = 'async';
        img.loading = 'lazy';
        thumb.appendChild(img);
      } else {
        const empty = document.createElement('div');
        empty.className = 'isf-photo-empty';
        empty.textContent = 'No photo yet';
        thumb.appendChild(empty);
      }
      tile.appendChild(thumb);

      const actions = document.createElement('div');
      actions.className = 'isf-photo-actions';

      const uploadBtn = document.createElement('button');
      uploadBtn.type = 'button';
      uploadBtn.className = 'btn btn-sm btn-primary';
      uploadBtn.textContent = photo ? 'Replace photo' : 'Upload photo';
      uploadBtn.addEventListener('click', () => {
        pendingUploadCode = code;
        fileInput.value = '';
        fileInput.click();
      });
      actions.appendChild(uploadBtn);

      if (photo) {
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn btn-sm btn-outline-danger';
        removeBtn.textContent = 'Remove';
        removeBtn.addEventListener('click', () => {
          showConfirm({
            title: 'Remove photo?',
            body: `Remove the photo for "${code}"? This cannot be undone.`,
            label: 'Remove',
            html: false,
            onConfirm: () => handleRemovePhoto(code),
          });
        });
        actions.appendChild(removeBtn);
      }

      tile.appendChild(actions);

      const status = document.createElement('span');
      status.className = 'isf-photo-status';
      status.setAttribute('aria-live', 'polite');
      tile.appendChild(status);

      section.appendChild(tile);
    });

    container.appendChild(section);
  }

  async function handleUploadPhoto(code) {
    const file = fileInput.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Only image files are accepted.', { variant: 'danger' });
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showToast('Photo is too large (max 15 MB).', { variant: 'danger' });
      return;
    }

    setTileBusy(code, true);
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      let width = bitmap.width;
      let height = bitmap.height;
      if (Math.max(width, height) > 1600) {
        const scale = 1600 / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      bitmap.close();

      let blob = null;
      for (const quality of [0.82, 0.7, 0.6]) {
        blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (!blob || blob.size <= 1000000) break;
      }
      if (!blob || blob.size > 1000000) {
        showToast("Couldn't compress the photo enough. Try a smaller image.", { variant: 'danger' });
        return;
      }

      const res = await fetch(`/api/photos/${encodeURIComponent(code)}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: {
          'content-type': 'image/jpeg',
          'x-width': String(width),
          'x-height': String(height),
        },
        body: blob,
      });
      if (!res.ok) {
        showToast(`Failed to save photo for ${escapeHtml(code)}.`, { variant: 'danger' });
        return;
      }

      await loadPhotos();
      renderPhotos(findSheet(activeId));
      showToast(`Photo saved for ${escapeHtml(code)}.`);
    } catch {
      showToast(`Failed to save photo for ${escapeHtml(code)}.`, { variant: 'danger' });
    } finally {
      setTileBusy(code, false);
      fileInput.value = '';
    }
  }

  async function handleRemovePhoto(code) {
    const res = await fetch(`/api/photos/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    if (!res.ok) {
      showToast(`Failed to remove photo for ${escapeHtml(code)}.`, { variant: 'danger' });
      return;
    }
    await loadPhotos();
    renderPhotos(findSheet(activeId));
    showToast(`Photo removed for ${escapeHtml(code)}.`);
  }

  /* ---------- table rendering ---------- */

  function renderTable(viewData, locked) {
    const thead = document.getElementById('isfThead');
    let th = '<tr><th scope="col" class="text-start">Username</th>';
    viewData.types.forEach((type) => {
      th += `<th scope="col" class="text-end">${escapeHtml(type.label)} qty</th><th scope="col" class="text-end">${escapeHtml(type.label)} total</th>`;
    });
    th += '<th scope="col">Remarks</th><th scope="col" class="text-end">Total</th><th scope="col" class="text-end">Status</th></tr>';
    thead.innerHTML = th;

    let tr = '';
    viewData.rows.forEach((row) => {
      tr += `<tr data-key="${escapeHtml(row.key)}"><th scope="row" class="text-start fw-semibold">${escapeHtml(row.username)}</th>`;
      row.rates.forEach((r) => {
        const mark = r.overridden ? `<span class="qty-mark" title="Qty overridden" aria-label="Overridden qty">●</span>` : '';
        const reset = r.overridden && !locked
          ? `<button type="button" class="btn btn-link text-muted p-0 ms-1" data-action="reset-qty" data-type="${escapeHtml(r.type)}" title="Reset to live qty">reset</button>`
          : '';
        const totalCell = r.boxTotal === null ? '<span class="placeholder-value">—</span>' : formatPeso(r.boxTotal);
        tr += `<td class="text-end">${mark}<input type="number" min="0" step="1" class="form-control form-control-sm" data-field="qty" data-type="${escapeHtml(r.type)}" value="${r.qty}"${locked ? ' disabled' : ''}>${reset}</td><td class="text-end">${totalCell}</td>`;
      });
      tr += `<td><input type="text" class="form-control form-control-sm" data-field="remarks" style="min-width:10rem" value="${escapeHtml(row.remarks)}"></td>` +
        `<td class="text-end">${formatPeso(row.total)}</td>` +
        `<td><select class="form-select form-select-sm" data-field="status" style="min-width:7.5rem">${ISF_STATUSES.map((s) => `<option value="${escapeHtml(s)}"${s === row.status ? ' selected' : ''}>${escapeHtml(s)}</option>`).join('')}</select></td></tr>`;
    });
    document.getElementById('isfRows').innerHTML = tr;

    const tfoot = document.getElementById('isfTfoot');
    const paidCount = viewData.rows.filter((r) => r.status === 'Paid').length;
    let tf = '<tr><td class="fw-semibold text-start">Totals</td>';
    viewData.types.forEach((type) => {
      const t = viewData.totals.byType[type.id] || { qty: 0, boxTotal: 0 };
      tf += `<td class="text-end">${t.qty}</td><td class="text-end">${t.boxTotal === null ? '—' : formatPeso(t.boxTotal)}</td>`;
    });
    tf += `<td></td><td class="text-end fw-semibold">${formatPeso(viewData.totals.grandTotal)}</td><td>${paidCount} of ${viewData.totals.buyerCount} paid</td></tr>`;
    tfoot.innerHTML = tf;
  }

  /* Initial render with error handling */
  try {
    render();
  } catch (err) {
    console.error(err);
    skeleton.innerHTML = '';
    skeleton.classList.add('d-none');
    skeleton.setAttribute('aria-hidden', 'true');
    errorEl.classList.remove('d-none');
  }
}

/* Run init on DOMContentLoaded or immediately if already loaded */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
