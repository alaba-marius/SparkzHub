/* Verifies SparkzStore prefix model: seed shape, old-data migration via load(), create/preview flows. Run with Node. */
const assert = require('assert');

const localStorageStore = {};
const globalWithStub = {
  localStorage: {
    getItem: (k) => localStorageStore[k] || null,
    setItem: (k, v) => { localStorageStore[k] = String(v); },
  },
  console: { warn: () => {} },
};
Object.assign(global, globalWithStub);

function loadStore() {
  delete require.cache[require.resolve('./js/data.js')];
  return require('./js/data.js');
}

let failures = 0;
function check(name, fn) {
  try { fn(); console.log(`PASS: ${name}`); }
  catch (error) { failures += 1; console.log(`FAIL: ${name} — ${error.message}`); }
}

// --- Part A: fresh seed ---
localStorageStore['sparkz-hub:v1'] = null;
const storeA = loadStore();
const SparkzStore = storeA;

check('seed has prefixes array of objects with defaultPrefix KR2', () => {
  const s = SparkzStore.getSettings();
  assert.strictEqual(s.version, 3);
  assert.strictEqual(s.prefix, undefined);
  assert.strictEqual(s.padding, undefined);
  assert.deepStrictEqual(s.prefixes, [
    { prefix: 'KR2', label: 'Korea Batch 2', nextNumber: 4, padding: 3 },
    { prefix: 'CN2', label: 'China Batch 2', nextNumber: 1, padding: 3 },
    { prefix: 'JP2', label: 'Japan Batch 2', nextNumber: 1, padding: 3 },
  ]);
  assert.strictEqual(s.defaultPrefix, 'KR2');
});

check('seed batches carry prefix', () => {
  const batches = SparkzStore.getBatches();
  batches.forEach((b) => assert.ok(b.prefix, `batch ${b.code} missing prefix`));
  assert.strictEqual(SparkzStore.getCurrentBatch(), 'KR2-003');
});

check('formatOrderCode', () => {
  assert.strictEqual(SparkzStore.formatOrderCode({ prefix: 'KR2', padding: 3 }, 4), 'KR2-004');
  assert.strictEqual(SparkzStore.formatOrderCode({ prefix: 'CN2', padding: 3 }), 'CN2-001');
  assert.strictEqual(SparkzStore.formatOrderCode({ prefix: 'JP2', padding: 4 }, 7), 'JP2-0007');
});

check('previewCode and createBatch flows', () => {
  SparkzStore.reset();
  assert.strictEqual(SparkzStore.previewCode('CN2'), 'CN2-001');
  assert.strictEqual(SparkzStore.createBatch('CN2'), 'CN2-001');
  assert.strictEqual(SparkzStore.getCurrentBatch(), 'CN2-001');
  assert.strictEqual(SparkzStore.previewCode('CN2'), 'CN2-002');
  assert.strictEqual(SparkzStore.createBatch('KR2'), 'KR2-004');
  assert.strictEqual(SparkzStore.previewCode('KR2'), 'KR2-005');
  assert.strictEqual(SparkzStore.createBatch('NOPE'), null);
  assert.strictEqual(SparkzStore.getCurrentBatch(), 'KR2-004');
});

check('createBatch skips existing codes instead of reusing them', () => {
  SparkzStore.reset();
  SparkzStore.createBatch('CN2'); // CN2-001
  const prefixes = SparkzStore.getPrefixes();
  const cn2 = prefixes.find((x) => x.prefix === 'CN2');
  cn2.nextNumber = 1; // user rewound next number in Settings
  SparkzStore.savePrefixes(prefixes);
  assert.strictEqual(SparkzStore.createBatch('CN2'), 'CN2-002');
  assert.strictEqual(SparkzStore.previewCode('CN2'), 'CN2-003');
});

check('getPrefixes returns a copy', () => {
  SparkzStore.reset();
  const list = SparkzStore.getPrefixes();
  list[0].nextNumber = 999;
  assert.strictEqual(SparkzStore.getPrefixes()[0].nextNumber, 4);
});

check('savePrefixes + setDefaultPrefix persist', () => {
  SparkzStore.reset();
  const list = SparkzStore.getPrefixes();
  list.push({ prefix: 'TH2', label: 'Thailand Batch 2', nextNumber: 1, padding: 3 });
  SparkzStore.savePrefixes(list);
  SparkzStore.setDefaultPrefix('TH2');
  assert.deepStrictEqual(SparkzStore.getSettings().prefixes.map((p) => p.prefix), ['KR2', 'CN2', 'JP2', 'TH2']);
  assert.strictEqual(SparkzStore.getDefaultPrefix(), 'TH2');
});

// --- Part B: migration from old single-prefix shape ---
localStorageStore['sparkz-hub:v1'] = JSON.stringify({
  version: 1,
  settings: {
    prefix: 'KR2',
    prefixes: ['KR2', 'CN2', 'JP2'],
    padding: 3,
    profile: { name: 'Sparkz Admin', handle: 'sparkz.hub', email: 'hello@sparkzhub.ph' },
  },
  batches: [
    { code: 'KR2-001', createdAt: 1 },
    { code: 'KR2-002', createdAt: 2 },
    { code: 'KR2-003', createdAt: 3 },
    { code: 'CN2-005', createdAt: 4 },
  ],
  currentBatch: 'KR2-003',
  entries: [{ id: 'e1', orderCode: 'CN2-005', username: 'buyer', items: [], paymentStatus: 'Paid', parcelStatus: 'Secured', remarks: '', createdAt: 9 }],
});
const storeB = loadStore();

check('migration converts old shape without losing entries', () => {
  const s = storeB.getSettings();
  assert.strictEqual(s.version, 3);
  assert.strictEqual(s.prefix, undefined);
  assert.strictEqual(s.padding, undefined);
  assert.deepStrictEqual(s.prefixes, [
    { prefix: 'KR2', label: 'KR2', nextNumber: 4, padding: 3 },
    { prefix: 'CN2', label: 'CN2', nextNumber: 6, padding: 3 },
    { prefix: 'JP2', label: 'JP2', nextNumber: 1, padding: 3 },
  ]);
  assert.strictEqual(s.defaultPrefix, 'KR2');
  assert.deepStrictEqual(storeB.getBatches().map((b) => b.prefix), ['KR2', 'KR2', 'KR2', 'CN2']);
  assert.deepStrictEqual(storeB.getBatches().map((b) => b.code), ['KR2-001', 'KR2-002', 'KR2-003', 'CN2-005']);
  assert.strictEqual(storeB.getCurrentBatch(), 'KR2-003');
  assert.strictEqual(storeB.getEntries().length, 1);
  assert.strictEqual(storeB.getEntries()[0].orderCode, 'CN2-005');
});

check('migrated state keeps working: CN2-006 next since CN2-005 exists', () => {
  assert.strictEqual(storeB.previewCode('CN2'), 'CN2-006');
  assert.strictEqual(storeB.createBatch('CN2'), 'CN2-006');
  assert.strictEqual(storeB.previewCode('CN2'), 'CN2-007');
  assert.strictEqual(storeB.getCurrentBatch(), 'CN2-006');
});

check('migration derives prefixes from settings.prefix when prefixes array missing', () => {
  localStorageStore['sparkz-hub:v1'] = JSON.stringify({
    version: 1,
    settings: { prefix: 'MX5', padding: 4, profile: {} },
    batches: [{ code: 'MX5-009', createdAt: 1 }],
    currentBatch: 'MX5-009',
    entries: [],
  });
  const storeC = loadStore();
  assert.deepStrictEqual(storeC.getSettings().prefixes, [{ prefix: 'MX5', label: 'MX5', nextNumber: 10, padding: 4 }]);
  assert.strictEqual(storeC.getDefaultPrefix(), 'MX5');
  assert.strictEqual(storeC.getBatches()[0].prefix, 'MX5');
});

check('already-migrated state passes through unchanged', () => {
  localStorageStore['sparkz-hub:v1'] = JSON.stringify({
    version: 2,
    settings: { prefixes: [{ prefix: 'A', label: 'A', nextNumber: 1, padding: 3 }], defaultPrefix: 'A', profile: {} },
    batches: [],
    currentBatch: null,
    entries: [],
  });
  const storeD = loadStore();
  assert.deepStrictEqual(storeD.getSettings().prefixes, [{ prefix: 'A', label: 'A', nextNumber: 1, padding: 3 }]);
});

console.log(failures === 0 ? `\nALL CHECKS PASSED` : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
