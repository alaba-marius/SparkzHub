/* Sparkz Hub — Masterlist page */
document.addEventListener('DOMContentLoaded', async () => {
  await SparkzStore.ready;
  const { formatPeso, escapeHtml, paymentBadge, parcelBadge, fillSelect, showToast, renderConfirmation, ProductEditor, formatDate } = Sparkz;

  const el = {
    paidCount: document.getElementById('paidCount'),
    unpaidCount: document.getElementById('unpaidCount'),
    paidAmount: document.getElementById('paidAmount'),
    unpaidAmount: document.getElementById('unpaidAmount'),
    summaryNote: document.getElementById('summaryNote'),
    search: document.getElementById('searchInput'),
    batchFilter: document.getElementById('batchFilter'),
    paymentFilter: document.getElementById('paymentFilter'),
    parcelFilter: document.getElementById('parcelFilter'),
    resultMeta: document.getElementById('resultMeta'),
    list: document.getElementById('batchList'),
    empty: document.getElementById('emptyState'),
  };

  const collapsed = new Set();
  const params = new URLSearchParams(window.location.search);
  let highlightId = params.get('highlight');
  const DISCORD_LINK = /^https:\/\/((ptb\.|canary\.)?discord(app)?\.com)\/channels\/(\d+|@me)\/\d+\/\d+\/?$/;

  function groupOfCode(code) {
    return String(code).split('-')[0].toUpperCase().replace(/\d+$/, '');
  }

  function batchGroups() {
    const groups = new Set();
    SparkzStore.getBatches().forEach((b) => {
      const g = groupOfCode(b.code);
      if (g) groups.add(g);
    });
    SparkzStore.getPrefixes().forEach((p) => {
      const g = groupOfCode(p.prefix);
      if (g) groups.add(g);
    });
    return [...groups].sort();
  }

  function populateFilters() {
    const groups = batchGroups();
    const keep = el.batchFilter.value;
    fillSelect(el.batchFilter, groups, { placeholder: 'All order codes', selected: keep });
    fillSelect(el.paymentFilter, SparkzStore.PAYMENT_STATUSES, { placeholder: 'All payments', selected: el.paymentFilter.value });
    fillSelect(el.parcelFilter, SparkzStore.PARCEL_STATUSES, { placeholder: 'All parcels', selected: el.parcelFilter.value });
  }

  const filtersActive = () =>
    Boolean(el.search.value.trim() || el.batchFilter.value || el.paymentFilter.value || el.parcelFilter.value);

  function matches(entry) {
    const q = el.search.value.trim().toLowerCase().replace(/^@/, '');
    if (el.batchFilter.value && groupOfCode(entry.orderCode) !== el.batchFilter.value) return false;
    if (el.paymentFilter.value && entry.paymentStatus !== el.paymentFilter.value) return false;
    if (el.parcelFilter.value && entry.parcelStatus !== el.parcelFilter.value) return false;
    if (!q) return true;
    return (
      entry.username.toLowerCase().includes(q) ||
      entry.orderCode.toLowerCase().includes(q) ||
      entry.items.some((i) => i.name.toLowerCase().includes(q))
    );
  }

  function renderSummary(entries) {
    const paid = entries.filter((e) => e.paymentStatus === 'Paid');
    const pending = entries.filter((e) => e.paymentStatus === 'Pending');
    const cancelled = entries.filter((e) => e.paymentStatus === 'Cancelled').length;
    const sum = (list) => list.reduce((s, e) => s + SparkzStore.entryTotalWithFee(e), 0);
    el.paidCount.textContent = paid.length;
    el.unpaidCount.textContent = pending.length;
    el.paidAmount.textContent = formatPeso(sum(paid));
    el.unpaidAmount.textContent = formatPeso(sum(pending));
    el.summaryNote.innerHTML = `<i class="bi bi-info-circle me-1" aria-hidden="true"></i>Counts are buyer entries, not products.${
      cancelled ? ` ${cancelled} cancelled ${cancelled === 1 ? 'entry is' : 'entries are'} excluded.` : ''
    }`;
  }

  function buyerRow(entry) {
    const total = SparkzStore.entryTotalWithFee(entry);
    const entryFee = SparkzStore.getEntryFee(entry);
    const count = SparkzStore.itemCount(entry);
    const name = escapeHtml(entry.username);
    const isfTypes = SparkzStore.getIsfTypes();
    const products = entry.items.map((i) => {
      const type = isfTypes.find((t) => t.id === i.isfType);
      const tag = i.isfType && i.isfType !== 'pc'
        ? `<span class="other-tag" title="${escapeHtml(type ? type.label : i.isfType)}">${escapeHtml(type ? type.label : i.isfType)}</span>`
        : '';
      return `
      <li>
        <span class="p-name">${escapeHtml(i.name)}${i.description ? `<span class="p-desc">${escapeHtml(i.description)}</span>` : ''}${tag}</span>
        <span class="p-qty">× ${i.qty}</span>
        <span class="p-price">${formatPeso(i.qty * i.price)}</span>
      </li>`;
    }).join('');

    return `
      <article class="buyer-row${entry.paymentStatus === 'Cancelled' ? ' is-cancelled' : ''}" data-id="${entry.id}" id="entry-${entry.id}">
        <div class="cell-name">
          <div class="min-w-0">
            <div class="buyer-username">@${name}</div>
            <div class="buyer-sub">${entry.items.length} ${entry.items.length === 1 ? 'product' : 'products'} · ${count} pc${count === 1 ? '' : 's'}</div>
          </div>
        </div>
        <div class="cell-products buyer-products">
          <ul class="product-list" aria-label="Products for @${name}">${products}</ul>
          ${entry.remarks ? `<p class="remarks-note"><i class="bi bi-chat-left-text" aria-hidden="true"></i><span>${escapeHtml(entry.remarks)}</span></p>` : ''}
        </div>
        <div class="cell-payment"><span class="visually-hidden">Payment status: </span>${paymentBadge(entry.paymentStatus)}</div>
        <div class="cell-parcel"><span class="visually-hidden">Parcel status: </span>${parcelBadge(entry.parcelStatus)}</div>
        <div class="cell-total"><span class="cell-label">Total</span><span class="buyer-total-value">${formatPeso(total)}</span>${entryFee > 0 ? `<div class="fee-note text-muted small">incl. ${formatPeso(entryFee)} fee</div>` : ''}</div>
        <div class="cell-actions dropdown">
          <button class="btn btn-icon" type="button" data-bs-toggle="dropdown" data-bs-popper-config='{"strategy":"fixed"}' aria-expanded="false" aria-label="Actions for @${name}">
            <i class="bi bi-three-dots" aria-hidden="true"></i>
          </button>
          <ul class="dropdown-menu dropdown-menu-end shadow-sm">
            <li><button class="dropdown-item" type="button" data-action="copy-oc" data-id="${entry.id}"><i class="bi bi-clipboard me-2" aria-hidden="true"></i>Copy OC</button></li>
            <li><button class="dropdown-item" type="button" data-action="edit" data-id="${entry.id}"><i class="bi bi-pencil me-2" aria-hidden="true"></i>Edit order</button></li>
            <li><hr class="dropdown-divider"></li>
            <li><button class="dropdown-item text-danger" type="button" data-action="delete" data-id="${entry.id}"><i class="bi bi-trash3 me-2" aria-hidden="true"></i>Delete</button></li>
          </ul>
        </div>
      </article>`;
  }

  function batchCard(code, entries, allInBatch) {
    const active = allInBatch.filter((e) => e.paymentStatus !== 'Cancelled');
    const paid = allInBatch.filter((e) => e.paymentStatus === 'Paid').length;
    const pending = allInBatch.filter((e) => e.paymentStatus === 'Pending').length;
    const items = allInBatch.reduce((s, e) => s + SparkzStore.itemCount(e), 0);
    const total = active.reduce((s, e) => s + SparkzStore.entryTotalWithFee(e), 0);
    const isOpen = filtersActive() || !collapsed.has(code);
    const collapseId = `batch-${code.replace(/[^a-z0-9]/gi, '-')}`;
    const buyersLabel = `${allInBatch.length} buyer ${allInBatch.length === 1 ? 'entry' : 'entries'}`;
    const matchLabel = filtersActive() && entries.length !== allInBatch.length ? ` · ${entries.length} shown` : '';
    const batch = SparkzStore.getBatch(code);
    const dop = batch ? batch.dop : '';
    const postLink = batch ? batch.postLink : '';
    const description = batch ? batch.description || '' : '';
    const todayIso = new Date().toISOString().slice(0, 10);
    const overdue = Boolean(dop && dop < todayIso && allInBatch.some((e) => e.paymentStatus === 'Pending'));
    const postLinkLink = postLink && DISCORD_LINK.test(postLink)
      ? `<a href="${escapeHtml(postLink)}" target="_blank" rel="noopener noreferrer" aria-label="Open product post for ${escapeHtml(code)}" class="batch-post-link" title="${escapeHtml(postLink)}"><i class="bi bi-link-45deg" aria-hidden="true"></i></a> `
      : '';

    const body = entries.length
      ? `<div class="buyer-list">
          <div class="buyer-row buyer-head" aria-hidden="true">
            <span>Buyer</span><span>Products</span><span>Payment</span><span>Parcel</span><span class="text-end">Total</span><span></span>
          </div>
          ${entries.map(buyerRow).join('')}
        </div>`
      : `<div class="batch-empty">No buyers in this parcel yet. <a href="add-orders.html?batch=${encodeURIComponent(code)}">Add the first order</a>.</div>`;

    return `
      <section class="card-soft batch-card" data-code="${escapeHtml(code)}" aria-label="Order Code ${escapeHtml(code)}">
        <div class="batch-header">
          <button class="batch-toggle" type="button" data-bs-toggle="collapse" data-bs-target="#${collapseId}"
            aria-expanded="${isOpen}" aria-controls="${collapseId}" data-code="${escapeHtml(code)}">
            <i class="bi bi-chevron-right chevron" aria-hidden="true"></i>
            <span class="batch-icon" aria-hidden="true"><i class="bi bi-box-seam"></i></span>
            <span class="batch-title">
              <span class="batch-code">${escapeHtml(code)}</span>
              <span class="batch-meta">${postLinkLink}${buyersLabel} · ${items} item${items === 1 ? '' : 's'}${matchLabel}${dop ? ` · DoP ${formatDate(dop)}${overdue ? ' <span class="status-badge batch-overdue">Overdue</span>' : ''}` : ''}</span>
              ${description ? `<span class="batch-desc" title="${escapeHtml(description)}">${escapeHtml(description)}</span>` : ''}
            </span>
          </button>
          <div class="batch-stats d-none d-md-flex">
            <span class="mini-stat"><span class="mini-stat-label">Paid</span><span class="mini-stat-value is-paid">${paid}</span></span>
            <span class="mini-stat"><span class="mini-stat-label">Pending</span><span class="mini-stat-value is-pending">${pending}</span></span>
            <span class="mini-stat"><span class="mini-stat-label">Parcel total</span><span class="mini-stat-value">${formatPeso(total)}</span></span>
          </div>
          <a class="btn btn-sm btn-soft flex-shrink-0" href="add-orders.html?batch=${encodeURIComponent(code)}" title="Add a buyer (pahabol) to ${escapeHtml(code)}">
            <i class="bi bi-person-plus" aria-hidden="true"></i><span class="d-none d-sm-inline ms-1">Add buyer</span>
          </a>
        </div>
        <div class="collapse${isOpen ? ' show' : ''}" id="${collapseId}" data-code="${escapeHtml(code)}">${body}</div>
      </section>`;
  }

  function render() {
    const entries = SparkzStore.getEntries();
    const batches = SparkzStore.getBatches();
    renderSummary(entries);

    const filtered = entries.filter(matches);
    const active = filtersActive();
    const cards = batches
      .map((batch) => {
        const all = entries.filter((e) => e.orderCode === batch.code);
        const shown = filtered.filter((e) => e.orderCode === batch.code);
        if (active && !shown.length) return '';
        return batchCard(batch.code, shown, all);
      })
      .filter(Boolean);

    el.list.innerHTML = cards.join('');
    const totallyEmpty = entries.length === 0;
    el.empty.innerHTML = totallyEmpty
      ? `<div class="empty-icon" aria-hidden="true"><i class="bi bi-box-seam"></i></div>
         <h2 class="h5 fw-bold">No orders yet</h2>
         <p class="text-muted mb-3">Your masterlist is empty. <a href="add-orders.html" class="text-primary fw-semibold text-decoration-none">Add your first order →</a></p>`
      : `<div class="empty-icon" aria-hidden="true"><i class="bi bi-search"></i></div>
         <h2 class="h5 fw-bold">No matching entries</h2>
         <p class="text-muted mb-3">Try a different search or clear your filters.</p>
         <button type="button" class="btn btn-soft" id="emptyReset">Reset filters</button>`;
    el.empty.classList.toggle('d-none', cards.length > 0);
    if (!totallyEmpty) el.empty.querySelector('#emptyReset')?.addEventListener('click', resetFilters);
    el.resultMeta.textContent = active
      ? `Showing ${filtered.length} of ${entries.length} buyer entries`
      : `${entries.length} buyer entries across ${batches.length} parcels`;

    if (highlightId) {
      const row = document.getElementById(`entry-${highlightId}`);
      if (row) {
        row.classList.add('is-highlight');
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      highlightId = null;
      history.replaceState(null, '', window.location.pathname);
    }
  }

  /* Remember which parcels the user collapsed so re-renders keep their state */
  el.list.addEventListener('hide.bs.collapse', (e) => {
    if (e.target.dataset.code) collapsed.add(e.target.dataset.code);
  });
  el.list.addEventListener('show.bs.collapse', (e) => {
    if (e.target.dataset.code) collapsed.delete(e.target.dataset.code);
  });

  function setAll(open) {
    SparkzStore.getBatches().forEach((b) => (open ? collapsed.delete(b.code) : collapsed.add(b.code)));
    el.list.querySelectorAll('.collapse').forEach((c) => bootstrap.Collapse.getOrCreateInstance(c, { toggle: false })[open ? 'show' : 'hide']());
  }
  document.getElementById('expandAll').addEventListener('click', () => setAll(true));
  document.getElementById('collapseAll').addEventListener('click', () => setAll(false));

  let searchTimer;
  el.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 120);
  });
  [el.batchFilter, el.paymentFilter, el.parcelFilter].forEach((s) => s.addEventListener('change', render));

  function resetFilters() {
    el.search.value = '';
    el.batchFilter.value = '';
    el.paymentFilter.value = '';
    el.parcelFilter.value = '';
    render();
    el.search.focus();
  }
  document.getElementById('resetFilters').addEventListener('click', resetFilters);
  document.getElementById('emptyReset').addEventListener('click', resetFilters);

  /* ---------- Edit ---------- */
  const editModalEl = document.getElementById('editModal');
  const editModal = new bootstrap.Modal(editModalEl);
  const editForm = document.getElementById('editForm');
  const editTotal = document.getElementById('editTotal');
  const editItemCount = document.getElementById('editItemCount');
  const editor = new ProductEditor(document.getElementById('editProducts'), {
    onChange: (total, count) => {
      editTotal.textContent = formatPeso(total);
      editItemCount.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    },
  });
  fillSelect(document.getElementById('editPayment'), SparkzStore.PAYMENT_STATUSES);
  fillSelect(document.getElementById('editParcel'), SparkzStore.PARCEL_STATUSES);
  document.getElementById('editAddItem').addEventListener('click', () => editor.add());

  let editingId = null;
  function openEdit(id) {
    const entry = SparkzStore.getEntry(id);
    if (!entry) return;
    editingId = id;
    editForm.classList.remove('was-validated');
    document.getElementById('editOrderCode').textContent = entry.orderCode;
    document.getElementById('editUsername').value = entry.username;
    document.getElementById('editPayment').value = entry.paymentStatus;
    document.getElementById('editParcel').value = entry.parcelStatus;
    document.getElementById('editRemarks').value = entry.remarks || '';
    editor.setItems(entry.items);

    const moveTarget = document.getElementById('moveTarget');
    const others = [...SparkzStore.getBatches()].reverse().filter((b) => b.code !== entry.orderCode);
    moveTarget.innerHTML = others.map((b) => `<option value="${escapeHtml(b.code)}">${escapeHtml(b.code)}</option>`).join('');
    document.getElementById('editMoveEntry').disabled = others.length === 0;

    editModal.show();
  }

  editForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!editForm.checkValidity()) {
      editForm.classList.add('was-validated');
      editForm.querySelector(':invalid')?.focus();
      return;
    }
    const username = document.getElementById('editUsername').value.trim().replace(/^@+/, '');
    SparkzStore.updateEntry(editingId, {
      username,
      items: editor.getItems(),
      paymentStatus: document.getElementById('editPayment').value,
      parcelStatus: document.getElementById('editParcel').value,
      remarks: document.getElementById('editRemarks').value.trim(),
    });
    const id = editingId;
    editModal.hide();
    render();
    document.getElementById(`entry-${id}`)?.classList.add('is-highlight');
    showToast(`Updated <strong>@${escapeHtml(username)}</strong>’s order.`);
  });

  const moveModal = new bootstrap.Modal(document.getElementById('moveModal'));
  document.getElementById('confirmMove').addEventListener('click', () => {
    if (!editingId) return;
    const entry = SparkzStore.getEntry(editingId);
    const target = document.getElementById('moveTarget').value;
    if (!target || target === entry.orderCode) { moveModal.hide(); return; }
    const ok = SparkzStore.moveEntry(editingId, target);
    moveModal.hide();
    if (!ok) return;
    collapsed.delete(target);
    render();
    document.getElementById(`entry-${editingId}`)?.classList.add('is-highlight');
    showToast(`Moved <strong>@${escapeHtml(entry.username)}</strong> to <strong>${escapeHtml(target)}</strong>.`);
  });

  /* ---------- Delete ---------- */
  const deleteModal = new bootstrap.Modal(document.getElementById('deleteModal'));
  let deletingId = null;
  function openDelete(id) {
    const entry = SparkzStore.getEntry(id);
    if (!entry) return;
    deletingId = id;
    document.getElementById('deleteModalText').innerHTML =
      `This removes <strong>@${escapeHtml(entry.username)}</strong>’s order (${formatPeso(SparkzStore.entryTotalWithFee(entry))}) from parcel <strong>${escapeHtml(entry.orderCode)}</strong>.`;
    deleteModal.show();
  }
  document.getElementById('confirmDelete').addEventListener('click', () => {
    const entry = SparkzStore.getEntry(deletingId);
    SparkzStore.deleteEntry(deletingId);
    deleteModal.hide();
    render();
    Sparkz.renderShell();
    if (entry) showToast(`Deleted <strong>@${escapeHtml(entry.username)}</strong>’s order from ${escapeHtml(entry.orderCode)}.`, { variant: 'info' });
  });

  /* Copy the order confirmation for one buyer entry to the clipboard. */
  function copyOc(id) {
    const entry = SparkzStore.getEntry(id);
    if (!entry) return;
    const settings = SparkzStore.getSettings() || {};
    const template = settings.confirmationTemplate || SparkzStore.DEFAULT_TEMPLATE;
    const batch = entry.orderCode ? SparkzStore.getBatch(entry.orderCode) : null;
    const postLink = entry.postLink ?? (batch ? batch.postLink : '');
    const dop = entry.dop ?? (batch ? batch.dop : '');
    const missing = [];
    if (template.includes('{post_link}') && !postLink) missing.push('post link');
    if (template.includes('{dop}') && !dop) missing.push('DoP');
    const message = renderConfirmation(entry);
    copyText(message).then(
      () => {
        showToast(`Order confirmation for <strong>@${escapeHtml(entry.username)}</strong> copied.`);
        if (missing.length) {
          showToast(`Copied, but ${escapeHtml(entry.orderCode)} has no ${missing.join(' / ')} set.`, { variant: 'warning' });
        }
      },
      () => showToast(`Failed to copy order confirmation for <strong>@${escapeHtml(entry.username)}</strong>.`, { variant: 'danger' }),
    );
  }

  /* Clipboard write with a hidden-textarea fallback for pages without
     navigator.clipboard (e.g. file://). */
  function copyText(text) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    textarea.remove();
    return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'));
  }

  el.list.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const toggle = button.closest('.dropdown')?.querySelector('[data-bs-toggle="dropdown"]');
    if (toggle) bootstrap.Dropdown.getInstance(toggle)?.hide();
    if (button.dataset.action === 'edit') openEdit(button.dataset.id);
    if (button.dataset.action === 'delete') openDelete(button.dataset.id);
    if (button.dataset.action === 'copy-oc') copyOc(button.dataset.id);
  });

  populateFilters();
  render();
});
