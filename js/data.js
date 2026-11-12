/* Sparkz Hub — mock data store (frontend prototype, persisted to localStorage) */
const SparkzStore = (() => {
  const STORAGE_KEY = 'sparkz-hub:v1';

  const PAYMENT_STATUSES = ['Pending', 'Paid', 'Cancelled'];
  const PARCEL_STATUSES = ['Secured', 'Arrived in KR', 'Arrived in CN', 'Arrived in JP', 'Arrived in PH'];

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
      version: 1,
      settings: {
        prefix: 'KR2',
        prefixes: ['KR2', 'CN2', 'JP2'],
        padding: 3,
        profile: {
          name: 'Sparkz Admin',
          handle: 'sparkz.hub',
          email: 'hello@sparkzhub.ph',
        },
      },
      batches: [
        { code: 'KR2-001', createdAt: now - 40 * 86400000 },
        { code: 'KR2-002', createdAt: now - 21 * 86400000 },
        { code: 'KR2-003', createdAt: now - 6 * 86400000 },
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

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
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

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const entryTotal = (entry) => entry.items.reduce((sum, i) => sum + (Number(i.qty) || 0) * (Number(i.price) || 0), 0);
  const itemCount = (entry) => entry.items.reduce((sum, i) => sum + (Number(i.qty) || 0), 0);

  function nextOrderCode() {
    const { prefix, padding } = state.settings;
    const used = state.batches
      .filter((b) => b.code.startsWith(`${prefix}-`))
      .map((b) => parseInt(b.code.slice(prefix.length + 1), 10) || 0);
    const next = (used.length ? Math.max(...used) : 0) + 1;
    return `${prefix}-${String(next).padStart(padding || 3, '0')}`;
  }

  function createBatch() {
    const code = nextOrderCode();
    state.batches.push({ code, createdAt: Date.now() });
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

  function updateSettings(patch) {
    state.settings = { ...state.settings, ...patch };
    persist();
  }

  function reset() {
    state = seed();
    persist();
  }

  return {
    PAYMENT_STATUSES,
    PARCEL_STATUSES,
    entryTotal,
    itemCount,
    getEntries: () => clone(state.entries),
    getEntry: (id) => clone(state.entries.find((e) => e.id === id) || null),
    getBatches: () => clone(state.batches),
    getCurrentBatch: () => state.currentBatch,
    getSettings: () => clone(state.settings),
    nextOrderCode,
    createBatch,
    setCurrentBatch,
    addEntry,
    updateEntry,
    deleteEntry,
    updateSettings,
    reset,
  };
})();
