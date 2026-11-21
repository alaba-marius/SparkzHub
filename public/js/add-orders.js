/* Sparkz Hub — Add Orders page */
document.addEventListener('DOMContentLoaded', async () => {
  const { formatPeso, escapeHtml, paymentBadge, fillSelect, showToast, ProductEditor, formatDate } = Sparkz;

  const form = document.getElementById('orderForm');
  const username = document.getElementById('username');
  const paymentStatus = document.getElementById('paymentStatus');
  const remarks = document.getElementById('remarks');
  const parcelStatusSelect = document.getElementById('parcelStatusSelect');
  const batchSelect = document.getElementById('batchSelect');
  const parcelDop = document.getElementById('parcelDop');
  const parcelLink = document.getElementById('parcelLink');
  const parcelDescription = document.getElementById('parcelDescription');
  const parcelFee = document.getElementById('parcelFee');
  const deleteParcelBtn = document.getElementById('deleteParcelBtn');
  const descCounter = document.getElementById('descCounter');
  const orderTotal = document.getElementById('orderTotal');
  const orderMeta = document.getElementById('orderMeta');
  const noParcelState = document.getElementById('noParcelState');

  const banner = document.getElementById('addOrdersBanner');
  const skeleton = document.getElementById('addOrdersSkeleton');
  const errorEl = document.getElementById('addOrdersError');
  const retryBtn = document.getElementById('addOrdersRetry');

  const SKELETON = `<div class="sk-card" style="min-height:420px;">
  <div style="display:flex;align-items:flex-start;gap:0.5rem;padding:0.75rem 1rem;">
    <div class="sk" style="width:56px;height:56px;border-radius:8px;"></div>
    <div style="flex:1;min-width:0;">
      <div class="sk" style="width:60px;height:16px;"></div>
      <div class="sk" style="width:150px;height:14px;margin-top:0.25rem;"></div>
      <div class="sk" style="width:200px;height:12px;margin-top:0.2rem;"></div>
    </div>
    <div class="sk" style="width:150px;height:36px;border-radius:6px;"></div>
  </div>
  <div style="height:1px;background:var(--sz-border);margin:0.75rem 1rem;"></div>
  <div style="padding:0 1rem;">
    <div style="display:flex;gap:0.5rem;margin-bottom:0.5rem;">
      <div class="sk" style="flex:1;height:46px;border-radius:12px;"></div>
      <div class="sk" style="flex:1;height:46px;border-radius:12px;"></div>
      <div class="sk" style="width:150px;height:46px;border-radius:12px;"></div>
    </div>
    <div style="display:flex;gap:0.5rem;">
      <div class="sk" style="flex:1;height:46px;border-radius:12px;"></div>
      <div class="sk" style="flex:1;height:46px;border-radius:12px;"></div>
      <div class="sk" style="width:150px;height:46px;border-radius:12px;"></div>
    </div>
  </div>
</div>`;

  const skel = Sparkz.skeletonLoader({
    container: skeleton,
    skeleton: SKELETON,
    onReady() {
      banner.classList.remove('d-none');
      banner.setAttribute('aria-busy', 'false');
    },
    onError() {
      errorEl.classList.remove('d-none');
      banner.setAttribute('aria-busy', 'false');
    },
  });
  skel.start();

  form.querySelectorAll('input, select, textarea, button').forEach((control) => {
    control.disabled = true;
  });
  if (noParcelState) noParcelState.classList.add('d-none');

  let readyOk = false;
  try {
    await SparkzStore.ready;
    readyOk = true;
  } catch {
    // load failed
  }

  let itemCount = 1;
  const editor = new ProductEditor(document.getElementById('products'), {
    duplicate: true,
    onChange: (total, count) => {
      itemCount = count;
      orderTotal.textContent = formatPeso(total);
      updateMeta();
    },
  });

  function updateMeta() {
    const code = SparkzStore.getCurrentBatch();
    orderMeta.textContent = `${itemCount} ${itemCount === 1 ? 'item' : 'items'} · ${code ? `to parcel ${code}` : '—'}`;
  }

  function renderBatch() {
    const code = SparkzStore.getCurrentBatch();
    const hasParcel = !!code;
    /* The parcel picker excludes archived parcels. */
    const batches = SparkzStore.getActiveBatches();
    const entries = SparkzStore.getEntries().filter((e) => e.orderCode === code);

    document.getElementById('currentCode').textContent = code || '—';
    document.getElementById('currentCodeMeta').textContent = hasParcel
      ? `${entries.length} buyer ${entries.length === 1 ? 'entry' : 'entries'} so far`
      : 'Create your first parcel to start saving orders.';
    fillSelect(batchSelect, [...batches].reverse().map((b) => b.code), { selected: code });

    const batch = code ? SparkzStore.getBatch(code) : null;
    const dop = batch ? batch.dop : '';
    const postLink = batch ? batch.postLink : '';
    const description = batch ? batch.description : '';
    parcelDop.disabled = !hasParcel;
    parcelDop.value = dop;
    parcelLink.disabled = !hasParcel;
    parcelLink.value = postLink;
    parcelDescription.disabled = !hasParcel;
    parcelDescription.value = description;
    const fee = batch ? batch.fee : 0;
    parcelFee.disabled = !hasParcel;
    parcelFee.value = fee > 0 ? fee.toFixed(2) : '';
    deleteParcelBtn.disabled = !hasParcel;
    descCounter.textContent = `${description.length} / 1000`;
    parcelStatusSelect.disabled = !hasParcel;
    parcelStatusSelect.value = batch ? batch.parcelStatus || 'Secured' : 'Secured';

    document.getElementById('inParcelCount').textContent = entries.length;
    document.getElementById('parcelBuyers').innerHTML = entries.length
      ? [...entries].reverse().map((e) => `
          <div class="mini-buyer">
            <div class="min-w-0">
              <div class="mini-buyer-name">@${escapeHtml(e.username)}</div>
              <div class="mini-buyer-sub">${e.items.length} ${e.items.length === 1 ? 'product' : 'products'} · ${paymentBadge(e.paymentStatus)}</div>
            </div>
            <span class="mini-buyer-total">${formatPeso(SparkzStore.entryTotalWithFee(e))}</span>
          </div>`).join('')
      : `<p class="small text-muted py-3 mb-0 text-center">${hasParcel ? 'No buyers yet — the first saved order will appear here.' : 'No parcel yet — create one above to start saving orders.'}</p>`;

    const total = entries.filter((e) => e.paymentStatus !== 'Cancelled').reduce((s, e) => s + SparkzStore.entryTotalWithFee(e), 0);
    document.getElementById('parcelTotal').textContent = formatPeso(total);
    updateMeta();
    Sparkz.renderShell();

    form.querySelectorAll('input, select, textarea, button').forEach((control) => {
      control.disabled = !hasParcel;
    });
    if (noParcelState) noParcelState.classList.toggle('d-none', hasParcel);
  }

  function resetForm() {
    form.reset();
    form.classList.remove('was-validated');
    paymentStatus.value = 'Pending';
    editor.setItems([]);
  }

  let initialized = false;
  function initWithData() {
    if (initialized) return;
    initialized = true;
    const requested = new URLSearchParams(window.location.search).get('batch');
    if (requested && !SparkzStore.isArchived(requested)) SparkzStore.setCurrentBatch(requested);
    /* Never leave the current parcel on an archived one: fall back to the
       newest active parcel, or clear the selection (empty state) if none. */
    let current = SparkzStore.getCurrentBatch();
    if (!current || SparkzStore.isArchived(current)) {
      const active = SparkzStore.getActiveBatches();
      SparkzStore.setCurrentBatch(active.length ? active[active.length - 1].code : null);
    }
    fillSelect(paymentStatus, SparkzStore.PAYMENT_STATUSES, { selected: 'Pending' });
    fillSelect(parcelStatusSelect, SparkzStore.PARCEL_STATUSES);
    editor.setItems([]);
    renderPrefixSelect();
    renderBatch();
  }

  document.getElementById('addItemBtn').addEventListener('click', () => editor.add());

  const prefixSelect = document.getElementById('newBatchPrefix');
  const nextCodeText = document.getElementById('nextCodeText');
  const newBatchBanner = document.getElementById('newBatchBanner');
  const newBatchBannerCode = document.getElementById('newBatchBannerCode');

  function renderPrefixSelect() {
    fillSelect(
      prefixSelect,
      SparkzStore.getPrefixes().map((p) => ({ value: p.prefix, label: p.prefix })),
      { selected: SparkzStore.getDefaultPrefix() },
    );
    updateNextCodePreview();
  }

  function updateNextCodePreview() {
    nextCodeText.textContent = SparkzStore.previewCode(prefixSelect.value) || '—';
  }

  function showNewBatchBanner(code) {
    newBatchBannerCode.textContent = code;
    newBatchBanner.classList.remove('d-none');
  }

  function hideNewBatchBanner() {
    newBatchBanner.classList.add('d-none');
  }

  document.getElementById('newBatchBtn').addEventListener('click', () => {
    const code = SparkzStore.createBatch(prefixSelect.value);
    if (!code) return showToast('Prefix not found.', { variant: 'danger' });
    renderBatch();
    updateNextCodePreview();
    showNewBatchBanner(code);
    showToast(`Created new Order Code <strong>${escapeHtml(code)}</strong>.`);
  });

  batchSelect.addEventListener('change', () => {
    hideNewBatchBanner();
    SparkzStore.setCurrentBatch(batchSelect.value);
    renderBatch();
    showToast(`Now adding orders to <strong>${escapeHtml(batchSelect.value)}</strong>.`, { variant: 'info' });
  });

  parcelDop.addEventListener('change', (event) => {
    const code = SparkzStore.getCurrentBatch();
    if (!code) return;
    if (!SparkzStore.setBatchDop(code, event.target.value)) return;
    if (event.target.value) {
      showToast(`DoP for ${escapeHtml(code)} set to ${formatDate(event.target.value)}.`);
    } else {
      showToast(`DoP cleared for ${escapeHtml(code)}.`);
    }
  });

  parcelStatusSelect.addEventListener('change', (event) => {
    const code = SparkzStore.getCurrentBatch();
    if (!code) return;
    if (!SparkzStore.setBatchParcelStatus(code, event.target.value)) {
      parcelStatusSelect.classList.add('is-invalid');
      showToast(`Invalid parcel status for ${escapeHtml(code)}.`, { variant: 'danger' });
      return;
    }
    parcelStatusSelect.classList.remove('is-invalid');
    showToast(`${escapeHtml(code)} marked ${escapeHtml(event.target.value)}.`);
  });

  parcelLink.addEventListener('input', () => {
    parcelLink.classList.remove('is-invalid');
  });

  parcelLink.addEventListener('change', (event) => {
    const code = SparkzStore.getCurrentBatch();
    if (!code) return;
    const value = event.target.value.trim();
    event.target.value = value;
    if (!SparkzStore.setBatchPostLink(code, value)) {
      parcelLink.classList.add('is-invalid');
      showToast(`Invalid Discord post link for ${escapeHtml(code)}.`, { variant: 'danger' });
      return;
    }
    parcelLink.classList.remove('is-invalid');
    if (value) {
      showToast(`Post link saved for ${escapeHtml(code)}.`);
    } else {
      showToast(`Post link cleared for ${escapeHtml(code)}.`);
    }
  });

  parcelDescription.addEventListener('input', (event) => {
    parcelDescription.classList.remove('is-invalid');
    descCounter.textContent = `${event.target.value.length} / 1000`;
  });

  parcelDescription.addEventListener('change', (event) => {
    const code = SparkzStore.getCurrentBatch();
    if (!code) return;
    const value = event.target.value.trim();
    event.target.value = value;
    if (!SparkzStore.setBatchDescription(code, value)) {
      parcelDescription.classList.add('is-invalid');
      showToast(`Invalid description for ${escapeHtml(code)}.`, { variant: 'danger' });
      return;
    }
    parcelDescription.classList.remove('is-invalid');
    descCounter.textContent = `${value.length} / 1000`;
    if (value) {
      showToast(`Description saved for ${escapeHtml(code)}.`);
    } else {
      showToast(`Description cleared for ${escapeHtml(code)}.`);
    }
  });

  parcelFee.addEventListener('input', () => {
    parcelFee.classList.remove('is-invalid');
  });

  parcelFee.addEventListener('change', (event) => {
    const code = SparkzStore.getCurrentBatch();
    if (!code) return;
    const value = event.target.value.trim();
    event.target.value = value;
    if (!SparkzStore.setBatchFee(code, value)) {
      parcelFee.classList.add('is-invalid');
      showToast(`Invalid fee for ${escapeHtml(code)}.`, { variant: 'danger' });
      return;
    }
    parcelFee.classList.remove('is-invalid');
    if (value) {
      showToast(`Fee of ${formatPeso(Number(value))} saved for ${escapeHtml(code)}.`);
    } else {
      showToast(`Fee cleared for ${escapeHtml(code)}.`);
    }
    renderBatch();
  });

  deleteParcelBtn.addEventListener('click', () => {
    const code = SparkzStore.getCurrentBatch();
    if (!code) return;
    const entries = SparkzStore.getEntries().filter((e) => e.orderCode === code);
    const entryCount = entries.length;
    const total = entries.filter((e) => e.paymentStatus !== 'Cancelled').reduce((s, e) => s + SparkzStore.entryTotal(e), 0);
    Sparkz.showConfirm({
      title: `Delete ${escapeHtml(code)}?`,
      body: entryCount
        ? `This permanently removes the Order Code and its <strong>${entryCount}</strong> order${entryCount === 1 ? '' : 's'} (<strong>${formatPeso(total)}</strong> total). This can't be undone from the app — download a backup first if unsure.`
        : 'This Order Code has no orders.',
      label: 'Delete Order Code',
      onConfirm: () => {
        const result = SparkzStore.deleteBatch(code);
        if (!result.ok) {
          if (result.reason === 'on_isf_sheet') {
            const sheet = SparkzStore.getIsfSheets().find((s) => (s.parcelCodes || []).includes(code));
            showToast(`${escapeHtml(code)} is on the ISF sheet "${escapeHtml(sheet ? sheet.title : '')}". Remove it from that sheet first.`, { variant: 'danger' });
          }
          return;
        }
        fetch('/api/photos/' + encodeURIComponent(code), { method: 'DELETE', credentials: 'same-origin' }).catch(() => {});
        renderBatch();
        showToast(`Deleted ${escapeHtml(code)}.`);
      },
    });
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.checkValidity()) {
      form.classList.add('was-validated');
      form.querySelector(':invalid')?.focus();
      showToast('Please fill in the required fields.', { variant: 'danger' });
      return;
    }

    const orderCode = SparkzStore.getCurrentBatch();
    const name = username.value.trim().replace(/^@+/, '');
    const entry = SparkzStore.addEntry({
      orderCode,
      username: name,
      items: editor.getItems(),
      paymentStatus: paymentStatus.value,
      remarks: remarks.value.trim(),
    });

    showToast(
      `Saved <strong>@${escapeHtml(name)}</strong>’s order (${formatPeso(SparkzStore.entryTotalWithFee(entry))}) to ${escapeHtml(orderCode)}.`,
      { actionHref: `index.html?highlight=${encodeURIComponent(entry.id)}`, actionLabel: 'View in Masterlist →' },
    );
    hideNewBatchBanner();
    resetForm();
    renderBatch();
    username.focus();
  });

  retryBtn.addEventListener('click', () => {
    errorEl.classList.add('d-none');
    banner.setAttribute('aria-busy', 'true');
    form.querySelectorAll('input, select, textarea, button').forEach((control) => {
      control.disabled = true;
    });
    if (noParcelState) noParcelState.classList.add('d-none');
    const r = Sparkz.skeletonLoader({
      container: skeleton,
      skeleton: SKELETON,
      onReady() {
        banner.classList.remove('d-none');
        banner.setAttribute('aria-busy', 'false');
        initWithData();
      },
      onError() {
        errorEl.classList.remove('d-none');
        banner.setAttribute('aria-busy', 'false');
      },
    });
    r.start();
    SparkzStore.reload().then(() => r.ready()).catch(() => r.fail());
  });

  if (readyOk) {
    try {
      initWithData();
      skel.ready();
    } catch (err) {
      console.error('initWithData failed:', err);
      skel.fail();
    }
  } else {
    skel.fail();
  }
});
