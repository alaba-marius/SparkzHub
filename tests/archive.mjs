import * as assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';

// Loads public/js/data.js as a script in Node. data.js only touches browser
// globals (document, localStorage, fetch) inside methods, never at module
// top-level, so stubbing them here is enough to evaluate the source safely.
const modulePath = new URL('../public/js/data.js', import.meta.url);
const source = readFileSync(fileURLToPath(modulePath), 'utf8');

globalThis.window = globalThis;
globalThis.document = {
  body: { textContent: '', appendChild: () => {} },
  hidden: false,
  querySelector: () => null,
  addEventListener: () => {},
  removeEventListener: () => {},
  createElement: () => ({ classList: { add: () => {}, remove: () => {} } }),
};
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};
globalThis.fetch = async () => new Response(null, { status: 503 });
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.dispatchEvent = () => true;

// isf-calc.js must be loaded before data.js: computeIsfSheet (used by
// isSheetFullyPaid) delegates to window.SparkzIsfCalc, which isf-calc.js
// installs. Load it the same way tests/isf-calc.mjs does.
const calcPath = new URL('../public/js/isf-calc.js', import.meta.url);
const calcSource = readFileSync(fileURLToPath(calcPath), 'utf8');
await import('data:text/javascript,' + encodeURIComponent(calcSource));

globalThis.eval(source.replace(/^const SparkzStore = /m, 'globalThis.__testStore = '));
const store = globalThis.__testStore;

// Load masterlist.js source to reach its pure grouping helpers
// (batchGroups, groupSections). They are hoisted above the
// DOMContentLoaded listener and read SparkzStore from global scope;
// the listener itself is defined but never invoked here.
globalThis.SparkzStore = store;
const mlPath = new URL('../public/js/masterlist.js', import.meta.url);
const mlSource = readFileSync(fileURLToPath(mlPath), 'utf8');
globalThis.captured = {};
globalThis.eval(
  mlSource +
  `\n(function(){ captured.batchGroups = batchGroups; captured.groupSections = groupSections; })();`,
);
const { batchGroups, groupSections } = globalThis.captured;

const {
  reset,
  createBatch,
  addEntry,
  archiveBatches,
  unarchiveBatches,
  isArchived,
  getActiveBatches,
  getArchivedBatches,
  getBatches,
  getEntries,
  setCurrentBatch,
  getCurrentBatch,
  createIsfSheet,
  getParcelPickerParcels,
  isSheetFullyPaid,
  exportBackup,
} = store;

let failures = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`FAIL - ${name}: ${err.message}`);
  }
}
function addPaidEntry(code, username = 'buyer') {
  return addEntry({ orderCode: code, username, items: [{ name: 'Widget', qty: 1, price: 100 }], paymentStatus: 'Paid' });
}

/* 1. Round trip: archive then unarchive a single parcel. */
test('archive/unarchive round trip', () => {
  reset();
  const code = createBatch('KR2');
  addPaidEntry(code);
  assert.equal(isArchived(code), false);

  const archived = archiveBatches([code]);
  assert.deepStrictEqual(archived, [code], 'archiveBatches returns the changed code');
  assert.equal(isArchived(code), true);
  assert.equal(getArchivedBatches().length, 1);
  assert.equal(getActiveBatches().length, 0);

  const restored = unarchiveBatches([code]);
  assert.deepStrictEqual(restored, [code], 'unarchiveBatches returns the changed code');
  assert.equal(isArchived(code), false);
  assert.equal(getActiveBatches().length, 1);
  assert.equal(getArchivedBatches().length, 0);
});

/* 2. Bulk archive is a single state save changing every passed code. */
test('bulk archive changes all codes in one save', () => {
  reset();
  const codes = ['KR2', 'CN2', 'JP2'].map((p) => createBatch(p));
  codes.forEach((c) => addPaidEntry(c));

  const changed = archiveBatches(codes);
  assert.deepStrictEqual(changed.sort(), codes.sort(), 'all three codes changed');
  assert.equal(getArchivedBatches().length, 3);
  assert.equal(getActiveBatches().length, 0);

  /* Re-archiving an already-archived parcel changes nothing. */
  assert.deepStrictEqual(archiveBatches(codes), [], 're-archiving changes nothing');
});

/* 3. getBatches returns all; getActiveBatches/getArchivedBatches split them. */
test('getActiveBatches vs getBatches vs getArchivedBatches', () => {
  reset();
  const codes = ['KR2', 'CN2', 'JP2'].map((p) => createBatch(p));
  archiveBatches([codes[1]]);

  assert.equal(getBatches().length, 3, 'getBatches returns everything');
  assert.equal(getActiveBatches().length, 2);
  assert.equal(getArchivedBatches().length, 1);
  assert.equal(isArchived(codes[1]), true);
  assert.equal(isArchived(codes[0]), false);
});

/* 4. Newest active parcel: getActiveBatches preserves creation order, so the
   last active batch is the newest. setCurrentBatch(null) clears selection. */
test('newest active and clearing current batch', () => {
  reset();
  const first = createBatch('KR2'); // KR2-001
  const second = createBatch('KR2'); // KR2-002, created after

  const active = getActiveBatches();
  assert.equal(active[active.length - 1].code, second, 'newest active is last');

  setCurrentBatch(null);
  assert.equal(getCurrentBatch(), null);

  setCurrentBatch(first);
  assert.equal(getCurrentBatch(), first);
});

/* 5. Export filtering: with archived parcels excluded, their entries drop out
   and only active parcels remain. (masterlist-export.js stays pure; settings.js
   filters before calling it.) */
test('export filtering excludes archived parcels and entries', () => {
  reset();
  const archivedCode = createBatch('KR2');
  addPaidEntry(archivedCode, 'archived buyer');
  const activeCode = createBatch('CN2');
  addPaidEntry(activeCode, 'active buyer');
  archiveBatches([archivedCode]);

  const entries = getEntries().filter((e) => !isArchived(e.orderCode));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].orderCode, activeCode);
  assert.equal(entries[0].username, 'active buyer');
});

/* 6. ISF picker filter: archived parcels are not in `available`; own archived
   parcels appear in `archived` marked onSheet. */
test('ISF picker excludes archived parcels, keeps own archived on the sheet', () => {
  reset();
  const archivedCode = createBatch('KR2');
  addPaidEntry(archivedCode);
  const activeCode = createBatch('CN2');
  addPaidEntry(activeCode);
  archiveBatches([archivedCode]);

  const sheet = createIsfSheet({ title: 'Test', parcelCodes: [activeCode, archivedCode], rates: { pc: 20 } });
  const picker = getParcelPickerParcels(sheet.id);

  const availableCodes = picker.available.map((i) => i.code);
  assert.ok(availableCodes.includes(activeCode), 'active parcel is available');
  assert.ok(!availableCodes.includes(archivedCode), 'archived parcel is not available');

  assert.equal(picker.archived.length, 1, 'one archived parcel revealed');
  assert.equal(picker.archived[0].code, archivedCode);
  assert.equal(picker.archived[0].onSheet, true, 'own archived parcel stays on the sheet');
});

/* 7. All-paid detection for a sheet. */
test('isSheetFullyPaid detects all-paid sheets', () => {
  reset();
  const code = createBatch('KR2');
  addPaidEntry(code);
  const sheet = createIsfSheet({ title: 'Test', parcelCodes: [code], rates: { pc: 20 } });
  assert.equal(isSheetFullyPaid(sheet.id), true, 'single paid parcel is fully paid');

  addEntry({ orderCode: code, username: 'b2', items: [{ name: 'X', qty: 1, price: 10 }], paymentStatus: 'Pending' });
  assert.equal(isSheetFullyPaid(sheet.id), false, 'a pending buyer means not fully paid');
});

/* 8. JSON backup already carries archivedAt on archived batches. */
test('JSON backup includes archivedAt', () => {
  reset();
  const code = createBatch('KR2');
  archiveBatches([code]);
  const backup = exportBackup();
  const batch = backup.data.batches.find((b) => b.code === code);
  assert.ok(batch, 'batch present in backup');
  assert.equal(typeof batch.archivedAt, 'string', 'archivedAt is a string in backup');
  assert.ok(batch.archivedAt.length > 0, 'archivedAt is non-empty');
});

/* 9. Masterlist grouping (public/js/masterlist.js): batchGroups knows every
   configured prefix, even ones without parcels; groupSections skips groups
   without visible batches so render() never touches an undefined group. */
test('prefix with no parcels stays known but renders no section', () => {
  reset();
  assert.ok(batchGroups().includes('JP2'), 'prefix without parcels is still ordered');
  assert.deepStrictEqual(groupSections(getBatches(), batchGroups()), [], 'no parcels -> no sections');
});

test('fully archived and hidden group renders no section', () => {
  reset();
  const code = createBatch('KR2');
  addPaidEntry(code);
  archiveBatches([code]);
  assert.ok(batchGroups().includes('KR2'), 'archived group still known');
  assert.equal(getActiveBatches().length, 0);
  assert.deepStrictEqual(groupSections(getActiveBatches(), batchGroups()), [], 'archived-only group hidden -> no sections');
  assert.equal(getArchivedBatches().length, 1, 'all-archived empty state: parcels exist, none active');
});

test('visible groups render newest-first with parcels sorted by code', () => {
  reset();
  const first = createBatch('KR2'); // KR2-001
  const second = createBatch('KR2'); // KR2-002, newer
  const cn = createBatch('CN2'); // newest round overall
  addPaidEntry(first);
  addPaidEntry(second);
  addPaidEntry(cn);
  const sections = groupSections(getBatches(), batchGroups());
  assert.equal(sections.length, 2, 'two groups with parcels');
  assert.equal(sections[0].group, 'CN2', 'newest round first');
  assert.equal(sections[1].group, 'KR2');
  assert.deepStrictEqual(
    sections[1].batches.map((b) => b.code),
    ['KR2-001', 'KR2-002'],
    'parcels sorted by code',
  );
});

delete globalThis.SparkzStore;
delete globalThis.__testStore;
if (failures) {
  console.log(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log('\ntests/archive.mjs: all assertions passed');
process.exit(0); // data.js leaves persist/retry timers pending; exit explicitly
