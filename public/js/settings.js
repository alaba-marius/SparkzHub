/* Sparkz Hub — Settings page. Every section loads from and saves to SparkzStore. */
document.addEventListener('DOMContentLoaded', async () => {
  try { await SparkzStore.ready; } catch { SparkzStore.showServerUnavailable(); return; }
  const { formatPeso, escapeHtml, showToast, renderConfirmation, memberPillHtml, memberTextColor } = Sparkz;
  const { DEFAULT_TEMPLATE, TEMPLATE_PLACEHOLDERS, getMembers, getDefaultMembers, setMembers, memberForItem, entryTotalWithFee } = SparkzStore;
  const settings = SparkzStore.getSettings();

  /* ---------- Section nav: show one section at a time ---------- */
  const navLinks = [...document.querySelectorAll('#settingsNav .nav-link')];
  const sections = [...document.querySelectorAll('.settings-section')];
  const sectionById = new Map(sections.map((section) => [section.id, section]));
  const firstId = sections[0]?.id;

  function sectionIdFromHash() {
    const id = (location.hash || '').slice(1);
    return sectionById.has(id) ? id : firstId;
  }

  function showSection(id) {
    const section = sectionById.get(id);
    if (!section) return;
    sections.forEach((s) => (s.hidden = s.id !== section.id));
    navLinks.forEach((a) => {
      const active = a.getAttribute('href') === `#${section.id}`;
      a.classList.toggle('active', active);
      if (active) {
        a.setAttribute('aria-current', 'page');
        // Keep the active link visible when the menu is a horizontal phone strip.
        a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } else {
        a.removeAttribute('aria-current');
      }
    });
    section.scrollIntoView({ block: 'start' });
  }

  navLinks.forEach((a) => {
    a.addEventListener('click', (event) => {
      event.preventDefault();
      const href = a.getAttribute('href');
      if (location.hash === href) showSection(href.slice(1));
      else location.hash = href; // hashchange drives showSection; back/forward keep working
    });
  });

  window.addEventListener('hashchange', () => showSection(sectionIdFromHash()));
  showSection(sectionIdFromHash());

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
        <div class="cell"><label class="form-label visually-hidden">Prefix</label><input class="form-control form-control-sm font-monospace" data-field="prefix" value="${escapeHtml(p.prefix)}" maxlength="6"></div>
        <div class="cell"><label class="form-label visually-hidden">Label</label><input class="form-control form-control-sm" data-field="label" value="${escapeHtml(p.label)}"></div>
        <div class="cell"><label class="form-label visually-hidden">Next number</label><input type="number" class="form-control form-control-sm" data-field="nextNumber" min="1" value="${p.nextNumber}"></div>
        <div class="cell"><label class="form-label visually-hidden">Preview</label><input class="form-control form-control-sm prefix-preview" data-field="preview" readonly value="${escapeHtml(draftPreview(p))}"></div>
        <div class="cell"><div class="form-check"><input class="form-check-input" type="radio" name="defaultPrefix" data-field="default" value="${escapeHtml(p.prefix)}"${isDefault ? ' checked' : ''}><label class="form-check-label">Default</label></div></div>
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

  /* ---------- Members ---------- */
  const memberList = document.getElementById('memberList');
  let members = getMembers().map((m) => ({
    name: m.name,
    color: m.color,
    aliases: [...(m.aliases || [])],
  }));

  function memberRow(m, i) {
    return `
      <div class="method-row" data-index="${i}">
        <input type="color" data-field="color" value="${escapeHtml(m.color)}" class="member-swatch" aria-label="Member colour">
        <div class="flex-grow-1 min-w-0 d-flex flex-column flex-md-row gap-2">
          <div class="flex-md-fill"><label class="form-label visually-hidden">Name</label><input class="form-control form-control-sm" data-field="name" placeholder="Member name" value="${escapeHtml(m.name)}" maxlength="40"></div>
          <div class="flex-md-fill"><label class="form-label visually-hidden">Alternate spellings</label><input class="form-control form-control-sm" data-field="aliases" placeholder="Other spellings, e.g. Seo Yeon" value="${escapeHtml((m.aliases || []).join(', '))}"></div>
        </div>
        <button type="button" class="btn btn-icon btn-icon-danger" data-remove aria-label="Remove member ${escapeHtml(m.name)}"><i class="bi bi-trash3" aria-hidden="true"></i></button>
      </div>`;
  }

  function renderMembers() {
    document.getElementById('memberListEmpty').classList.toggle('d-none', members.length > 0);
    memberList.innerHTML = members.map((m, i) => memberRow(m, i)).join('');
  }
  renderMembers();

  memberList.addEventListener('input', (event) => {
    const input = event.target.closest('[data-field]');
    if (!input) return;
    const m = members[Number(input.closest('.method-row').dataset.index)];
    if (input.dataset.field === 'color') { m.color = input.value; return; }
    if (input.dataset.field === 'name') { m.name = input.value.trim(); return; }
    m.aliases = input.value.split(',').map((a) => a.trim()).filter(Boolean);
  });

  memberList.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove]');
    if (!btn) return;
    const row = btn.closest('.method-row');
    const target = members[Number(row.dataset.index)];
    showConfirm({
      title: `Remove ${escapeHtml(target.name)}?`,
      body: 'Items matched to this member will no longer show a colour tag.',
      label: 'Remove',
      onConfirm: () => {
        members.splice(Number(row.dataset.index), 1);
        renderMembers();
        showToast(`Removed ${escapeHtml(target.name)}.`, { variant: 'info' });
      },
    });
  });

  document.getElementById('addMember').addEventListener('click', () => {
    members.push({ name: '', color: '#EC118F', aliases: [] });
    renderMembers();
    const row = memberList.lastElementChild;
    row?.querySelector('input[data-field="name"]').focus();
  });

  document.getElementById('saveMembers').addEventListener('click', () => {
    const list = members.map((m) => ({ name: m.name, color: m.color, aliases: m.aliases }));
    if (!setMembers(list)) {
      showToast('Could not save members: check names, colours and alternate spellings.', { variant: 'danger' });
      return;
    }
    showToast('Members saved.');
  });

  document.getElementById('restoreMembers').addEventListener('click', () => {
    showConfirm({
      title: 'Restore default member list?',
      body: 'This replaces your member list with the default member list.',
      label: 'Restore defaults',
      onConfirm: () => {
        members = getDefaultMembers().map((m) => ({ name: m.name, color: m.color, aliases: [...(m.aliases || [])] }));
        renderMembers();
        setMembers(members);
        showToast('Member list restored to default.');
      },
    });
  });

  /* Live preview: type an item name and see the resulting pill. */
  const previewInput = document.getElementById('memberPreviewInput');
  const previewPill = document.getElementById('memberPreviewPill');
  function renderPreview() {
    const member = memberForItem(previewInput.value);
    previewPill.innerHTML = member ? memberPillHtml(member, previewInput.value) : '<span class="text-muted">No tag</span>';
  }
  previewInput.addEventListener('input', renderPreview);
  renderPreview();

  /* ---------- Payment methods ---------- */
  const PALETTE = ['var(--sz-muted)'];
  function logoInitials(name) {
    return String(name).split(' ').map((p) => p.charAt(0)).filter(Boolean).join('').slice(0, 3).toUpperCase() || '?';
  }
  const paymentList = document.getElementById('paymentMethods');
  const instructionsInput = document.getElementById('paymentInstructions');
  let methods = (settings.paymentMethods || []).map((m) => ({ ...m }));

  instructionsInput.value = settings.paymentInstructions || '';

  function renderMethods() {
    document.getElementById('paymentMethodsEmpty').classList.toggle('d-none', methods.length > 0);
    paymentList.innerHTML = methods.map((m, i) => `
      <div class="method-row" data-index="${i}">
        <span class="method-logo" style="background:${PALETTE[i % PALETTE.length]}" aria-hidden="true">${escapeHtml(logoInitials(m.name))}</span>
        <div class="payment-fields min-w-0">
          <div><label class="form-label visually-hidden">Method name</label><input class="form-control form-control-sm" data-field="name" placeholder="Method name" value="${escapeHtml(m.name)}"></div>
          <div><label class="form-label visually-hidden">Account name</label><input class="form-control form-control-sm" data-field="accountName" placeholder="Account name" value="${escapeHtml(m.accountName)}"></div>
          <div><label class="form-label visually-hidden">Account number</label><input class="form-control form-control-sm" data-field="accountNumber" placeholder="Account number" value="${escapeHtml(m.accountNumber)}"></div>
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

  /* ---------- Order confirmation template ---------- */
  const templateInput = document.getElementById('templateInput');
  templateInput.value = settings.confirmationTemplate || DEFAULT_TEMPLATE;

  /* Fixed sample buyer used only for the template preview — never stored. */
  const sample = SparkzStore.getEntries()[0] || {
    username: 'sample_buyer',
    orderCode: 'KR2-001',
    items: [
      { name: 'Example Sweater', qty: 1, price: 248 },
      { name: 'Example Keyring', qty: 2, price: 124 },
    ],
    paymentStatus: 'Paid',
    dop: '2026-11-28',
    postLink: 'https://discord.com/channels/123456789012345678/123456789012345678/123456789012345678', // preview only; never stored
    isfFee: 120, // preview only; never stored
    parcelFee: 40, // preview only; never stored
  };
  function renderTemplate() {
    document.getElementById('templatePreview').textContent = renderConfirmation(sample, templateInput.value);
  }

  document.getElementById('placeholderChips').innerHTML = TEMPLATE_PLACEHOLDERS
    .map((p) => `<button type="button" class="placeholder-chip" data-insert="${escapeHtml(p)}">${escapeHtml(p === '{parcel_fee}' ? 'Fee set on the Order Code' : p)}</button>`)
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

  /* ---------- Discord announcements ---------- */

  const discordWebhookUrl = document.getElementById('discordWebhookUrl');
  const discordChannelLabel = document.getElementById('discordChannelLabel');
  const discordWebhookStatus = document.getElementById('discordWebhookStatus');
  const saveDiscordWebhook = document.getElementById('saveDiscordWebhook');
  const testDiscordWebhook = document.getElementById('testDiscordWebhook');
  const removeDiscordWebhook = document.getElementById('removeDiscordWebhook');
  const discordTemplateInput = document.getElementById('discordTemplateInput');
  const discordTemplatePreview = document.getElementById('discordTemplatePreview');
  let discordConfigured = false;

  async function loadDiscordStatus() {
    try {
      const res = await fetch('/api/discord', { credentials: 'same-origin' });
      if (res.ok) {
        const data = await res.json();
        discordConfigured = Boolean(data.configured);
        updateDiscordStatus(data);
      }
    } catch {
      // server unreachable: leave status as-is
    }
  }

  function updateDiscordStatus(data) {
    if (data.configured) {
      const label = data.channelLabel ? ` (${data.channelLabel})` : '';
      discordWebhookStatus.textContent = `Webhook configured${label} (ends in ${data.webhookLast4}).`;
      discordWebhookStatus.className = 'text-success small';
      testDiscordWebhook.disabled = false;
      removeDiscordWebhook.style.display = 'inline-block';
    } else {
      discordWebhookStatus.textContent = 'No webhook configured.';
      discordWebhookStatus.className = 'text-muted small';
      testDiscordWebhook.disabled = true;
      removeDiscordWebhook.style.display = 'none';
    }
  }

  saveDiscordWebhook.addEventListener('click', async () => {
    const url = discordWebhookUrl.value.trim();
    const label = discordChannelLabel.value.trim();
    try {
      const res = await fetch('/api/discord', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ webhook_url: url, channel_label: label }),
      });
      const data = await res.json();
      if (res.ok) {
        discordConfigured = data.configured;
        updateDiscordStatus(data);
        discordWebhookUrl.value = '';
        discordChannelLabel.value = '';
        showToast('Webhook URL saved.');
      } else {
        showToast('Failed to save webhook: ' + (data.error || 'unknown error'), { variant: 'danger' });
      }
    } catch {
      showToast('Failed to save webhook URL.', { variant: 'danger' });
    }
  });

  testDiscordWebhook.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/discord/test', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'Sparkz Hub Discord webhook test message.' }),
      });
      if (res.ok) {
        showToast('Test message sent to Discord.');
      } else {
        const data = await res.json();
        showToast('Test failed: ' + (data.error || 'unknown error'), { variant: 'danger' });
      }
    } catch {
      showToast('Failed to send test message.', { variant: 'danger' });
    }
  });

  removeDiscordWebhook.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/discord', {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (res.ok) {
        discordConfigured = false;
        updateDiscordStatus({ configured: false, webhookLast4: null });
        showToast('Webhook removed.');
      } else {
        showToast('Failed to remove webhook.', { variant: 'danger' });
      }
    } catch {
      showToast('Failed to remove webhook.', { variant: 'danger' });
    }
  });

  discordTemplateInput.value = settings.discordTemplate || SparkzStore.DEFAULT_DISCORD_TEMPLATE;

  const discordSampleValues = {
    '{sheet_title}': 'ISF sheet Nov 2026',
    '{due_date}': 'NOVEMBER 28, 2026, 11:59 pm',
    '{dop}': '2026-11-28',
    '{parcels}': 'KR2-001, KR2-002',
    '{payment_methods}': 'GCash — Juan Dela Cruz — 1234567890',
    '{sheet_link}': 'https://hub.example.com/isf/abc123def456',
  };
  function renderDiscordPreview() {
    discordTemplatePreview.textContent = SparkzStore.renderDiscordTemplate(discordTemplateInput.value, discordSampleValues);
  }

  document.getElementById('discordPlaceholderChips').innerHTML = SparkzStore.DISCORD_TEMPLATE_PLACEHOLDERS
    .map((p) => `<button type="button" class="placeholder-chip" data-insert="${escapeHtml(p)}">${escapeHtml(p)}</button>`)
    .join('');
  document.getElementById('discordPlaceholderChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-insert]');
    if (!chip) return;
    const { selectionStart: s, selectionEnd: end, value } = discordTemplateInput;
    discordTemplateInput.value = value.slice(0, s) + chip.dataset.insert + value.slice(end);
    discordTemplateInput.focus();
    discordTemplateInput.setSelectionRange(s + chip.dataset.insert.length, s + chip.dataset.insert.length);
    renderDiscordPreview();
  });
  discordTemplateInput.addEventListener('input', renderDiscordPreview);
  renderDiscordPreview();

  document.getElementById('saveDiscordTemplate').addEventListener('click', () => {
    SparkzStore.updateSettings({ discordTemplate: discordTemplateInput.value });
    showToast('Discord template saved.');
  });
  document.getElementById('resetDiscordTemplate').addEventListener('click', () => {
    discordTemplateInput.value = SparkzStore.DEFAULT_DISCORD_TEMPLATE;
    renderDiscordPreview();
    SparkzStore.updateSettings({ discordTemplate: SparkzStore.DEFAULT_DISCORD_TEMPLATE });
    showToast('Discord template reset to default.');
  });

  loadDiscordStatus();

  /* ---------- Server backups ---------- */
  const lastBackupEl = document.getElementById('lastBackupTime');
  const backupsListEl = document.getElementById('backupsList');

  const BACKUP_KIND_LABEL = { auto: 'Automatic', manual: 'Manual', 'pre-restore': 'Before restore' };

  function formatBackupTime(iso) {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    const now = Date.now();
    const diff = (now - d) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.floor(diff / 60)} minutes ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} hours ago`;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function backupSizeText(bytes) {
    if (bytes < 1024) return '< 1 KB';
    return `${Math.round(bytes / 1024)} KB`;
  }

  function renderBackups(backups) {
    backupsListEl.textContent = '';
    if (!backups.length) {
      const empty = document.createElement('p');
      empty.className = 'text-muted small text-center mb-0';
      empty.textContent = 'No backups yet.';
      backupsListEl.appendChild(empty);
      return;
    }
    backups.forEach((b) => {
      const row = document.createElement('div');
      row.className = 'backup-row d-flex align-items-center justify-content-between gap-2 p-2 border-bottom';

      const meta = document.createElement('div');
      meta.className = 'd-flex flex-column min-w-0';
      const when = document.createElement('div');
      when.className = 'fw-semibold small text-nowrap';
      when.textContent = formatBackupTime(b.created_at);
      const who = document.createElement('div');
      who.className = 'text-muted small';
      who.textContent = b.created_by ? `by ${b.created_by}` : '—';
      meta.appendChild(when);
      meta.appendChild(who);

      const kind = document.createElement('span');
      kind.className = 'backup-kind';
      kind.textContent = BACKUP_KIND_LABEL[b.kind] ?? String(b.kind);

      const size = document.createElement('span');
      size.className = 'text-nowrap small text-muted';
      size.textContent = backupSizeText(b.size);

      const actions = document.createElement('div');
      actions.className = 'd-flex gap-2';
      const download = document.createElement('a');
      download.className = 'btn btn-sm btn-light-soft';
      download.href = `/api/backups/${b.id}`;
      download.textContent = 'Download';
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'btn btn-sm btn-light-soft';
      restore.textContent = 'Restore';
      restore.addEventListener('click', () => confirmRestore(b.id));
      actions.appendChild(download);
      actions.appendChild(restore);

      row.appendChild(meta);
      row.appendChild(kind);
      row.appendChild(size);
      row.appendChild(actions);
      backupsListEl.appendChild(row);
    });
  }

  async function loadBackups() {
    try {
      const res = await fetch('/api/backups', { credentials: 'same-origin' });
      if (!res.ok) return;
      const body = await res.json();
      const backups = Array.isArray(body.backups) ? body.backups : [];
      lastBackupEl.textContent = backups.length ? formatBackupTime(backups[0].created_at) : 'No backups yet';
      renderBackups(backups);
    } catch {
      // server unreachable: keep the last-known text
    }
  }

  document.getElementById('backupNow').addEventListener('click', async () => {
    try {
      const res = await fetch('/api/backups', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      if (res.ok) {
        showToast('Backup created.');
        await loadBackups();
      } else {
        showToast('Backup failed.', { variant: 'danger' });
      }
    } catch {
      showToast('Backup failed.', { variant: 'danger' });
    }
  });

  async function confirmRestore(id) {
    // Close the backups modal first so the confirmation modal isn't trapped behind it.
    const backupsModalEl = document.getElementById('backupsModal');
    const backupsModal = bootstrap.Modal.getOrCreateInstance(backupsModalEl);
    backupsModal.hide();
    backupsModalEl.addEventListener('hidden.bs.modal', () => {
      showConfirm({
        title: 'Restore this backup?',
        body: 'Current data is saved as a backup first.',
        label: 'Restore',
        onConfirm: async () => {
          const saved = await SparkzStore.whenSaved();
            if (!saved) {
              showToast("Couldn't save your latest changes first. Try again.", { variant: 'danger' });
              return;
            }
            try {
            const res = await fetch(`/api/backups/${id}/restore`, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: '{}',
            });
            if (res.ok) {
              showToast('Backup restored.');
              window.location.reload();
            } else {
              showToast('Restore failed.', { variant: 'danger' });
            }
          } catch {
            showToast('Restore failed.', { variant: 'danger' });
          }
        },
      });
    }, { once: true });
  }

  document.getElementById('openBackups').addEventListener('click', loadBackups);
  document.getElementById('backupsModal').addEventListener('show.bs.modal', loadBackups);
  loadBackups();

  /* Lazy-load ExcelJS from the CDN on first export (not on page load).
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

  const localTodayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  document.getElementById('exportCsv').addEventListener('click', async () => {
    const btn = document.getElementById('exportCsv');
    const includeArchived = document.getElementById('exportIncludeArchived')?.checked;
    const batches = includeArchived ? SparkzStore.getBatches() : SparkzStore.getActiveBatches();
    if (!batches.length) {
      if (SparkzStore.getBatches().length) {
        showToast('All parcels are archived. Turn on “Include archived parcels” to export them.');
      } else {
        showToast('Nothing to export yet.');
      }
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Preparing…';
    try {
      const ExcelJS = await loadExceljs();
      if (!ExcelJS) throw new Error('Couldn\'t load the Excel exporter.');
      /* masterlist-export.js stays pure: filtering happens here, the caller. */
      const entries = includeArchived
        ? SparkzStore.getEntries()
        : SparkzStore.getEntries().filter((e) => !SparkzStore.isArchived(e.orderCode));
      const workbook = SparkzMasterlistExport.buildWorkbook(ExcelJS, {
        batches,
        entries,
        prefixes: SparkzStore.getPrefixes(),
      }, {
        entryTotalWithFee,
        memberForItem,
        memberTextColor,
      });
      const xlsxBuffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([xlsxBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), {
        href: url,
        download: `Masterlist_${localTodayIso().replace(/-/g, '_')}.xlsx`,
      });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast('Masterlist exported as Excel.');
    } catch (error) {
      console.error(error);
      showToast("Couldn't build the Excel file: " + error.message, { variant: 'danger' });
    } finally {
      btn.disabled = false;
      btn.textContent = 'Export';
    }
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