/* Sparkz Hub — Settings page. Every section loads from and saves to SparkzStore. */
document.addEventListener('DOMContentLoaded', () => {
  const { formatPeso, escapeHtml, showToast } = Sparkz;
  const { DEFAULT_TEMPLATE, TEMPLATE_PLACEHOLDERS } = SparkzStore;
  const settings = SparkzStore.getSettings();

  /* ---------- Section nav highlighting ---------- */
  const navLinks = [...document.querySelectorAll('#settingsNav .nav-link')];
  const setActive = (id) => navLinks.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${id}`));
  const observer = new IntersectionObserver((records) => {
    const visible = records.filter((r) => r.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (visible) setActive(visible.target.id);
  }, { rootMargin: '-10% 0px -60% 0px' });
  navLinks.map((a) => document.querySelector(a.getAttribute('href'))).forEach((s) => s && observer.observe(s));
  setActive((window.location.hash || '#account').slice(1));

  /* ---------- Generic confirm modal ---------- */
  function showConfirm({ title, body, label = 'Continue', onConfirm }) {
    const el = document.getElementById('confirmModal');
    document.getElementById('confirmModalTitle').textContent = title;
    document.getElementById('confirmModalBody').innerHTML = body;
    const btn = document.getElementById('confirmAction');
    btn.textContent = label;
    const modal = new bootstrap.Modal(el);
    btn.onclick = (event) => {
      event.preventDefault();
      modal.hide();
      onConfirm();
    };
    modal.show();
  }

  /* ---------- Profile ---------- */
  const profileForm = document.getElementById('profileForm');
  document.getElementById('profileName').value = settings.profile.name;
  document.getElementById('profileHandle').value = settings.profile.handle;
  document.getElementById('profileEmail').value = settings.profile.email;
  profileForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!profileForm.checkValidity()) {
      profileForm.classList.add('was-validated');
      return;
    }
    SparkzStore.updateSettings({
      profile: {
        name: document.getElementById('profileName').value.trim(),
        handle: document.getElementById('profileHandle').value.trim().replace(/^@+/, ''),
        email: document.getElementById('profileEmail').value.trim(),
      },
    });
    Sparkz.renderShell();
    showToast('Profile saved.');
  });

  /* ---------- Order codes ---------- */
  const prefixTable = document.getElementById('prefixTable');
  const headerRow = prefixTable.querySelector('.prefix-table-header');
  let prefixes = (settings.prefixes || []).map((p) => ({
    prefix: String(p.prefix || ''),
    label: String(p.label || ''),
    nextNumber: Math.max(1, Number(p.nextNumber) || 1),
    padding: Math.max(1, Number(p.padding) || 3),
  }));
  let defaultPrefix = settings.defaultPrefix;

  function draftPreview(p) {
    let number = Math.max(1, Number(p.nextNumber) || 1);
    const padding = Math.max(1, Number(p.padding) || 3);
    let code = `${p.prefix}-${String(number).padStart(padding, '0')}`;
    while (SparkzStore.getBatches().some((b) => b.code === code)) {
      number += 1;
      code = `${p.prefix}-${String(number).padStart(padding, '0')}`;
    }
    return code;
  }

  function prefixRow(p, i) {
    const isDefault = p.prefix === defaultPrefix;
    return `
      <div class="prefix-row" data-index="${i}">
        <div class="cell"><label class="form-label visually-hidden">Prefix</label><input class="form-control form-control-sm font-monospace text-uppercase" data-field="prefix" value="${escapeHtml(p.prefix)}" maxlength="6"></div>
        <div class="cell"><label class="form-label visually-hidden">Label</label><input class="form-control form-control-sm" data-field="label" value="${escapeHtml(p.label)}"></div>
        <div class="cell"><label class="form-label visually-hidden">Next number</label><input type="number" class="form-control form-control-sm" data-field="nextNumber" min="1" value="${p.nextNumber}"></div>
        <div class="cell"><label class="form-label visually-hidden">Preview</label><input class="form-control form-control-sm prefix-preview" data-field="preview" readonly value="${escapeHtml(draftPreview(p))}"></div>
        <div class="cell"><div class="form-check"><input class="form-check-input" type="radio" name="defaultPrefix" data-field="default" value="${escapeHtml(p.prefix)}"${isDefault ? ' checked' : ''}><label class="form-check-label visually-hidden">Set as default prefix</label></div></div>
        <div class="cell text-end"><button type="button" class="btn btn-icon btn-icon-danger" data-remove aria-label="Remove prefix ${escapeHtml(p.prefix)}"><i class="bi bi-trash3" aria-hidden="true"></i></button></div>
      </div>`;
  }

  function renderPrefixes() {
    prefixTable.querySelectorAll('.prefix-row').forEach((row) => row.remove());
    headerRow.insertAdjacentHTML('afterend', prefixes.map((p, i) => prefixRow(p, i)).join(''));
    const onlyOne = prefixes.length <= 1;
    prefixTable.querySelectorAll('[data-remove]').forEach((btn) => {
      btn.disabled = onlyOne;
      btn.setAttribute('aria-disabled', String(onlyOne));
    });
  }

  prefixTable.addEventListener('input', (event) => {
    const input = event.target.closest('[data-field]');
    if (!input) return;
    const row = input.closest('.prefix-row');
    const p = prefixes[Number(row.dataset.index)];
    if (input.dataset.field === 'prefix') {
      p.prefix = input.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      input.value = p.prefix;
    } else if (input.dataset.field === 'label') {
      p.label = input.value.trim();
    } else if (input.dataset.field === 'nextNumber') {
      p.nextNumber = Math.max(1, Number(input.value) || 1);
    }
    row.querySelector('input[data-field="preview"]').value = draftPreview(p);
  });
  prefixTable.addEventListener('change', (event) => {
    if (event.target.matches('input[data-field="default"]')) defaultPrefix = event.target.value;
    renderPrefixes();
  });
  prefixTable.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove]');
    if (!btn || prefixes.length <= 1) return;
    const row = btn.closest('.prefix-row');
    const removed = prefixes[Number(row.dataset.index)];
    prefixes = prefixes.filter((_, i) => i !== Number(row.dataset.index));
    if (defaultPrefix === removed.prefix) defaultPrefix = prefixes[0] ? prefixes[0].prefix : null;
    renderPrefixes();
  });
  document.getElementById('addPrefix').addEventListener('click', () => {
    prefixes.push({ prefix: '', label: '', nextNumber: 1, padding: 3 });
    if (prefixes.length === 1) defaultPrefix = prefixes[0].prefix;
    renderPrefixes();
  });
  document.getElementById('saveCodes').addEventListener('click', () => {
    const list = [...prefixTable.querySelectorAll('.prefix-row')]
      .map((row) => {
        const p = prefixes[Number(row.dataset.index)];
        return { prefix: p.prefix, label: p.label, nextNumber: Math.max(1, Number(p.nextNumber) || 1), padding: Math.max(1, Number(p.padding) || 3) };
      })
      .filter((p) => p.prefix);
    const seen = new Set();
    let duplicate = '';
    for (const p of list) {
      if (seen.has(p.prefix)) { duplicate = p.prefix; break; }
      seen.add(p.prefix);
    }
    if (duplicate) {
      showToast(`Duplicate prefix “${escapeHtml(duplicate)}” is not allowed.`, { variant: 'danger' });
      return;
    }
    if (list.length && !list.some((p) => p.prefix === defaultPrefix)) defaultPrefix = list[0].prefix;
    SparkzStore.savePrefixes(list);
    SparkzStore.setDefaultPrefix(defaultPrefix);
    renderPrefixes();
    showToast('Order Code settings saved.');
  });
  renderPrefixes();

  /* ---------- Payment methods ---------- */
  const PALETTE = ['#0b6ff2', '#0f9d58', '#b3122e', '#8a4fc7', '#c4472e', '#3f6fd1'];
  function logoInitials(name) {
    return String(name).split(' ').map((p) => p.charAt(0)).filter(Boolean).join('').slice(0, 3).toUpperCase() || '?';
  }
  const paymentList = document.getElementById('paymentMethods');
  const instructionsInput = document.getElementById('paymentInstructions');
  let methods = (settings.paymentMethods || []).map((m) => ({ ...m }));

  instructionsInput.value = settings.paymentInstructions || '';

  function renderMethods() {
    paymentList.innerHTML = methods.map((m, i) => `
      <div class="method-row" data-index="${i}">
        <span class="method-logo" style="background:${PALETTE[i % PALETTE.length]}" aria-hidden="true">${escapeHtml(logoInitials(m.name))}</span>
        <div class="flex-grow-1 min-w-0">
          <label class="form-label visually-hidden">Method name</label>
          <input class="form-control form-control-sm mb-1" data-field="name" placeholder="Method name" value="${escapeHtml(m.name)}">
          <label class="form-label visually-hidden">Account name</label>
          <input class="form-control form-control-sm mb-1" data-field="accountName" placeholder="Account name" value="${escapeHtml(m.accountName)}">
          <label class="form-label visually-hidden">Account number</label>
          <input class="form-control form-control-sm" data-field="accountNumber" placeholder="Account number" value="${escapeHtml(m.accountNumber)}">
        </div>
        <div class="d-flex align-items-center gap-2">
          <div class="form-check form-switch m-0">
            <input class="form-check-input" type="checkbox" role="switch" data-field="enabled"${m.enabled ? ' checked' : ''}>
          </div>
          <button type="button" class="btn btn-icon btn-icon-danger" data-remove aria-label="Remove ${escapeHtml(m.name)}"><i class="bi bi-trash3" aria-hidden="true"></i></button>
        </div>
      </div>`).join('');
  }

  paymentList.addEventListener('input', (event) => {
    const input = event.target.closest('[data-field]');
    if (!input) return;
    const m = methods[Number(input.closest('.method-row').dataset.index)];
    if (input.dataset.field === 'enabled') { m.enabled = input.checked; return; }
    m[input.dataset.field] = input.value.trim();
  });

  paymentList.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove]');
    if (!btn) return;
    const row = btn.closest('.method-row');
    const index = Number(row.dataset.index);
    const target = methods[index];
    showConfirm({
      title: `Remove ${escapeHtml(target.name)}?`,
      body: 'This removes the payment method and it will no longer show in order confirmations.',
      label: 'Remove',
      onConfirm: () => {
        methods.splice(index, 1);
        renderMethods();
        savePayments();
        showToast(`Removed ${escapeHtml(target.name)}.`, { variant: 'info' });
      },
    });
  });

  document.getElementById('addMethod').addEventListener('click', () => {
    methods.push({ id: `pm-${Date.now()}`, name: '', accountName: '', accountNumber: '', enabled: true });
    renderMethods();
    const last = paymentList.lastElementChild;
    last?.querySelector('input[data-field="name"]').focus();
  });

  function savePayments() {
    let invalid = false;
    paymentList.querySelectorAll('input[data-field="name"]').forEach((input) => {
      if (!input.value.trim()) invalid = true;
    });
    if (invalid) {
      showToast('Enter a name for each payment method.', { variant: 'danger' });
      return;
    }
    SparkzStore.updateSettings({
      paymentMethods: methods,
      paymentInstructions: instructionsInput.value.trim(),
    });
    showToast('Payment settings saved.');
  }
  document.getElementById('savePayments').addEventListener('click', savePayments);
  renderMethods();

  /* ---------- ISF rates ---------- */
  const ratesBody = document.getElementById('isfRates');
  let rates = (settings.isfRates || []).map((r) => ({ ...r, rate: r.rate == null ? '' : String(r.rate) }));

  function renderRates() {
    ratesBody.innerHTML = rates.map((r, i) => `
      <tr data-index="${i}">
        <td><label class="visually-hidden" for="route-${i}">Route</label><input class="form-control form-control-sm" id="route-${i}" data-field="route" value="${escapeHtml(r.route)}" placeholder="Route"></td>
        <td style="min-width:130px"><label class="visually-hidden" for="rate-${i}">Rate</label>
          <div class="input-group input-group-sm"><span class="input-group-text">₱</span><input type="number" min="0" step="0.01" class="form-control" id="rate-${i}" data-field="rate" value="${r.rate}" placeholder="Not set"></div>
        </td>
        <td style="min-width:120px"><label class="visually-hidden" for="unit-${i}">Unit</label>
          <select class="form-select form-select-sm" id="unit-${i}" data-field="unit">
            ${['per kg', 'per item', 'per parcel'].map((u) => `<option${u === r.unit ? ' selected' : ''}>${escapeHtml(u)}</option>`).join('')}
          </select>
        </td>
        <td class="text-end"><button type="button" class="btn btn-icon btn-icon-danger" data-remove-rate aria-label="Remove rate"><i class="bi bi-trash3" aria-hidden="true"></i></button></td>
      </tr>`).join('');
  }

  ratesBody.addEventListener('input', (event) => {
    const input = event.target.closest('[data-field]');
    if (!input) return;
    const r = rates[Number(input.closest('tr').dataset.index)];
    r[input.dataset.field] = input.dataset.field === 'rate' ? input.value.trim() : input.value.trim();
  });

  document.getElementById('addRate').addEventListener('click', () => {
    rates.push({ id: `isf-${Date.now()}`, route: '', rate: '', unit: 'per kg' });
    renderRates();
    const last = ratesBody.lastElementChild;
    last?.querySelector('input[data-field="route"]').focus();
  });
  ratesBody.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove-rate]');
    if (!btn) return;
    rates.splice(Number(btn.closest('tr').dataset.index), 1);
    renderRates();
  });

  document.getElementById('saveIsf').addEventListener('click', () => {
    const next = [];
    let invalid = false;
    [...ratesBody.querySelectorAll('tr')].forEach((row, i) => {
      const route = row.querySelector('[data-field="route"]').value.trim();
      if (!route) return; // rows without a route are ignored
      const rateInput = row.querySelector('[data-field="rate"]');
      const rateRaw = rateInput.value.trim();
      const rate = rateRaw === '' ? null : Number(rateRaw);
      if (rateRaw !== '' && (!Number.isFinite(rate) || rate < 0)) invalid = true;
      next.push({ id: rates[i]?.id || `isf-${Date.now()}`, route, rate, unit: row.querySelector('[data-field="unit"]').value });
    });
    if (invalid) {
      showToast('ISF rate must be 0 or more.', { variant: 'danger' });
      return;
    }
    rates = next;
    SparkzStore.updateSettings({ isfRates: rates });
    renderRates();
    showToast('ISF rates saved.');
  });
  renderRates();

  /* ---------- Order confirmation template ---------- */
  const templateInput = document.getElementById('templateInput');
  templateInput.value = settings.confirmationTemplate || DEFAULT_TEMPLATE;

  const sample = SparkzStore.getEntries()[0];
  function renderTemplate() {
    const current = SparkzStore.getSettings();
    const paymentMethods = (current.paymentMethods || []).filter((m) => m.enabled).map((m) => m.name);
    const values = sample
      ? {
          '{username}': sample.username,
          '{order_code}': sample.orderCode,
          '{items}': sample.items.map((i) => `• ${i.name} × ${i.qty} — ${formatPeso(i.qty * i.price)}`).join('\n'),
          '{total}': formatPeso(SparkzStore.entryTotal(sample)),
          '{payment_status}': sample.paymentStatus,
          '{payment_methods}': paymentMethods.length ? paymentMethods.join(', ') : '—',
        }
      : {};
  let text = templateInput.value;
  Object.entries(values).forEach(([key, value]) => { text = text.split(key).join(value); });
  document.getElementById('templatePreview').textContent = text;
  }

  document.getElementById('placeholderChips').innerHTML = TEMPLATE_PLACEHOLDERS
    .map((p) => `<button type="button" class="placeholder-chip" data-insert="${escapeHtml(p)}">${escapeHtml(p)}</button>`)
    .join('');
  document.getElementById('placeholderChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-insert]');
    if (!chip) return;
    const { selectionStart: s, selectionEnd: end, value } = templateInput;
    templateInput.value = value.slice(0, s) + chip.dataset.insert + value.slice(end);
    templateInput.focus();
    templateInput.setSelectionRange(s + chip.dataset.insert.length, s + chip.dataset.insert.length);
    renderTemplate();
  });
  templateInput.addEventListener('input', renderTemplate);
  renderTemplate();

  document.getElementById('saveTemplate').addEventListener('click', () => {
    SparkzStore.updateSettings({ confirmationTemplate: templateInput.value });
    showToast('Template saved.');
  });
  document.getElementById('resetTemplate').addEventListener('click', () => {
    showConfirm({
      title: 'Reset template to default?',
      body: 'This replaces the current template with the original sample text.',
      label: 'Reset to default',
      onConfirm: () => {
        templateInput.value = DEFAULT_TEMPLATE;
        renderTemplate();
        SparkzStore.updateSettings({ confirmationTemplate: DEFAULT_TEMPLATE });
        showToast('Template reset to default.');
      },
    });
  });

  /* ---------- Data & backup ---------- */
  const autoBackupInput = document.getElementById('autoBackup');
  autoBackupInput.checked = Boolean(settings.autoBackup);
  autoBackupInput.addEventListener('change', () => {
    SparkzStore.updateSettings({ autoBackup: autoBackupInput.checked });
  });

  document.getElementById('exportCsv').addEventListener('click', () => {
    const rows = [['Order Code', 'Username', 'Item Name', 'Description', 'Quantity', 'Price', 'Subtotal', 'Payment Status', 'Parcel Status', 'Remarks']];
    SparkzStore.getEntries().forEach((e) =>
      e.items.forEach((i) => rows.push([e.orderCode, e.username, i.name, i.description, i.qty, i.price.toFixed(2), (i.qty * i.price).toFixed(2), e.paymentStatus, e.parcelStatus, e.remarks])),
    );
    const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `sparkz-masterlist-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Masterlist exported as CSV.');
  });

  document.getElementById('exportBackup').addEventListener('click', () => {
    const backup = SparkzStore.exportBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: `sparkz-hub-backup-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Full backup downloaded.');
  });

  const importInput = document.getElementById('importBackupFile');
  importInput.addEventListener('change', () => {
    const file = importInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      let parsed;
      try { parsed = JSON.parse(event.target.result); }
      catch { showToast('Invalid JSON file.', { variant: 'danger' }); importInput.value = ''; return; }
      showConfirm({
        title: 'Replace all data?',
        body: `This replaces all current entries, parcels and settings with <strong>${escapeHtml(file.name)}</strong>.`,
        label: 'Replace all data',
        onConfirm: () => {
          importInput.value = '';
          const result = SparkzStore.importBackup(parsed);
          if (!result.ok) {
            showToast(result.error || 'Invalid backup file.', { variant: 'danger' });
            return;
          }
          showToast('Backup restored.');
          window.location.reload();
        },
      });
    };
    reader.readAsText(file);
  });

  document.getElementById('confirmReset').addEventListener('click', () => {
    SparkzStore.reset();
    window.location.reload();
  });
});
