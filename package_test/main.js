/* Sparkz Hub — shared shell, helpers and the reusable product editor */
const Sparkz = (() => {
  const NAV_ITEMS = [
    { key: 'masterlist', label: 'Masterlist', href: 'index.html', icon: 'bi-journal-richtext' },
    { key: 'add-orders', label: 'Add Orders', href: 'add-orders.html', icon: 'bi-bag-plus' },
    { key: 'isf', label: 'ISF', href: 'isf.html', icon: 'bi-airplane' },
    { key: 'settings', label: 'Settings', href: 'settings.html', icon: 'bi-gear' },
  ];

  const PAYMENT_CLASS = { Paid: 'status-paid', Pending: 'status-pending', Cancelled: 'status-cancelled' };
  const PARCEL_CLASS = {
    'Secured': 'parcel-secured',
    'Arrived in KR': 'parcel-kr',
    'Arrived in CN': 'parcel-cn',
    'Arrived in JP': 'parcel-jp',
    'Arrived in PH': 'parcel-ph',
  };

  const pesoFormatter = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
  const formatPeso = (value) => pesoFormatter.format(Number(value) || 0);

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const paymentBadge = (entry) => {
    /* Plain status span when passed a status string (Add Orders); a clickable
       badge button with a status popover when passed a buyer entry (Masterlist). */
    const status = typeof entry === 'string' ? entry : entry.paymentStatus;
    const klass = PAYMENT_CLASS[status] || '';
    const inner = `<span class="dot" aria-hidden="true"></span>${escapeHtml(status)}`;
    if (typeof entry === 'string') return `<span class="status-badge ${klass}">${inner}</span>`;
    return `<button type="button" class="status-badge ${klass}" data-id="${escapeHtml(entry.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="Payment status for @${escapeHtml(entry.username)}: ${escapeHtml(status)}. Change">${inner}<i class="bi bi-chevron-down" aria-hidden="true"></i></button>`;
  };

  const parcelBadge = (status) =>
    `<span class="parcel-badge ${PARCEL_CLASS[status] || ''}"><i class="bi bi-geo-alt" aria-hidden="true"></i>${escapeHtml(status)}</span>`;

  /* ---------- Member colour pills ---------- */

  /* Relative luminance of an sRGB colour (0 = black, 1 = white), using the
     straight channel weights. This puts Yubin and Seoah just over 0.85, as the
     "very light colour" border threshold assumes. */
  function memberLuminance(color) {
    const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(String(color));
    if (!m) return 0;
    const r = parseInt(m[1], 16) / 255;
    const g = parseInt(m[2], 16) / 255;
    const b = parseInt(m[3], 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  /* #1b1b1b or #ffffff — whichever contrasts better with the pill background,
     on the same luminance scale. */
  function memberTextColor(color) {
    const L = memberLuminance(color);
    const darkContrast = (L + 0.05) / 0.1559; // vs #1b1b1b (luminance ≈ 0.1059)
    const lightContrast = 1.05 / (L + 0.05); // vs #ffffff
    return darkContrast >= lightContrast ? '#1b1b1b' : '#ffffff';
  }

  /* HTML for the member pill shown on a masterlist item name, and in the
     Settings preview so both always match. */
  function memberPillHtml(member, name) {
    const color = escapeHtml(member.color);
    const text = memberTextColor(member.color);
    const border = memberLuminance(member.color) > 0.85 ? ' border:1px solid rgba(0,0,0,.15)' : '';
    return `<span class="member-pill" style="background:${color};color:${text};border-radius:6px;padding:2px 10px;font-weight:600${border}">${escapeHtml(name)}</span>`;
  }

  function fillSelect(select, options, { placeholder, selected } = {}) {
    const html = [];
    if (placeholder) html.push(`<option value="">${escapeHtml(placeholder)}</option>`);
    options.forEach((opt) => {
      const value = typeof opt === 'string' ? opt : opt.value;
      const label = typeof opt === 'string' ? opt : opt.label;
      html.push(`<option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(label)}</option>`);
    });
    select.innerHTML = html.join('');
  }

  /* ISF type <option>s from the managed list, plus an action to add a custom type. */
  function isfTypeSelectHtml(selected = 'pc') {
    let html = '';
    SparkzStore.getIsfTypes().forEach((t) => {
      html += `<option value="${escapeHtml(t.id)}"${t.id === selected ? ' selected' : ''}>${escapeHtml(t.label)}</option>`;
    });
    html += `<option value="__add__">+ Add custom…</option>`;
    return html;
  }

  let shellRendered = false;

  /* Static shell: brand, nav, profile defaults, batch placeholder. Renders
     immediately on DOMContentLoaded so the sidebar is never blank during a
     slow /api/state load. Data-dependent parts (batch card, profile values)
     are filled in by renderBatchCard() after SparkzStore.ready. */
  function renderShellStatic() {
    if (shellRendered) return;
    shellRendered = true;
    const page = document.body.dataset.page;
    const sidebar = document.getElementById('sidebar');
    const topbar = document.getElementById('topbar');

    const brand = `
      <a class="brand" href="index.html">
        <span class="brand-mark" aria-hidden="true"><img src="/img/sparkz-logo.png" alt="" width="40" height="40"></span>
        <span class="brand-text">
          <span class="brand-name">Sparkz Hub</span>
          <span class="brand-sub">Group order manager</span>
        </span>
      </a>`;

    if (sidebar) {
      sidebar.innerHTML = `
        <div class="sidebar-inner">
          <div class="d-flex align-items-center justify-content-between">
            ${brand}
            <button type="button" class="btn-close d-lg-none" data-bs-dismiss="offcanvas" data-bs-target="#sidebar" aria-label="Close navigation"></button>
          </div>
          <p class="nav-section">Workspace</p>
          <nav aria-label="Main navigation">
            <ul class="nav flex-column sidebar-nav">
              ${NAV_ITEMS.map((item) => `
                <li class="nav-item">
                  <a class="nav-link${item.key === page ? ' active' : ''}" href="${item.href}"${item.key === page ? ' aria-current="page"' : ''}>
                    <i class="bi ${item.icon}" aria-hidden="true"></i>
                    <span>${item.label}</span>
                  </a>
                </li>`).join('')}
            </ul>
          </nav>
          <div class="sidebar-batch" id="sidebarBatchCard">
            <p class="sidebar-batch-label">Current parcel</p>
            <p class="sidebar-batch-empty">Loading…</p>
          </div>
          <div class="dropup sidebar-profile mt-auto">
            <button class="profile-btn" type="button" data-bs-toggle="dropdown" aria-expanded="false">
              <span class="avatar avatar-lg" aria-hidden="true">?</span>
              <span class="profile-text">
                <a href="settings.html#account" class="text-reset text-decoration-none">Set up profile</a>
              </span>
              <i class="bi bi-three-dots-vertical ms-auto" aria-hidden="true"></i>
            </button>
            <ul class="dropdown-menu shadow-sm">
              <li><a class="dropdown-item" href="settings.html#account"><i class="bi bi-person me-2" aria-hidden="true"></i>Account & profile</a></li>
              <li><a class="dropdown-item" href="settings.html#data"><i class="bi bi-cloud-arrow-down me-2" aria-hidden="true"></i>Data & backup</a></li>
              <li><button class="dropdown-item text-danger" type="button" id="szLogout"><i class="bi bi-box-arrow-right me-2" aria-hidden="true"></i>Log out</button></li>
            </ul>
          </div>
        </div>`;
    }

    if (topbar) {
      topbar.innerHTML = `
        ${brand}
        <button class="btn btn-icon" type="button" data-bs-toggle="offcanvas" data-bs-target="#sidebar" aria-controls="sidebar" aria-label="Open navigation">
          <i class="bi bi-list fs-4" aria-hidden="true"></i>
        </button>`;
    }

    const logoutBtn = document.getElementById('szLogout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async (event) => {
        event.preventDefault();
        try {
          await fetch('/api/logout', { method: 'POST', credentials: 'include' });
        } catch {
          // Best effort: the server clears the cookie on the response anyway.
        }
        location.href = '/login';
      });
    }
  }

  /* Fill the data-dependent parts of the sidebar (current-parcel card and
     profile values) once SparkzStore.ready resolves. Called once from
     renderShell() and again from page code after each batch mutation. */
  function renderBatchCard() {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    const current = SparkzStore.getCurrentBatch();
    const settings = SparkzStore.getSettings();
    const entries = SparkzStore.getEntries();
    const buyersInCurrent = current ? entries.filter((e) => e.orderCode === current).length : 0;
    const hasProfile = Boolean(settings.profile.name);
    const initials = hasProfile
      ? settings.profile.name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase()
      : '?';
    const profileText = hasProfile
      ? `<span class="profile-name">${escapeHtml(settings.profile.name)}</span><span class="profile-handle">@${escapeHtml(settings.profile.handle)}</span>`
      : `<a href="settings.html#account" class="text-reset text-decoration-none">Set up profile</a>`;

    const batchCard = !current
      ? `<div class="sidebar-batch">
          <p class="sidebar-batch-label">Current parcel</p>
          <p class="sidebar-batch-empty">No parcel yet</p>
          <a class="btn btn-sm btn-primary w-100" href="add-orders.html"><i class="bi bi-plus-lg me-1" aria-hidden="true"></i>Create parcel</a>
        </div>`
      : `<div class="sidebar-batch">
          <p class="sidebar-batch-label">Current parcel</p>
          <p class="sidebar-batch-code">${escapeHtml(current)}</p>
          <p class="sidebar-batch-meta">${buyersInCurrent} buyer ${buyersInCurrent === 1 ? 'entry' : 'entries'}</p>
          <a class="btn btn-sm btn-primary w-100" href="add-orders.html"><i class="bi bi-plus-lg me-1" aria-hidden="true"></i>Add Order</a>
        </div>`;

    const existing = sidebar.querySelector('.sidebar-batch');
    if (existing) existing.outerHTML = batchCard;

    const avatar = sidebar.querySelector('.sidebar-profile .avatar-lg');
    const profileTextEl = sidebar.querySelector('.sidebar-profile .profile-text');
    if (avatar) avatar.textContent = initials;
    if (profileTextEl) profileTextEl.innerHTML = profileText;
  }

  async function renderShell() {
    renderShellStatic();
    try {
      await SparkzStore.ready;
      renderBatchCard();
    } catch {
      /* Load failed: the nav is already visible; leave an empty batch card so
         nothing shows wrong values. */
      const sidebar = document.getElementById('sidebar');
      if (sidebar) {
        const existing = sidebar.querySelector('.sidebar-batch');
        if (existing) existing.outerHTML = `
          <div class="sidebar-batch">
            <p class="sidebar-batch-label">Current parcel</p>
            <p class="sidebar-batch-empty">No parcel yet</p>
            <a class="btn btn-sm btn-primary w-100" href="add-orders.html"><i class="bi bi-plus-lg me-1" aria-hidden="true"></i>Create parcel</a>
          </div>`;
      }
    }
  }

  function showToast(message, { variant = 'success', actionHref, actionLabel, action, delay } = {}) {
    let container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'toast-container position-fixed bottom-0 end-0 p-3';
      document.body.appendChild(container);
    }
    const icons = { success: 'bi-check-circle-fill', danger: 'bi-exclamation-circle-fill', info: 'bi-info-circle-fill', dark: 'bi-check-circle-fill' };
    const el = document.createElement('div');
    el.className = `toast sz-toast sz-toast-${variant}`;
    el.setAttribute('role', variant === 'danger' ? 'alert' : 'status');
    el.setAttribute('aria-live', variant === 'danger' ? 'assertive' : 'polite');
    el.setAttribute('aria-atomic', 'true');
    el.innerHTML = `
      <div class="d-flex align-items-start gap-2 p-3">
        <i class="bi ${icons[variant] || icons.info} toast-icon" aria-hidden="true"></i>
        <div class="flex-grow-1">
          <div class="toast-message">${message}</div>
          ${actionHref ? `<a class="toast-action" href="${actionHref}">${escapeHtml(actionLabel || 'View')}</a>` : ''}
        </div>
        <button type="button" class="btn-close btn-close-sm" data-bs-dismiss="toast" aria-label="Close"></button>
      </div>`;
    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = escapeHtml(action.label);
      btn.addEventListener('click', (event) => {
        event.preventDefault();
        action.onClick();
        const instance = bootstrap.Toast.getInstance(el);
        if (instance) instance.hide();
      });
      el.querySelector('.flex-grow-1').appendChild(btn);
    }
    container.appendChild(el);
    const toast = new bootstrap.Toast(el, { delay: delay || 5000 });
    el.addEventListener('hidden.bs.toast', () => el.remove());
    toast.show();
  }

  /* Sync status banner: only one visible at a time, conflict > failed > upload.
     Renders a fixed banner at the top of the content area. textContent only. */
  let syncBannerKind = null;
  const SYNC_PRIORITY = { upload: 1, failed: 2, conflict: 3 };

  function ensureSyncBanner() {
    let banner = document.getElementById('szSyncBanner');
    if (banner) return banner;
    banner = document.createElement('div');
    banner.id = 'szSyncBanner';
    banner.className = 'sz-sync-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    const message = document.createElement('span');
    message.id = 'szSyncBannerMessage';
    banner.appendChild(message);
    const button = document.createElement('button');
    button.id = 'szSyncBannerAction';
    button.type = 'button';
    banner.appendChild(button);
    const target = document.querySelector('.app-content') || document.body;
    target.insertBefore(banner, target.firstChild);
    return banner;
  }

  function showSyncBanner({ kind, message, actionLabel, onAction } = {}) {
    const banner = ensureSyncBanner();
    const messageEl = document.getElementById('szSyncBannerMessage');
    const button = document.getElementById('szSyncBannerAction');
    if (message === undefined || message === '') {
      if (syncBannerKind === kind) {
        banner.style.display = 'none';
        syncBannerKind = null;
      }
      return;
    }
    if (syncBannerKind && SYNC_PRIORITY[kind] <= SYNC_PRIORITY[syncBannerKind]) return;
    messageEl.textContent = String(message);
    if (actionLabel && onAction) {
      button.textContent = actionLabel;
      button.style.display = 'inline-block';
      button.onclick = (event) => { event.preventDefault(); onAction(); };
    } else {
      button.style.display = 'none';
      button.onclick = null;
    }
    banner.dataset.kind = kind;
    syncBannerKind = kind;
    banner.style.display = 'flex';
  }

  /* Build the order confirmation message for one buyer entry from the settings
     confirmation template (or a passed-in template draft, e.g. the unsaved one
     in Settings). Replaces {username}, {order_code}, {items}, {total},
     {payment_status} and {payment_methods}. Used by the Masterlist "Copy OC"
     action and the Settings preview so both always render the same message. */
  function renderConfirmation(entry, template) {
    const settings = SparkzStore.getSettings() || {};
    if (template == null) template = settings.confirmationTemplate || SparkzStore.DEFAULT_TEMPLATE;
    const items = (entry.items || []).map((i) => {
      const parts = [i.name];
      if (i.description) parts.push(`(${i.description})`);
      return `• ${parts.join(' ')} × ${i.qty} — ${formatPeso(i.qty * i.price)}`;
    }).join('\n');
    const paymentMethods = SparkzStore.formatPaymentMethods(settings);
    const batch = entry.orderCode ? SparkzStore.getBatch(entry.orderCode) : null;
    const dopIso = entry.dop ?? (batch ? batch.dop : '');
    const postLink = entry.postLink ?? (batch ? batch.postLink : '');
    const isfFee = entry.isfFee !== undefined
      ? { status: 'ok', total: entry.isfFee } // lets the Settings preview sample supply a fake value
      : SparkzStore.getBuyerIsfFee(entry);
    const values = {
      '{username}': entry.username,
      '{order_code}': entry.orderCode,
      '{items}': items,
      '{total}': formatPeso(SparkzStore.entryTotalWithFee(entry)),
      '{payment_status}': entry.paymentStatus,
      '{payment_methods}': paymentMethods,
      '{dop}': dopIso ? SparkzStore.formatDate(dopIso) : 'TBA',
      '{fees}': isfFee.status === 'ok' ? formatPeso(isfFee.total) : 'TBA',
      '{post_link}': postLink || '(no post link set)',
      '{parcel_fee}': entry.parcelFee !== undefined
        ? formatPeso(entry.parcelFee) // lets the Settings preview sample supply a fake value
        : formatPeso(SparkzStore.getBuyerFee(entry)),
    };
    let text = template;
    Object.entries(values).forEach(([key, value]) => { text = text.split(key).join(value); });
    return text;
  }

  /* Reusable product list used by Add Orders and the Edit modal */
  class ProductEditor {
    constructor(container, { onChange, duplicate = false } = {}) {
      this.container = container;
      this.onChange = onChange || (() => {});
      this.uid = 0;
      this.prefix = container.id || 'products';
      this.canDuplicate = duplicate;

      container.addEventListener('input', (event) => {
        if (event.target.matches('[data-field="qty"], [data-field="price"]')) this.refresh();
      });
      container.addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="remove-item"]');
        if (button) { this.remove(button.closest('.product-item')); return; }
        const duplicate = event.target.closest('[data-action="duplicate-item"]');
        if (duplicate) { this.duplicate(duplicate.closest('.product-item')); return; }
        const manage = event.target.closest('[data-action="manage-isf-types"]');
        if (manage) { event.preventDefault(); openIsfManageModal(manage); }
      });
    }

    rows() {
      return [...this.container.querySelectorAll('.product-item')];
    }

    setItems(items = []) {
      this.container.innerHTML = '';
      const list = items.length ? items : [{}];
      list.forEach((item) => this.add(item, { focus: false, animate: false }));
      this.refresh();
    }

    add(item = {}, { focus = true, animate = true } = {}) {
      this.uid += 1;
      const id = `${this.prefix}-${this.uid}`;
      const row = document.createElement('div');
      row.className = `product-item${animate ? ' is-new' : ''}`;
      row.innerHTML = `
        <div class="product-item-head">
          <span class="product-item-title"><span class="item-index" aria-hidden="true">1</span><span class="item-label">Item 1</span></span>
          <div class="d-flex gap-2 align-items-center">
            ${this.canDuplicate ? `
            <button type="button" class="btn btn-icon btn-soft" data-action="duplicate-item" aria-label="Duplicate item" title="Duplicate item">
              <i class="bi bi-copy" aria-hidden="true"></i>
            </button>` : ''}
            <button type="button" class="btn btn-icon btn-icon-danger" data-action="remove-item" aria-label="Remove item" title="Remove item">
              <i class="bi bi-trash3" aria-hidden="true"></i>
            </button>
          </div>
        </div>
        <div class="row g-3">
          <div class="col-12">
            <label class="form-label" for="${id}-desc">Description <span class="text-muted fw-normal">(optional)</span></label>
            <textarea class="form-control" id="${id}-desc" data-field="description" rows="2" placeholder="Version, size, color, inclusions…"></textarea>
          </div>
          <div class="col-12">
            <label class="form-label" for="${id}-name">Item Name <span class="req" aria-hidden="true">*</span></label>
            <input type="text" class="form-control" id="${id}-name" data-field="name" required placeholder="e.g. Item name">
            <div class="invalid-feedback">Enter the item name.</div>
          </div>
          <div class="col-6 col-md-2">
            <label class="form-label" for="${id}-qty">Quantity <span class="req" aria-hidden="true">*</span></label>
            <input type="number" class="form-control" id="${id}-qty" data-field="qty" required min="1" step="1" inputmode="numeric" placeholder="1">
            <div class="invalid-feedback">At least 1.</div>
          </div>
          <div class="col-6 col-md-2">
            <label class="form-label" for="${id}-isfType">ISF type</label>
            <select class="form-select form-select-sm" id="${id}-isfType" data-field="isfType">${isfTypeSelectHtml(item.isfType)}</select>
            <a href="#" class="d-block mt-1 link-btn" data-action="manage-isf-types" title="Manage ISF types">Manage types</a>
          </div>
          <div class="col-6 col-md-3">
            <label class="form-label" for="${id}-price">Price <span class="req" aria-hidden="true">*</span></label>
            <div class="input-group has-validation">
              <span class="input-group-text">₱</span>
              <input type="number" class="form-control" id="${id}-price" data-field="price" required min="0" step="0.01" inputmode="decimal" placeholder="0.00">
              <div class="invalid-feedback">Enter a valid price.</div>
            </div>
          </div>
          <div class="col-12 col-md-5">
            <label class="form-label">Subtotal</label>
            <div class="subtotal-box">
              <span class="subtotal-formula" data-formula>0 × ₱0.00</span>
              <span class="subtotal-value" data-subtotal>₱0.00</span>
            </div>
          </div>
        </div>`;

      row.querySelector('[data-field="description"]').value = item.description || '';
      row.querySelector('[data-field="name"]').value = item.name || '';
      row.querySelector('[data-field="qty"]').value = item.qty ?? 1;
      row.querySelector('[data-field="price"]').value = item.price ?? '';
      const isfSelect = row.querySelector('[data-field="isfType"]');
      const wantedIsf = item.isfType ?? 'pc';
      isfSelect.value = wantedIsf;
      if (isfSelect.value !== wantedIsf) isfSelect.value = 'pc'; // saved type no longer exists: fall back to PC

      this.container.appendChild(row);
      this.refresh();
      isfSelect.addEventListener('change', (event) => {
        if (event.target.value === '__add__') { openAddIsfTypeModal(event.target); return; }
        event.target.dataset.prev = event.target.value;
      });
      if (focus) row.querySelector('[data-field="name"]').focus();
    }

    remove(row) {
      if (!row || this.rows().length <= 1) return;
      const rows = this.rows();
      const index = rows.indexOf(row);
      row.remove();
      this.refresh();
      const next = this.rows()[Math.max(0, index - 1)];
      next?.querySelector('[data-field="name"]').focus();
    }

    duplicate(row) {
      const rows = this.rows();
      const index = rows.indexOf(row);
      if (index === -1) return;
      const items = this.getItems();
      items.splice(index + 1, 0, { ...items[index] });
      this.setItems(items);
      const next = this.rows()[index + 1];
      next?.querySelector('[data-field="name"]').focus();
    }

    getItems() {
      return this.rows().map((row) => ({
        description: row.querySelector('[data-field="description"]').value.trim(),
        name: row.querySelector('[data-field="name"]').value.trim(),
        qty: parseInt(row.querySelector('[data-field="qty"]').value, 10) || 0,
        price: Math.round((parseFloat(row.querySelector('[data-field="price"]').value) || 0) * 100) / 100,
        isfType: row.querySelector('[data-field="isfType"]').value === '__add__' ? 'pc' : row.querySelector('[data-field="isfType"]').value,
      }));
    }

    total() {
      return this.getItems().reduce((sum, i) => sum + i.qty * i.price, 0);
    }

    refresh() {
      const rows = this.rows();
      rows.forEach((row, index) => {
        const n = index + 1;
        row.querySelector('.item-index').textContent = n;
        row.querySelector('.item-label').textContent = `Item ${n}`;
        const removeBtn = row.querySelector('[data-action="remove-item"]');
        removeBtn.disabled = rows.length === 1;
        removeBtn.setAttribute('aria-label', rows.length === 1 ? 'At least one item is required' : `Remove item ${n}`);
        removeBtn.title = rows.length === 1 ? 'At least one item is required' : `Remove item ${n}`;
        const qty = parseInt(row.querySelector('[data-field="qty"]').value, 10) || 0;
        const price = parseFloat(row.querySelector('[data-field="price"]').value) || 0;
        row.querySelector('[data-formula]').textContent = `${qty} × ${formatPeso(price)}`;
        row.querySelector('[data-subtotal]').textContent = formatPeso(qty * price);
      });
      this.onChange(this.total(), rows.length);
    }
  }

  /* ---------- Shared modals for ISF type management ---------- */

  let isfAddModalEl = null;
  let isfManageModalEl = null;
  let confirmModalEl = null;
  let isfAddTarget = null; // the <select> that triggered "Add custom…"

  /* Generic confirm modal (same pattern as the Settings page). Each modal is a
     direct child of <body>, and the .modal element itself (not a wrapper) is
     passed to bootstrap.Modal. `target` is the element that opened the confirm;
     when it lives inside another modal (the masterlist edit modal) that parent
     is hidden while the confirm is open and re-shown when it closes, so
     Bootstrap's modal-open/backdrop state stays consistent. */
  function showConfirm({ title, body, label = 'Continue', target, onConfirm, html = true }) {
    ensureConfirmModal();
    document.getElementById('szConfirmModalLabel').textContent = title;
    const bodyEl = document.getElementById('szConfirmModalBody');
    if (html) bodyEl.innerHTML = body; else bodyEl.textContent = body;
    const btn = document.getElementById('szConfirmModalAction');
    btn.textContent = label;
    const parent = target ? target.closest('.modal') : null;
    const parentModal = parent ? bootstrap.Modal.getInstance(parent) : null;
    if (parentModal) parentModal.hide();
    const modal = bootstrap.Modal.getInstance(confirmModalEl) || new bootstrap.Modal(confirmModalEl);
    btn.onclick = (event) => {
      event.preventDefault();
      modal.hide();
      if (parentModal) parentModal.show();
      onConfirm();
    };
    modal.show();
  }

  function ensureConfirmModal() {
    if (confirmModalEl) return;
    confirmModalEl = document.createElement('div');
    confirmModalEl.className = 'modal fade';
    confirmModalEl.id = 'szConfirmModal';
    confirmModalEl.setAttribute('tabindex', '-1');
    confirmModalEl.setAttribute('aria-labelledby', 'szConfirmModalLabel');
    confirmModalEl.setAttribute('aria-hidden', 'true');
    confirmModalEl.innerHTML = `
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="szConfirmModalLabel">Confirm</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body" id="szConfirmModalBody"></div>
          <div class="modal-footer">
            <button type="button" class="btn btn-light-soft" data-bs-dismiss="modal">Cancel</button>
            <button type="button" class="btn btn-danger" id="szConfirmModalAction">Continue</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(confirmModalEl);
  }

  function ensureIsfAddModal() {
    if (isfAddModalEl) return isfAddModalEl;
    isfAddModalEl = document.createElement('div');
    isfAddModalEl.className = 'modal fade';
    isfAddModalEl.id = 'isfAddModal';
    isfAddModalEl.setAttribute('tabindex', '-1');
    isfAddModalEl.setAttribute('aria-labelledby', 'isfAddModalLabel');
    isfAddModalEl.setAttribute('aria-hidden', 'true');
    isfAddModalEl.innerHTML = `
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="isfAddModalLabel">Add ISF type</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <input type="text" class="form-control" id="isfAddInput" placeholder="e.g. Photocard">
            <div class="invalid-feedback d-none" id="isfAddError">Type name is required.</div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-light-soft" data-bs-dismiss="modal">Cancel</button>
            <button type="button" class="btn btn-primary" id="isfAddSave">Add type</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(isfAddModalEl);
    const input = isfAddModalEl.querySelector('#isfAddInput');
    const error = isfAddModalEl.querySelector('#isfAddError');
    isfAddModalEl.querySelector('#isfAddSave').addEventListener('click', () => {
      const name = input.value.trim();
      const result = SparkzStore.addIsfType(name);
      if (!result.ok) {
        input.classList.add('is-invalid');
        error.textContent = result.error === 'duplicate' ? `A type named “${escapeHtml(name)}” already exists.` : 'Type name is required.';
        error.classList.remove('d-none');
        return;
      }
      const type = result.type;
      document.querySelectorAll('[data-field="isfType"]').forEach((select) => {
        if ([...select.options].some((option) => option.value === type.id)) return;
        select.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(type.id)}">${escapeHtml(type.label)}</option>`);
      });
      if (isfAddTarget) {
        isfAddTarget.value = type.id;
        isfAddTarget.dataset.prev = type.id;
      }
      input.value = '';
      input.classList.remove('is-invalid');
      error.classList.add('d-none');
      bootstrap.Modal.getInstance(isfAddModalEl).hide();
      showToast(`Added ISF type “${escapeHtml(type.label)}”.`);
    });
    return isfAddModalEl;
  }

  function openAddIsfTypeModal(select) {
    ensureIsfAddModal();
    isfAddTarget = select;
    // When opened from inside another modal (the masterlist edit modal) hide the
    // parent first so Bootstrap's modal-open/backdrop state stays consistent,
    // then re-show it when this modal closes.
    const parent = select.closest('.modal');
    const parentModal = parent ? bootstrap.Modal.getInstance(parent) : null;
    if (parentModal) parentModal.hide();
    if (parentModal) {
      isfAddModalEl.addEventListener('hidden.bs.modal', () => parentModal.show(), { once: true });
    }
    const input = isfAddModalEl.querySelector('#isfAddInput');
    const error = isfAddModalEl.querySelector('#isfAddError');
    input.value = '';
    input.classList.remove('is-invalid');
    error.classList.add('d-none');
    isfAddModalEl.addEventListener('hidden.bs.modal', () => {
      // Cancel (or dismiss without saving): revert the select to its previous value.
      if (isfAddTarget) { isfAddTarget.value = isfAddTarget.dataset.prev || 'pc'; isfAddTarget = null; }
    }, { once: true });
    const modal = bootstrap.Modal.getInstance(isfAddModalEl) || new bootstrap.Modal(isfAddModalEl);
    modal.show();
    input.focus();
  }

  function renderIsfManageList() {
    const list = document.getElementById('isfManageList');
    if (!list) return;
    const types = SparkzStore.getIsfTypes().filter((t) => !t.builtin);
    if (!types.length) { list.innerHTML = '<p class="text-muted small">No custom ISF types.</p>'; return; }
    list.innerHTML = types.map((t) => `
      <div class="d-flex align-items-center justify-content-between gap-2 mb-2">
        <span>${escapeHtml(t.label)}</span>
        <button type="button" class="btn btn-icon btn-icon-danger" data-delete-type="${escapeHtml(t.id)}" aria-label="Delete ${escapeHtml(t.label)}">
          <i class="bi bi-trash3" aria-hidden="true"></i>
        </button>
      </div>`).join('');
  }

  function ensureIsfManageModal() {
    if (isfManageModalEl) return isfManageModalEl;
    isfManageModalEl = document.createElement('div');
    isfManageModalEl.className = 'modal fade';
    isfManageModalEl.id = 'isfManageModal';
    isfManageModalEl.setAttribute('tabindex', '-1');
    isfManageModalEl.setAttribute('aria-labelledby', 'isfManageModalLabel');
    isfManageModalEl.setAttribute('aria-hidden', 'true');
    isfManageModalEl.innerHTML = `
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title" id="isfManageModalLabel">Manage ISF types</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body" id="isfManageList"></div>
          <div class="modal-footer">
            <button type="button" class="btn btn-light-soft" data-bs-dismiss="modal">Done</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(isfManageModalEl);
    const list = isfManageModalEl.querySelector('#isfManageList');
    list.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-delete-type]');
      if (!btn) return;
      const id = btn.dataset.deleteType;
      const type = SparkzStore.getIsfTypes().find((t) => t.id === id);
      if (!type) return;
      let count = 0;
      SparkzStore.getEntries().forEach((e) => {
        e.items.forEach((i) => { if (i.isfType === id) count += 1; });
      });
      showConfirm({
        target: btn,
        title: `Delete “${escapeHtml(type.label)}”?`,
        body: count
          ? `This removes the type and <strong>${count}</strong> item${count === 1 ? '' : 's'} will be reassigned to PC.`
          : 'This removes the type. No items currently use it.',
        label: 'Delete',
        onConfirm: () => {
          const result = SparkzStore.deleteIsfType(id);
          if (!result.ok) return;
          document.querySelectorAll('[data-field="isfType"]').forEach((select) => {
            const option = [...select.options].find((o) => o.value === id);
            if (option) option.remove();
            if (select.value === id) select.value = 'pc';
          });
          renderIsfManageList();
          showToast(count
            ? `Deleted “${escapeHtml(type.label)}”. ${count} item${count === 1 ? '' : 's'} reassigned to PC.`
            : `Deleted “${escapeHtml(type.label)}”.`, { variant: 'info' });
        },
      });
    });
    return isfManageModalEl;
  }

  function openIsfManageModal(trigger) {
    ensureIsfManageModal();
    renderIsfManageList();
    const parent = trigger ? trigger.closest('.modal') : null;
    const parentModal = parent ? bootstrap.Modal.getInstance(parent) : null;
    if (parentModal) parentModal.hide();
    if (parentModal) {
      isfManageModalEl.addEventListener('hidden.bs.modal', () => parentModal.show(), { once: true });
    }
    const modal = bootstrap.Modal.getInstance(isfManageModalEl) || new bootstrap.Modal(isfManageModalEl);
    modal.show();
  }

  /* ---------- Shared skeleton loading state ---------- */
  /* Reveals `skeleton` inside `container` only after ~150 ms, so fast loads
     never flash it. `onReady` renders the real content; `onError` shows the
     error card. Returns { start, ready, fail }. */
  function skeletonLoader({ container, skeleton, onReady, onError }) {
    let timer = null;
    let settled = false;
    let showing = false;

    function reveal() {
      if (settled || showing) return;
      showing = true;
      container.classList.remove('d-none');
      container.innerHTML = skeleton;
    }

    function clear() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (showing) { container.innerHTML = ''; container.classList.add('d-none'); showing = false; }
    }

    return {
      start() { timer = setTimeout(reveal, 150); },
      ready() { if (settled) return; settled = true; clear(); onReady(); },
      fail() { if (settled) return; settled = true; clear(); onError(); },
      /* Settle without callbacks - for paths that handle UI themselves (e.g. no-sheets) */
      settle() { settled = true; clear(); },
    };
  }

  document.addEventListener('DOMContentLoaded', renderShell);

  /* ---------- Count-up helper ---------- */
  /* Animates a number from 0 to target in ~750ms ease-out.
     Call AFTER content is revealed (d-none removed). Reads final text
     from the element at call time. Keeps prefix/suffix/decimals exactly.
     Non-numeric, "—", or 0 values are not animated.
     Only runs while html.sz-first-load is present (first visit per tab).
     Accessibility: final value in aria-label on visual layer; screen
     readers get final text at once. */
  function countUp(el) {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isFirstLoad = el.closest('.sz-animate-in') !== null;
    if (prefersReduced || !isFirstLoad) return;

    const text = (el.textContent || '').trim();
    if (!text || text === '—') return;

    /* Parse number from formatted string (₱2,900.00 -> 2900, "3 parcels" -> 3) */
    const numMatch = text.match(/([\d,]+\.?\d*)/);
    if (!numMatch) return;
    const target = parseFloat(numMatch[1].replace(/,/g, ''));
    if (!isFinite(target) || target === 0) return;

    /* Build visual layer with aria-hidden */
    const visual = document.createElement('span');
    visual.className = 'sz-countup-visual';
    visual.setAttribute('aria-hidden', 'true');
    visual.textContent = text; /* start with final text, will be overwritten */

    const final = document.createElement('span');
    final.className = 'sz-countup-final';
    final.textContent = text;
    final.setAttribute('aria-label', text);

    el.textContent = '';
    el.appendChild(visual);
    el.appendChild(final);

    const duration = 750;
    const ease = t => 1 - Math.pow(1 - t, 3); /* cubic ease-out */
    const start = performance.now();

    function tick(now) {
      const p = Math.min(1, (now - start) / duration);
      const eased = ease(p);
      const current = Math.round(target * eased);
      /* Reconstruct with same prefix/suffix pattern */
      visual.textContent = text.replace(/[\d,]+\.?\d*/, current.toLocaleString('en-PH', {
        minimumFractionDigits: text.includes('.') ? 2 : 0,
        maximumFractionDigits: text.includes('.') ? 2 : 0,
        useGrouping: true,
      }));
      if (p < 1) requestAnimationFrame(tick);
      else {
        /* Replace with plain final text - no leftover spans for a11y */
        el.textContent = text;
      }
    }
    requestAnimationFrame(tick);
  }

  return {
    formatPeso,
    escapeHtml,
    paymentBadge,
    parcelBadge,
    fillSelect,
    showToast,
    showSyncBanner,
    showConfirm,
    renderShell,
    renderConfirmation,
    formatDate: SparkzStore.formatDate,
    skeletonLoader,
    ProductEditor,
    memberPillHtml,
    memberTextColor,
    countUp,
  };
})();

/* Never let a wheel gesture accidentally change a focused number field's
   value (Price, Quantity, Fee…). type="number" stays so phone numeric
   keypads and validation keep working. */
addEventListener('wheel', (event) => {
  const target = event.target;
  if (target.matches('input[type=number]') && document.activeElement === target) target.blur();
}, { passive: true });
