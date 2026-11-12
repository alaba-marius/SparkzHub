/* Sparkz Hub — ISF page (placeholder: no ISF calculations yet) */
document.addEventListener('DOMContentLoaded', () => {
  const { formatPeso, escapeHtml, fillSelect } = Sparkz;
  const select = document.getElementById('isfBatch');

  const codes = SparkzStore.getBatches().map((b) => b.code).reverse();
  fillSelect(select, codes, { selected: SparkzStore.getCurrentBatch() });

  function render() {
    const code = select.value;
    const entries = SparkzStore.getEntries().filter((e) => e.orderCode === code && e.paymentStatus !== 'Cancelled');
    const value = entries.reduce((s, e) => s + SparkzStore.entryTotal(e), 0);
    const items = entries.reduce((s, e) => s + SparkzStore.itemCount(e), 0);

    document.getElementById('statBuyers').textContent = entries.length;
    document.getElementById('statValue').textContent = formatPeso(value);
    document.getElementById('breakdownCode').textContent = code;
    document.getElementById('footItems').textContent = items;
    document.getElementById('footValue').textContent = formatPeso(value);

    document.getElementById('isfRows').innerHTML = entries.length
      ? entries.map((e) => `
          <tr>
            <th scope="row" class="fw-semibold">
              <span class="d-inline-flex align-items-center gap-2">
                <span class="avatar" aria-hidden="true">${escapeHtml(e.username.charAt(0).toUpperCase())}</span>@${escapeHtml(e.username)}
              </span>
            </th>
            <td class="text-end">${SparkzStore.itemCount(e)}</td>
            <td class="text-end fw-semibold">${formatPeso(SparkzStore.entryTotal(e))}</td>
            <td class="text-end placeholder-value">Pending rate</td>
            <td><span class="status-badge status-neutral"><span class="dot" aria-hidden="true"></span>Not tracked</span></td>
          </tr>`).join('')
      : '<tr><td colspan="5" class="text-center text-muted py-4">No active buyer entries in this parcel.</td></tr>';
  }

  select.addEventListener('change', render);
  render();
});
