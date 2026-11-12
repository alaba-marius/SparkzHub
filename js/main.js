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

  const paymentBadge = (status) =>
    `<span class="status-badge ${PAYMENT_CLASS[status] || ''}"><span class="dot" aria-hidden="true"></span>${escapeHtml(status)}</span>`;

  const parcelBadge = (status) =>
    `<span class="parcel-badge ${PARCEL_CLASS[status] || ''}"><i class="bi bi-geo-alt" aria-hidden="true"></i>${escapeHtml(status)}</span>`;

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

  function renderShell() {
    const page = document.body.dataset.page;
    const sidebar = document.getElementById('sidebar');
    const topbar = document.getElementById('topbar');
    const settings = SparkzStore.getSettings();
    const current = SparkzStore.getCurrentBatch();
    const buyersInCurrent = SparkzStore.getEntries().filter((e) => e.orderCode === current).length;
    const initials = settings.profile.name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase();

    const brand = `
      <a class="brand" href="index.html">
        <span class="brand-mark" aria-hidden="true"><i class="bi bi-stars"></i></span>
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

          <div class="sidebar-batch">
            <p class="sidebar-batch-label">Current parcel</p>
            <p class="sidebar-batch-code">${escapeHtml(current)}</p>
            <p class="sidebar-batch-meta">${buyersInCurrent} buyer ${buyersInCurrent === 1 ? 'entry' : 'entries'}</p>
            <a class="btn btn-sm btn-primary w-100" href="add-orders.html"><i class="bi bi-plus-lg me-1" aria-hidden="true"></i>Add Order</a>
          </div>

          <div class="dropup sidebar-profile mt-auto">
            <button class="profile-btn" type="button" data-bs-toggle="dropdown" aria-expanded="false">
              <span class="avatar avatar-lg" aria-hidden="true">${escapeHtml(initials)}</span>
              <span class="profile-text">
                <span class="profile-name">${escapeHtml(settings.profile.name)}</span>
                <span class="profile-handle">@${escapeHtml(settings.profile.handle)}</span>
              </span>
              <i class="bi bi-three-dots-vertical ms-auto" aria-hidden="true"></i>
            </button>
            <ul class="dropdown-menu shadow-sm">
              <li><a class="dropdown-item" href="settings.html#account"><i class="bi bi-person me-2" aria-hidden="true"></i>Account & profile</a></li>
              <li><a class="dropdown-item" href="settings.html#data"><i class="bi bi-cloud-arrow-down me-2" aria-hidden="true"></i>Data & backup</a></li>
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
  }

  function showToast(message, { variant = 'success', actionHref, actionLabel } = {}) {
    let container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'toast-container position-fixed bottom-0 end-0 p-3';
      document.body.appendChild(container);
    }
    const icons = { success: 'bi-check-circle-fill', danger: 'bi-exclamation-circle-fill', info: 'bi-info-circle-fill' };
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
    container.appendChild(el);
    const toast = new bootstrap.Toast(el, { delay: 5000 });
    el.addEventListener('hidden.bs.toast', () => el.remove());
    toast.show();
  }

  /* Reusable product list used by Add Orders and the Edit modal */
  class ProductEditor {
    constructor(container, { onChange } = {}) {
      this.container = container;
      this.onChange = onChange || (() => {});
      this.uid = 0;
      this.prefix = container.id || 'products';

      container.addEventListener('input', (event) => {
        if (event.target.matches('[data-field="qty"], [data-field="price"]')) this.refresh();
      });
      container.addEventListener('click', (event) => {
        const button = event.target.closest('[data-action="remove-item"]');
        if (button) this.remove(button.closest('.product-item'));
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
          <button type="button" class="btn btn-icon btn-icon-danger" data-action="remove-item" aria-label="Remove item">
            <i class="bi bi-trash3" aria-hidden="true"></i>
          </button>
        </div>
        <div class="row g-3">
          <div class="col-12">
            <label class="form-label" for="${id}-desc">Description <span class="text-muted fw-normal">(optional)</span></label>
            <textarea class="form-control" id="${id}-desc" data-field="description" rows="2" placeholder="Version, size, color, inclusions…"></textarea>
          </div>
          <div class="col-12">
            <label class="form-label" for="${id}-name">Item Name <span class="req" aria-hidden="true">*</span></label>
            <input type="text" class="form-control" id="${id}-name" data-field="name" required placeholder="e.g. Seoyeon Lovelu Sweater Wink">
            <div class="invalid-feedback">Enter the item name.</div>
          </div>
          <div class="col-6 col-md-3">
            <label class="form-label" for="${id}-qty">Quantity <span class="req" aria-hidden="true">*</span></label>
            <input type="number" class="form-control" id="${id}-qty" data-field="qty" required min="1" step="1" inputmode="numeric" placeholder="1">
            <div class="invalid-feedback">At least 1.</div>
          </div>
          <div class="col-6 col-md-4">
            <label class="form-label" for="${id}-price">Price <span class="req" aria-hidden="true">*</span></label>
            <div class="input-group has-validation">
              <span class="input-group-text">₱</span>
              <input type="number" class="form-control" id="${id}-price" data-field="price" required min="0" step="0.01" inputmode="decimal" placeholder="0.00">
              <div class="invalid-feedback">Enter a valid price.</div>
            </div>
          </div>
          <div class="col-12 col-md-5">
            <span class="form-label d-block">Subtotal</span>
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

      this.container.appendChild(row);
      this.refresh();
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

    getItems() {
      return this.rows().map((row) => ({
        description: row.querySelector('[data-field="description"]').value.trim(),
        name: row.querySelector('[data-field="name"]').value.trim(),
        qty: parseInt(row.querySelector('[data-field="qty"]').value, 10) || 0,
        price: Math.round((parseFloat(row.querySelector('[data-field="price"]').value) || 0) * 100) / 100,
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

  document.addEventListener('DOMContentLoaded', renderShell);

  return {
    formatPeso,
    escapeHtml,
    paymentBadge,
    parcelBadge,
    fillSelect,
    showToast,
    renderShell,
    ProductEditor,
  };
})();
