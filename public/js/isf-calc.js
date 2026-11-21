/* Sparkz Hub — pure ISF sheet calculation shared by the app (public/js/data.js)
   and the worker (src/worker.js). No DOM, no storage, no network.

   computeIsfView(sheet, entries, isfTypes) mirrors the app's computeIsfSheet
   exactly: one row per buyer, qty + total per ISF type actually used in the
   sheet's parcels, honoring per-row qty overrides, plus totals. */
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

const normalizeUsername = (username) =>
  String(username ?? '').trim().replace(/^@+/, '').toLowerCase();

const computeIsfView = (sheet, entries, isfTypes) => {
  const types = (isfTypes || []).filter((type) =>
    entries.some(
      (e) =>
        e.paymentStatus !== 'Cancelled' &&
        sheet && sheet.parcelCodes && sheet.parcelCodes.includes(e.orderCode) &&
        e.items.some((i) => i.isfType === type.id),
    ),
  );
  const rates = (sheet && sheet.rates) || {};

  const byUser = new Map();
  entries.forEach((e) => {
    if (e.paymentStatus === 'Cancelled') return;
    if (!sheet || !(sheet.parcelCodes || []).includes(e.orderCode)) return;
    const key = normalizeUsername(e.username);
    let group = byUser.get(key);
    if (!group) {
      group = { username: e.username, entries: [] };
      byUser.set(key, group);
    }
    group.entries.push(e);
  });

  const rows = [];
  const byType = {};
  types.forEach((type) => { byType[type.id] = { qty: 0, boxTotal: 0 }; });

  let grandTotal = 0;
  let paidTotal = 0;

  byUser.forEach((group, key) => {
    const persisted = (sheet && sheet.rows && sheet.rows[key]) || {};
    const overrides = persisted.qtyOverrides || {};
    const rateRows = [];
    let rateSubtotal = 0;

    types.forEach((type) => {
      const rateValue = rates[type.id];
      const hasRate = typeof rateValue === 'number';
      let qty = 0;
      let overridden = false;

      if (Object.prototype.hasOwnProperty.call(overrides, type.id)) {
        const v = Number(overrides[type.id]);
        if (Number.isFinite(v) && v >= 0) {
          qty = v;
          overridden = true;
        }
      }
      if (!overridden) {
        qty = group.entries.reduce(
          (sum, e) =>
            sum +
            e.items
              .filter((i) => i.isfType === type.id)
              .reduce((s, i) => s + (Number(i.qty || 0)), 0),
          0,
        );
      }

      const boxTotal = hasRate ? round2(qty * Number(rateValue)) : null;
      if (boxTotal !== null) {
        rateSubtotal += boxTotal;
        byType[type.id].boxTotal += boxTotal;
      }
      byType[type.id].qty += qty;

      rateRows.push({ type: type.id, label: type.label, qty, boxTotal, overridden });
    });

    const remarks = String(persisted.remarks || '');
    const status = persisted.status || 'Pending';
    const total = round2(rateSubtotal);

    grandTotal += total;
    if (status === 'Paid') paidTotal += total;

    rows.push({
      key,
      username: group.username,
      rates: rateRows,
      remarks,
      status,
      rateSubtotal: round2(rateSubtotal),
      total,
    });
  });

  rows.sort((a, b) => a.username.toLowerCase().localeCompare(b.username.toLowerCase(), undefined, { sensitivity: 'base' }));

  const missingRates = types
    .filter((type) => byType[type.id].qty > 0 && typeof rates[type.id] !== 'number')
    .map((type) => ({ label: type.label, qty: Math.round(byType[type.id].qty) }));

  Object.values(byType).forEach((t) => {
    t.qty = Math.round(t.qty);
    t.boxTotal = round2(t.boxTotal);
  });

  return {
    types,
    rows,
    totals: {
      byType,
      grandTotal: round2(grandTotal),
      paidTotal: round2(paidTotal),
      outstanding: round2(grandTotal - paidTotal),
      buyerCount: rows.length,
      missingRates,
    },
  };
};

/* Named ESM export for bundlers/workers. As a plain <script type="module">
   it also sets window.SparkzIsfCalc so classic-script pages (via data.js)
   can use it; in Node it is module.exports. */
export { computeIsfView };

(function () {
  if (typeof module === 'object' && module && module.exports) {
    module.exports = { computeIsfView };
    return;
  }
  const globalObject = typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : {};
  if (!globalObject.SparkzIsfCalc) globalObject.SparkzIsfCalc = { computeIsfView };
})();
