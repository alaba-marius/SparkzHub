import * as assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Loads public/js/isf-calc.js as an ESM module regardless of the root
// package.json's "type": "commonjs" (a .js import would otherwise resolve to
// CommonJS and fail on the top-level `export`).
const modulePath = new URL('../public/js/isf-calc.js', import.meta.url);
const source = readFileSync(fileURLToPath(modulePath), 'utf8');
const { computeIsfView: workerCompute } = await import('data:text/javascript,' + encodeURIComponent(source));

// data.js path: computeIsfSheet delegates to window.SparkzIsfCalc.computeIsfView
// (set by the module's UMD shim) with state.settings.isfTypes || [].
const viaDataJs = (sheet, entries, settings) =>
  globalThis.SparkzIsfCalc.computeIsfView(sheet, entries, (settings && settings.isfTypes) || []);

const settings = { isfTypes: [
  { id: 'PC', label: 'PC' },
  { id: 'AIR', label: 'Air' },
]};

const sheet = {
  id: 's1', title: 'Test sheet', dop: '2026-11-19',
  parcelCodes: ['KR2-001', 'KR2-002'],
  rates: { PC: 20, AIR: 50 },
  rows: {
    alice: { status: 'Pending', remarks: '', qtyOverrides: {} },
    bob: { status: 'Pending', remarks: 'rush', qtyOverrides: { PC: 5 } },
  },
};

const entries = [
  // alice: 3 PC + 2 AIR in KR2-001
  { orderCode: 'KR2-001', username: 'alice', paymentStatus: 'Paid', items: [
    { name: 'Item 1', isfType: 'PC', qty: 2 },
    { name: 'Item 2', isfType: 'PC', qty: 1 },
    { name: 'Item 3', isfType: 'AIR', qty: 2 },
  ]},
  // bob: 1 PC in KR2-001, overridden to 5 on the sheet
  { orderCode: 'KR2-001', username: 'Bob', paymentStatus: 'Pending', items: [
    { name: 'Item 4', isfType: 'PC', qty: 1 },
  ]},
  // cancelled entry must be excluded
  { orderCode: 'KR2-001', username: 'carol', paymentStatus: 'Cancelled', items: [
    { name: 'Item 5', isfType: 'PC', qty: 9 },
  ]},
  // entry in a parcel not on the sheet must be excluded
  { orderCode: 'KR9-999', username: 'dave', paymentStatus: 'Pending', items: [
    { name: 'Item 6', isfType: 'PC', qty: 4 },
  ]},
];

const viewDataJs = viaDataJs(sheet, entries, settings);
const viewWorker = workerCompute(sheet, entries, settings.isfTypes);

assert.deepStrictEqual(
  JSON.parse(JSON.stringify(viewDataJs)),
  JSON.parse(JSON.stringify(viewWorker)),
  'data.js delegation and worker import compute identical views',
);

const alice = viewWorker.rows.find((r) => r.key === 'alice');
assert.ok(alice, 'alice row present');
assert.equal(alice.username, 'alice');
assert.equal(alice.rates.find((r) => r.type === 'PC').qty, 3);
assert.equal(alice.rates.find((r) => r.type === 'PC').boxTotal, 60);
assert.equal(alice.rates.find((r) => r.type === 'AIR').qty, 2);
assert.equal(alice.rates.find((r) => r.type === 'AIR').boxTotal, 100);
assert.equal(alice.total, 160);

const bob = viewWorker.rows.find((r) => r.key === 'bob');
assert.ok(bob, 'bob row present');
assert.equal(bob.rates.find((r) => r.type === 'PC').qty, 5); // override wins
assert.equal(bob.rates.find((r) => r.type === 'PC').boxTotal, 100);
assert.equal(bob.total, 100);
assert.equal(bob.remarks, 'rush');

// cancelled + off-sheet entries excluded
assert.equal(viewWorker.rows.length, 2);

assert.equal(viewWorker.totals.grandTotal, 260);
assert.equal(viewWorker.totals.paidTotal, 0);
assert.equal(viewWorker.totals.buyerCount, 2);
assert.equal(viewWorker.totals.byType.PC.qty, 8);
assert.equal(viewWorker.totals.byType.PC.boxTotal, 160);
assert.equal(viewWorker.totals.byType.AIR.qty, 2);
assert.equal(viewWorker.totals.byType.AIR.boxTotal, 100);

// type without a rate -> boxTotal null (TBA in the UI), qty still summed
const sheetNoRate = { ...sheet, rates: {} };
const viewNoRate = workerCompute(sheetNoRate, entries, settings.isfTypes);
assert.equal(viewNoRate.rows.find((r) => r.key === 'alice').rates.find((r) => r.type === 'PC').boxTotal, null);
assert.equal(viewNoRate.totals.missingRates.length, 2);
assert.equal(viewNoRate.totals.byType.PC.qty, 8);
assert.equal(viewNoRate.totals.missingRates.map((m) => m.label).sort().join(','), 'Air,PC');

console.log('tests/isf-calc.mjs: all assertions passed');
