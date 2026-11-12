/* Sparkz Hub — Add Orders page */
document.addEventListener('DOMContentLoaded', () => {
  const { formatPeso, escapeHtml, paymentBadge, fillSelect, showToast, ProductEditor } = Sparkz;

  const form = document.getElementById('orderForm');
  const username = document.getElementById('username');
  const paymentStatus = document.getElementById('paymentStatus');
  const parcelStatus = document.getElementById('parcelStatus');
  const remarks = document.getElementById('remarks');
  const batchSelect = document.getElementById('batchSelect');
  const orderTotal = document.getElementById('orderTotal');
  const orderMeta = document.getElementById('orderMeta');

  const requested = new URLSearchParams(window.location.search).get('batch');
  if (requested) SparkzStore.setCurrentBatch(requested);

  let itemCount = 1;
  const editor = new ProductEditor(document.getElementById('products'), {
    onChange: (total, count) => {
      itemCount = count;
      orderTotal.textContent = formatPeso(total);
      updateMeta();
    },
  });

  function updateMeta() {
    orderMeta.textContent = `${itemCount} ${itemCount === 1 ? 'item' : 'items'} · to parcel ${SparkzStore.getCurrentBatch()}`;
  }

  function renderBatch() {
    const code = SparkzStore.getCurrentBatch();
    const batches = SparkzStore.getBatches();
    const entries = SparkzStore.getEntries().filter((e) => e.orderCode === code);

    document.getElementById('currentCode').textContent = code;
    document.getElementById('noteCode').textContent = code;
    document.getElementById('currentCodeMeta').textContent =
      `${entries.length} buyer ${entries.length === 1 ? 'entry' : 'entries'} so far`;
    fillSelect(batchSelect, [...batches].reverse().map((b) => b.code), { selected: code });

    document.getElementById('inParcelCount').textContent = entries.length;
    document.getElementById('parcelBuyers').innerHTML = entries.length
      ? [...entries].reverse().map((e) => `
          <div class="mini-buyer">
            <span class="avatar" aria-hidden="true">${escapeHtml(e.username.charAt(0).toUpperCase())}</span>
            <div class="min-w-0">
              <div class="mini-buyer-name">@${escapeHtml(e.username)}</div>
              <div class="mini-buyer-sub">${e.items.length} ${e.items.length === 1 ? 'product' : 'products'} · ${paymentBadge(e.paymentStatus)}</div>
            </div>
            <span class="mini-buyer-total">${formatPeso(SparkzStore.entryTotal(e))}</span>
          </div>`).join('')
      : '<p class="small text-muted py-3 mb-0 text-center">No buyers yet — the first saved order will appear here.</p>';

    const total = entries.filter((e) => e.paymentStatus !== 'Cancelled').reduce((s, e) => s + SparkzStore.entryTotal(e), 0);
    document.getElementById('parcelTotal').textContent = formatPeso(total);
    updateMeta();
    Sparkz.renderShell();
  }

  function resetForm() {
    form.reset();
    form.classList.remove('was-validated');
    paymentStatus.value = 'Pending';
    parcelStatus.value = 'Secured';
    editor.setItems([]);
  }

  fillSelect(paymentStatus, SparkzStore.PAYMENT_STATUSES, { selected: 'Pending' });
  fillSelect(parcelStatus, SparkzStore.PARCEL_STATUSES, { selected: 'Secured' });
  editor.setItems([]);
  renderBatch();

  document.getElementById('addItemBtn').addEventListener('click', () => editor.add());

  batchSelect.addEventListener('change', () => {
    SparkzStore.setCurrentBatch(batchSelect.value);
    renderBatch();
    showToast(`Now adding orders to <strong>${escapeHtml(batchSelect.value)}</strong>.`, { variant: 'info' });
  });

  const newBatchModal = new bootstrap.Modal(document.getElementById('newBatchModal'));
  document.getElementById('newBatchBtn').addEventListener('click', () => {
    document.getElementById('nextCodePreview').textContent = SparkzStore.nextOrderCode();
    newBatchModal.show();
  });
  document.getElementById('confirmNewBatch').addEventListener('click', () => {
    const code = SparkzStore.createBatch();
    newBatchModal.hide();
    renderBatch();
    showToast(`New parcel <strong>${escapeHtml(code)}</strong> created. New orders will be saved here.`);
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
      parcelStatus: parcelStatus.value,
      remarks: remarks.value.trim(),
    });

    showToast(
      `Saved <strong>@${escapeHtml(name)}</strong>’s order (${formatPeso(SparkzStore.entryTotal(entry))}) to ${escapeHtml(orderCode)}.`,
      { actionHref: `index.html?highlight=${encodeURIComponent(entry.id)}`, actionLabel: 'View in Masterlist →' },
    );
    resetForm();
    renderBatch();
    username.focus();
  });
});
