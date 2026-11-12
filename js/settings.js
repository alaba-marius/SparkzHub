/* Sparkz Hub — Settings page (UI prototype; profile and order code prefix are saved locally) */
document.addEventListener('DOMContentLoaded', () => {
  const { formatPeso, escapeHtml, showToast } = Sparkz;
  const settings = SparkzStore.getSettings();

  /* ---------- Section nav highlighting ---------- */
  const navLinks = [...document.querySelectorAll('#settingsNav .nav-link')];
  const sections = navLinks.map((a) => document.querySelector(a.getAttribute('href')));
  const setActive = (id) => navLinks.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === `#${id}`));
  const observer = new IntersectionObserver((records) => {
    const visible = records.filter((r) => r.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (visible) setActive(visible.target.id);
  }, { rootMargin: '-10% 0px -60% 0px' });
  sections.forEach((s) => s && observer.observe(s));
  setActive((window.location.hash || '#account').slice(1));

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
  let prefixes = [...settings.prefixes];
  let activePrefix = settings.prefix;
  const padding = document.getElementById('padding');
  padding.value = String(settings.padding || 3);

  function renderPrefixes() {
    document.getElementById('prefixChips').innerHTML = prefixes.map((p) => `
      <label class="prefix-chip">
        <input type="radio" name="activePrefix" value="${escapeHtml(p)}"${p === activePrefix ? ' checked' : ''}>
        <span>${escapeHtml(p)}</span>
        ${p === activePrefix ? '' : `<button type="button" class="chip-remove" data-remove="${escapeHtml(p)}" aria-label="Remove prefix ${escapeHtml(p)}"><i class="bi bi-x" aria-hidden="true"></i></button>`}
      </label>`).join('');
    renderPreview();
  }

  function renderPreview() {
    const digits = parseInt(padding.value, 10);
    const used = SparkzStore.getBatches()
      .filter((b) => b.code.startsWith(`${activePrefix}-`))
      .map((b) => parseInt(b.code.slice(activePrefix.length + 1), 10) || 0);
    const start = (used.length ? Math.max(...used) : 0) + 1;
    document.getElementById('codePreview').innerHTML = [0, 1, 2]
      .map((i) => `<span>${escapeHtml(activePrefix)}-${String(start + i).padStart(digits, '0')}</span>`)
      .join('');
  }

  document.getElementById('prefixChips').addEventListener('change', (e) => {
    if (e.target.name === 'activePrefix') {
      activePrefix = e.target.value;
      renderPrefixes();
    }
  });
  document.getElementById('prefixChips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove]');
    if (!btn) return;
    e.preventDefault();
    prefixes = prefixes.filter((p) => p !== btn.dataset.remove);
    renderPrefixes();
  });
  document.getElementById('addPrefix').addEventListener('click', () => {
    const input = document.getElementById('newPrefix');
    const value = input.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!value) return input.focus();
    if (!prefixes.includes(value)) prefixes.push(value);
    activePrefix = value;
    input.value = '';
    renderPrefixes();
  });
  document.getElementById('newPrefix').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      document.getElementById('addPrefix').click();
    }
  });
  padding.addEventListener('change', renderPreview);
  document.getElementById('saveCodes').addEventListener('click', () => {
    SparkzStore.updateSettings({ prefix: activePrefix, prefixes, padding: parseInt(padding.value, 10) });
    showToast(`Order code settings saved. Next new parcel: <strong>${escapeHtml(SparkzStore.nextOrderCode())}</strong>.`);
  });
  renderPrefixes();

  /* ---------- Payment methods ---------- */
  const methods = [
    { name: 'GCash', color: '#0b6ff2', short: 'G', account: 'Sparkz Hub', number: '0917 •••• 482', enabled: true },
    { name: 'Maya', color: '#0f9d58', short: 'M', account: 'Sparkz Hub', number: '0998 •••• 115', enabled: true },
    { name: 'BPI', color: '#b3122e', short: 'BPI', account: 'S. Hub Trading', number: '•••• •••• 2031', enabled: false },
  ];
  document.getElementById('paymentMethods').innerHTML = methods.map((m, i) => `
    <div class="method-row">
      <span class="method-logo" style="background:${m.color}" aria-hidden="true">${m.short}</span>
      <div class="flex-grow-1 min-w-0">
        <div class="fw-semibold">${m.name}</div>
        <div class="small text-muted text-truncate">${escapeHtml(m.account)} · ${escapeHtml(m.number)}</div>
      </div>
      <button type="button" class="btn btn-sm btn-light-soft d-none d-sm-inline-block" data-edit-method="${i}">Edit</button>
      <div class="form-check form-switch m-0">
        <input class="form-check-input" type="checkbox" role="switch" id="method-${i}"${m.enabled ? ' checked' : ''}>
        <label class="form-check-label visually-hidden" for="method-${i}">Enable ${m.name}</label>
      </div>
    </div>`).join('');
  document.getElementById('paymentMethods').addEventListener('click', (e) => {
    if (e.target.closest('[data-edit-method]')) showToast('Editing payment details will be available soon.', { variant: 'info' });
  });

  /* ---------- ISF rates ---------- */
  const rates = [
    { route: 'Korea → Philippines', rate: '', unit: 'per kg' },
    { route: 'China → Philippines', rate: '', unit: 'per kg' },
    { route: 'Japan → Philippines', rate: '', unit: 'per kg' },
  ];
  const ratesBody = document.getElementById('isfRates');
  function rateRow(r, i) {
    return `
      <tr>
        <td><label class="visually-hidden" for="route-${i}">Route</label><input class="form-control form-control-sm" id="route-${i}" value="${escapeHtml(r.route)}" placeholder="Route"></td>
        <td style="min-width:130px"><label class="visually-hidden" for="rate-${i}">Rate</label>
          <div class="input-group input-group-sm"><span class="input-group-text">₱</span><input type="number" min="0" step="0.01" class="form-control" id="rate-${i}" value="${escapeHtml(r.rate)}" placeholder="Not set"></div>
        </td>
        <td style="min-width:120px"><label class="visually-hidden" for="unit-${i}">Unit</label>
          <select class="form-select form-select-sm" id="unit-${i}">
            ${['per kg', 'per item', 'per parcel'].map((u) => `<option${u === r.unit ? ' selected' : ''}>${u}</option>`).join('')}
          </select>
        </td>
        <td class="text-end"><button type="button" class="btn btn-icon btn-icon-danger" data-remove-rate aria-label="Remove rate"><i class="bi bi-trash3" aria-hidden="true"></i></button></td>
      </tr>`;
  }
  let rateUid = rates.length;
  ratesBody.innerHTML = rates.map(rateRow).join('');
  document.getElementById('addRate').addEventListener('click', () => {
    ratesBody.insertAdjacentHTML('beforeend', rateRow({ route: '', rate: '', unit: 'per kg' }, rateUid++));
    ratesBody.lastElementChild.querySelector('input').focus();
  });
  ratesBody.addEventListener('click', (e) => {
    if (e.target.closest('[data-remove-rate]')) e.target.closest('tr').remove();
  });

  /* ---------- Order confirmation template ---------- */
  const placeholders = ['{username}', '{order_code}', '{items}', '{total}', '{payment_status}', '{payment_methods}'];
  const templateInput = document.getElementById('templateInput');
  templateInput.value = `Hi @{username}!

Thank you for joining Sparkz Hub GO.
Here is your order confirmation for parcel {order_code}:

{items}

TOTAL: {total}
Payment status: {payment_status}

Pay via: {payment_methods}

Please send your proof of payment in your ticket. Thank you!`;

  const sample = SparkzStore.getEntries()[0];
  function renderTemplate() {
    const values = sample
      ? {
          '{username}': sample.username,
          '{order_code}': sample.orderCode,
          '{items}': sample.items.map((i) => `• ${i.name} × ${i.qty} — ${formatPeso(i.qty * i.price)}`).join('\n'),
          '{total}': formatPeso(SparkzStore.entryTotal(sample)),
          '{payment_status}': sample.paymentStatus,
          '{payment_methods}': 'GCash, Maya',
        }
      : {};
    let text = templateInput.value;
    Object.entries(values).forEach(([key, value]) => { text = text.split(key).join(value); });
    document.getElementById('templatePreview').textContent = text;
  }
  document.getElementById('placeholderChips').innerHTML = placeholders
    .map((p) => `<button type="button" class="placeholder-chip" data-insert="${p}">${p}</button>`)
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

  /* ---------- Generic prototype save buttons ---------- */
  document.querySelectorAll('[data-save]').forEach((btn) =>
    btn.addEventListener('click', () => showToast(`${btn.dataset.save} saved (prototype only — not stored yet).`, { variant: 'info' })),
  );

  /* ---------- Data & backup ---------- */
  document.getElementById('exportCsv').addEventListener('click', () => {
    const rows = [['Order Code', 'Username', 'Item Name', 'Description', 'Quantity', 'Price', 'Subtotal', 'Payment Status', 'Parcel Status', 'Remarks']];
    SparkzStore.getEntries().forEach((e) =>
      e.items.forEach((i) => rows.push([e.orderCode, e.username, i.name, i.description, i.qty, i.price.toFixed(2), (i.qty * i.price).toFixed(2), e.paymentStatus, e.parcelStatus, e.remarks])),
    );
    const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `sparkz-masterlist-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Masterlist exported as CSV.');
  });

  document.getElementById('confirmReset').addEventListener('click', () => {
    SparkzStore.reset();
    window.location.reload();
  });
});
