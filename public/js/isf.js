/* Sparkz Hub — ISF page.
 *
 * One ISF sheet per shipment: a title, DOP date, parcels and per-item-type ISF
 * rates (PC defaults to ₱20 per item, other types blank). One row per buyer with
 * a qty and total column per item type present in the parcels, ordered by the
 * managed ISF types, plus Remarks/Status and row totals. Rates and parcels are
 * edited in the sheet modal; locked sheets show a frozen snapshot.
 * Rates live on the sheet (sheet.rates, keyed by ISF type id), not in Settings.
 */
document.addEventListener('DOMContentLoaded', async () => {
  await SparkzStore.ready;
  const { formatPeso, escapeHtml, showToast } = Sparkz;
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

  let sheets = [];
  let activeId = null;
  let editingSheet = null;
  let modalSelected = []; // parcel codes picked in the new/edit sheet modal

  const today = () => new Date().toISOString().slice(0, 10);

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

  /* Renders the parcel dropdown menu: checkboxes grouped by prefix, newest
     batch first (same grouping as the old parcel checklist). The menu stays
     open when a checkbox is clicked (data-bs-auto-close="outside"). */
  const renderParcelPicker = (selected = [], disabled = false, unsheetedCodes = [], isNew = false) => {
    const batches = [...SparkzStore.getBatches()].reverse(); // newest first
    if (!batches.length) {
      modalParcels.innerHTML = '<p class="text-muted small p-2">No parcels yet — create one in Add Orders first.</p>';
      return;
    }
    const prefixes = SparkzStore.getPrefixes().map((p) => p.prefix);
    const byPrefix = {};
    batches.forEach((b) => { if (!byPrefix[b.prefix]) byPrefix[b.prefix] = []; byPrefix[b.prefix].push(b.code); });
    let html = '';
    prefixes.forEach((prefix) => {
      const codes = byPrefix[prefix] || [];
      if (!codes.length) return;
      html += `<li><span class="dropdown-header text-muted small mx-2 mb-2">${escapeHtml(prefix)}</span></li>`;
      codes.forEach((code) => {
        const checked = selected.includes(code) || (isNew && unsheetedCodes.includes(code));
        html += `<li><label class="dropdown-item d-flex align-items-center gap-2 py-2 mb-0"><input type="checkbox" value="${escapeHtml(code)}"${checked ? ' checked' : ''}${disabled ? ' disabled' : ''}><span>${escapeHtml(code)}</span></label></li>`;
      });
    });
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
      return;
    }
    activeId = keep;
    saveLast(activeId);
    emptyNoSheets.classList.add('d-none');
    view.classList.remove('d-none');
    menuBtn.classList.remove('d-none');
    sheetSelect.classList.remove('d-none');
    newSheetBtn.classList.remove('d-none');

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
    renderStats(viewData.totals);
    buyersCountEl.textContent = `${viewData.totals.buyerCount} buyer${viewData.totals.buyerCount === 1 ? '' : 's'}`;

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
      const workbook = SparkzIsfExport.buildWorkbook(ExcelJS, sheet, viewData, entries, {
        normalizeUsername: SparkzStore.normalizeUsername,
      });
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: `${safeTitle(sheet.title)}.xlsx` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('ISF sheet exported as Excel.');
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
    if (!activeId) return;
    SparkzStore.deleteIsfSheet(activeId);
    showToast('ISF sheet deleted.');
    render();
  });

  menuList.addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    bootstrap.Dropdown.getInstance(menuBtn)?.hide();
    if (btn.id === 'menuEdit') openModal();
    else if (btn.id === 'menuLock') toggleLock();
    else if (btn.id === 'menuXlsx') doXlsxExport();
    else if (btn.id === 'menuCsv') doExport();
    else if (btn.id === 'menuDelete') prepareDelete();
  });

  /* Delete moved into the ⋮ menu only (removed from the buyers card). */

  newSheetBtn.addEventListener('click', () => openModal());
  newSheetFromEmptyBtn.addEventListener('click', () => openModal());

  /* ---------- new / edit sheet modal ---------- */

  const openModal = (sheet = null) => {
    editingSheet = sheet;
    const isNew = !sheet;
    const locked = Boolean(sheet && sheet.locked);
    const unsheeted = SparkzStore.getUnsheetedParcels();
    const unsheetedCodes = unsheeted.map((b) => b.code);
    modalId.value = sheet ? sheet.id : '';
    modalTitle.value = sheet ? sheet.title : `ISF sheet ${today()}`;
    modalDop.value = sheet ? sheet.dop : '';
    modalNote.value = sheet ? sheet.note : '';
    modalSelected = (sheet ? sheet.parcelCodes : unsheetedCodes).slice();
    renderParcelPicker(modalSelected, locked, unsheetedCodes, isNew);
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

  render();
});
