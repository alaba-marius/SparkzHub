/* Sparkz Hub — ISF page.
 *
 * Placeholder layout (Phase 1): lists buyers grouped by Order Code with
 * unconfigured ISF chips, so the page is ready once ISF rates are set in
 * Settings → ISF Rates. No ISF calculation or confirmation generation yet.
 */
document.addEventListener('DOMContentLoaded', () => {
  const { formatPeso, escapeHtml, parcelBadge, fillSelect } = Sparkz;
  const select = document.getElementById('isfBatch');

  function populateBatches() {
    const codes = SparkzStore.getBatches().map((b) => b.code).reverse(); // newest first
    const keep = select.value;
    fillSelect(select, [
      { value: '', label: 'All Order Codes' },
      ...codes.map((c) => ({ value: c, label: c })),
    ], { selected: keep });
  }

  function render() {
    const code = select.value;
    const entries = SparkzStore.getEntries()
      .filter((e) => e.paymentStatus !== 'Cancelled')
      .filter((e) => !code || e.orderCode === code);

    const batches = SparkzStore.getBatches();
    const items = entries.reduce((s, e) => s + SparkzStore.itemCount(e), 0);

    document.getElementById('statParcels').textContent = code ? 1 : batches.length;
    document.getElementById('statParcelsNote').textContent = code ? code : 'Across all Order Codes';
    document.getElementById('statBuyers').textContent = entries.length;
    document.getElementById('statBuyersNote').textContent = `${items} item${items === 1 ? '' : 's'} in total`;
    document.getElementById('statTotalIsf').textContent = '₱ —';
    document.getElementById('statCollectedIsf').textContent = '₱ —';
    document.getElementById('breakdownCode').textContent = code || 'All Order Codes';
    document.getElementById('footItems').textContent = items;
    document.getElementById('footValue').textContent = '₱ —';
    document.getElementById('footPaid').textContent = `0 of ${entries.length} paid`;

    const rows = entries.map((e) => `
      <tr>
        <th scope="row" class="fw-semibold">
          <span class="d-inline-flex align-items-center gap-2">
            <span class="avatar" aria-hidden="true">${escapeHtml(e.username.charAt(0).toUpperCase())}</span>
            @${escapeHtml(e.username)}
          </span>
        </th>
        <td class="text-end">${SparkzStore.itemCount(e)}</td>
        <td class="text-end fw-semibold">${formatPeso(SparkzStore.entryTotal(e))}</td>
        <td class="font-monospace">${escapeHtml(e.orderCode)}</td>
        <td>${parcelBadge(e.parcelStatus)}</td>
        <td class="text-end"><span class="badge-dashed">Not set</span></td>
        <td class="text-end"><span class="badge-dashed">Not tracked yet</span></td>
      </tr>`);
    const tbody = document.getElementById('isfRows');
    tbody.innerHTML = rows.length ? rows.join('')
      : '<tr><td colspan="7" class="text-center text-muted py-4">No buyers in this Order Code.</td></tr>';
  }

  populateBatches();
  select.addEventListener('change', render);
  render();
});
