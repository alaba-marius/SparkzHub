/* Sparkz Hub — mock data store (frontend prototype, persisted to localStorage) */
const SparkzStore = (() => {
  const STORAGE_KEY = 'sparkz-hub:v1';
  const STORE_VERSION = 3;

  const PAYMENT_STATUSES = ['Pending', 'Paid', 'Cancelled'];
  const PARCEL_STATUSES = ['Secured', 'Arrived in KR', 'Arrived in CN', 'Arrived in JP', 'Arrived in PH'];

  /* Defaults for the settings keys added in Phase 1. Old saved data gets these
     keys merged in on load, without touching existing entries, batches or prefixes. */
  const DEFAULT_PAYMENT_METHODS = [
    { id: 'pm-1', name: 'GCash', accountName: 'Sparkz Hub', accountNumber: '0917 •••• 482', enabled: true },
    { id: 'pm-2', name: 'Maya', accountName: 'Sparkz Hub', accountNumber: '0998 •••• 115', enabled: true },
    { id: 'pm-3', name: 'BPI', accountName: 'S. Hub Trading', accountNumber: '•••• •••• 2031', enabled: false },
  ];

  const DEFAULT_ISF_RATES = [
    { id: 'isf-1', route: 'Korea → Philippines', rate: '', unit: 'per kg' },
    { id: 'isf-2', route: 'China → Philippines', rate: '', unit: 'per kg' },
    { id: 'isf-3', route: 'Japan → Philippines', rate: '', unit: 'per kg' },
  ];

  const DEFAULT_PAYMENT_INSTRUCTIONS = 'Please send your proof of payment in your ticket.';

  const DEFAULT_TEMPLATE = `Hi @{username}!

Thank you for joining Sparkz Hub GO.
Here is your order confirmation for parcel {order_code}:

{items}

TOTAL: {total}
Payment status: {payment_status}

Pay via: {payment_methods}

Please send your proof of payment in your ticket. Thank you!`;

  const TEMPLATE_PLACEHOLDERS = ['{username}', '{order_code}', '{items}', '{total}', '{payment_status}', '{payment_methods}'];

  const clone = (value) => JSON.parse(JSON.stringify(value));

  function seed() {
    const now = Date.now();
    let counter = 0;
    const item = (name, qty, price, description = '') => ({ name, qty, price, description });
    const entry = (orderCode, username, items, paymentStatus, parcelStatus, remarks = '') => {
      counter += 1;
      return {
        id: `e${counter}`,
        orderCode,
        username,
        items,
        paymentStatus,
        parcelStatus,
        remarks,
        createdAt: now - (60 - counter) * 3600 * 1000,
      };
    };

    return {
      settings: {
        version: STORE_VERSION,
        prefixes: [
          { prefix: 'KR2', label: 'Korea Batch 2', nextNumber: 4, padding: 3 },
          { prefix: 'CN2', label: 'China Batch 2', nextNumber: 1, padding: 3 },
          { prefix: 'JP2', label: 'Japan Batch 2', nextNumber: 1, padding: 3 },
        ],
        defaultPrefix: 'KR2',
        profile: {
          name: 'Sparkz Admin',
          handle: 'sparkz.hub',
          email: 'hello@sparkzhub.ph',
        },
        paymentMethods: [...DEFAULT_PAYMENT_METHODS],
        paymentInstructions: DEFAULT_PAYMENT_INSTRUCTIONS,
        isfRates: [...DEFAULT_ISF_RATES],
        confirmationTemplate: DEFAULT_TEMPLATE,
        autoBackup: false,
      },
      batches: [
        { code: 'KR2-001', prefix: 'KR2', createdAt: now - 40 * 86400000 },
        { code: 'KR2-002', prefix: 'KR2', createdAt: now - 21 * 86400000 },
        { code: 'KR2-003', prefix: 'KR2', createdAt: now - 6 * 86400000 },
      ],
      currentBatch: 'KR2-003',
      entries: [
        entry('KR2-001', 'seoyeon', [
          item('Seoyeon Lovelu Sweater Wink', 1, 248, 'Size M, wink print'),
          item('Lovelu Pink Keyring', 2, 124),
        ], 'Paid', 'Secured'),
        entry('KR2-001', 'minji', [item('NewJeans Photocard Set', 1, 250, 'Random 5 pcs')], 'Pending', 'Secured'),
        entry('KR2-001', 'jisoo', [item('Blackpink Born Pink Album', 2, 400, 'Standard ver.')], 'Paid', 'Arrived in PH'),
        entry('KR2-001', 'haerin', [
          item('Haerin Plush Keychain', 1, 320),
          item('Lightstick Pouch', 1, 180, 'Pastel pink'),
        ], 'Paid', 'Secured'),

        entry('KR2-002', 'yuna', [item('Wonyoung Selca Photocard', 3, 85)], 'Pending', 'Arrived in KR'),
        entry('KR2-002', 'chaewon', [item('Le Sserafim Season’s Greetings 2027', 1, 1450)], 'Paid', 'Arrived in KR'),
        entry('KR2-002', 'daniela', [item('Fansign Lucky Draw Set', 1, 560)], 'Cancelled', 'Arrived in KR', 'Buyer backed out — slot reopened.'),
        entry('KR2-002', 'hanni', [item('Mini Album (Weverse ver.)', 2, 520)], 'Pending', 'Arrived in KR'),

        entry('KR2-003', 'wonyoung', [item('IVE Switch Album', 1, 690, 'Photobook ver.')], 'Paid', 'Secured'),
        entry('KR2-003', 'karina', [item('aespa Armageddon Poster', 2, 150)], 'Pending', 'Secured', 'Pahabol — added after first cutoff.'),
        entry('KR2-003', 'sakura', [
          item('Hologram Photocard', 4, 60),
          item('Toploader Set', 1, 95, 'Clear, 10 pcs'),
        ], 'Paid', 'Secured'),
      ],
    };
  }

  /* Move old single-prefix saved data to the multiple-prefix model without losing entries. */
  function migrateLegacyPrefixes(state) {
    const s = state.settings || {};
    const isOldShape =
      s.prefix !== undefined ||
      s.padding !== undefined ||
      (Array.isArray(s.prefixes) && s.prefixes.some((p) => typeof p === 'string'));

    if (!isOldShape) return state;

    const oldPrefix = s.prefix;
    const oldPadding = Number(s.padding) || 3;
    const oldPrefixes = Array.isArray(s.prefixes) && s.prefixes.length
      ? s.prefixes.filter((p) => typeof p === 'string')
      : oldPrefix ? [oldPrefix] : [];
    const batches = state.batches || [];

    const prefixes = oldPrefixes.map((prefix) => {
      const used = batches
        .filter((b) => String(b.code || '').startsWith(`${prefix}-`))
        .map((b) => parseInt(String(b.code).slice(prefix.length + 1), 10) || 0);
      return {
        prefix,
        label: prefix,
        nextNumber: (used.length ? Math.max(...used) : 0) + 1,
        padding: oldPadding,
      };
    });

    batches.forEach((b) => {
      if (!b.prefix && b.code) b.prefix = String(b.code).includes('-') ? String(b.code).split('-')[0] : String(b.code);
    });

    state.settings = {
      version: 2,
      prefixes,
      defaultPrefix: oldPrefix || (prefixes[0] && prefixes[0].prefix) || null,
      profile: s.profile || {},
    };
    return state;
  }

  /* Merge settings keys that older saved data is missing, without touching
     existing entries, batches or prefixes; bump the stored version when anything changed. */
  function mergeSettingsDefaults(state) {
    const defaults = seed().settings;
    const s = state.settings || {};
    let changed = false;
    for (const key of Object.keys(defaults)) {
      if (!(key in s)) {
        s[key] = clone(defaults[key]);
        changed = true;
      }
    }
    state.settings = s;
    if (changed || s.version !== STORE_VERSION) {
      s.version = STORE_VERSION;
    }
    return state;
  }

  function migrate(state) {
    return mergeSettingsDefaults(migrateLegacyPrefixes(state));
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return migrate(JSON.parse(raw));
    } catch (error) {
      console.warn('Sparkz Hub: could not read saved data, using sample data.', error);
    }
    return seed();
  }

  let state = load();

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn('Sparkz Hub: could not save data.', error);
    }
  }

  const entryTotal = (entry) => entry.items.reduce((sum, i) => sum + (Number(i.qty) || 0) * (Number(i.price) || 0), 0);
  const itemCount = (entry) => entry.items.reduce((sum, i) => sum + (Number(i.qty) || 0), 0);

  function formatOrderCode(prefixObj, number = prefixObj.nextNumber) {
    return `${prefixObj.prefix}-${String(number).padStart(prefixObj.padding || 3, '0')}`;
  }

  function nextCodeFor(prefixKey) {
    const prefix = state.settings.prefixes.find((p) => p.prefix === prefixKey);
    if (!prefix) return null;
    let number = prefix.nextNumber;
    let code = formatOrderCode(prefix, number);
    while (state.batches.some((b) => b.code === code)) {
      number += 1;
      code = formatOrderCode(prefix, number);
    }
    return code;
  }

  function getPrefixes() {
    return clone(state.settings.prefixes);
  }

  function getDefaultPrefix() {
    return state.settings.defaultPrefix;
  }

  function previewCode(prefixKey) {
    return nextCodeFor(prefixKey);
  }

  function createBatch(prefixKey) {
    const code = nextCodeFor(prefixKey);
    if (!code) return null;
    const prefix = state.settings.prefixes.find((p) => p.prefix === prefixKey);
    const number = parseInt(String(code).slice(prefix.length + 1), 10);
    state.batches.push({ code, prefix: prefixKey, createdAt: Date.now() });
    prefix.nextNumber = number + 1;
    state.currentBatch = code;
    persist();
    return code;
  }

  function setCurrentBatch(code) {
    if (state.batches.some((b) => b.code === code)) {
      state.currentBatch = code;
      persist();
    }
  }

  function addEntry(data) {
    const entry = {
      id: `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      orderCode: data.orderCode,
      username: data.username,
      items: data.items,
      paymentStatus: data.paymentStatus,
      parcelStatus: data.parcelStatus,
      remarks: data.remarks || '',
      createdAt: Date.now(),
    };
    state.entries.push(entry);
    persist();
    return clone(entry);
  }

  /* Order Code is intentionally not editable here: editing never moves an entry. */
  function updateEntry(id, data) {
    const entry = state.entries.find((e) => e.id === id);
    if (!entry) return null;
    entry.username = data.username;
    entry.items = data.items;
    entry.paymentStatus = data.paymentStatus;
    entry.parcelStatus = data.parcelStatus;
    entry.remarks = data.remarks || '';
    persist();
    return clone(entry);
  }

  function deleteEntry(id) {
    state.entries = state.entries.filter((e) => e.id !== id);
    persist();
  }

  /* Replace arrays/strings passed in, merge objects one level deep, always persist. */
  function updateSettings(patch) {
    const next = { ...state.settings };
    for (const [key, value] of Object.entries(patch)) {
      const isObject = value !== null && typeof value === 'object' && !Array.isArray(value);
      const existingIsObject = next[key] !== null && typeof next[key] === 'object' && !Array.isArray(next[key]);
      if (isObject && existingIsObject) next[key] = { ...next[key], ...value };
      else next[key] = value;
    }
    state.settings = next;
    persist();
  }

  /* Move an entry to another parcel. Returns false if the target parcel is missing
     or is the entry's current one. Persists on success. */
  function moveEntry(entryId, targetCode) {
    const entry = state.entries.find((e) => e.id === entryId);
    if (!entry) return false;
    if (!state.batches.some((b) => b.code === targetCode)) return false;
    if (entry.orderCode === targetCode) return false;
    entry.orderCode = targetCode;
    persist();
    return true;
  }

  function savePrefixes(list) {
    state.settings.prefixes = list;
    persist();
  }

  function setDefaultPrefix(key) {
    state.settings.defaultPrefix = key;
    persist();
  }

  function exportBackup() {
    return {
      app: 'sparkz-hub',
      version: state.settings.version,
      exportedAt: new Date().toISOString(),
      data: {
        entries: clone(state.entries),
        batches: clone(state.batches),
        settings: clone(state.settings),
        currentBatch: state.currentBatch,
      },
    };
  }

  /* Validate shape and version, then replace all data. Returns { ok } or { ok: false, error }. */
  function importBackup(backup) {
    try {
      if (!backup || typeof backup !== 'object') throw new Error('Invalid backup file.');
      if (backup.app !== 'sparkz-hub') throw new Error('Not a Sparkz Hub backup file.');
      if (!Number.isFinite(Number(backup.version))) throw new Error('Backup version is missing.');
      const data = backup.data;
      if (!data || typeof data !== 'object') throw new Error('Backup data is missing.');
      if (!Array.isArray(data.entries)) throw new Error('Backup entries are missing.');
      if (!Array.isArray(data.batches)) throw new Error('Backup parcels are missing.');
      if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
        throw new Error('Backup settings are missing.');
      }
      state = {
        entries: clone(data.entries),
        batches: clone(data.batches),
        settings: clone(data.settings),
        currentBatch: data.currentBatch,
      };
      state.settings.version = Number(backup.version);
      persist();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message || 'Failed to import backup.' };
    }
  }

  function reset() {
    state = seed();
    persist();
  }

  return {
    PAYMENT_STATUSES,
    PARCEL_STATUSES,
    DEFAULT_TEMPLATE,
    TEMPLATE_PLACEHOLDERS,
    entryTotal,
    itemCount,
    getEntries: () => clone(state.entries),
    getEntry: (id) => clone(state.entries.find((e) => e.id === id) || null),
    getBatches: () => clone(state.batches),
    getCurrentBatch: () => state.currentBatch,
    getSettings: () => clone(state.settings),
    getPrefixes,
    getDefaultPrefix,
    formatOrderCode,
    previewCode,
    createBatch,
    setCurrentBatch,
    addEntry,
    updateEntry,
    deleteEntry,
    updateSettings,
    savePrefixes,
    setDefaultPrefix,
    moveEntry,
    exportBackup,
    importBackup,
    reset,
  };
})();
