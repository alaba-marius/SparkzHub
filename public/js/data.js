/* Sparkz Hub — data store. State loads from the server (/api/state) and is saved
   back through it. Falls back to localStorage only in local-only mode (server
   empty, local data present) until the first upload. */
const SparkzStore = (() => {
  const STORAGE_KEY = 'sparkz-hub:v1';
  const BACKUP_KEY = 'sparkz-hub:v1:pre-server-backup';
  const STORE_VERSION = 12; // Parcel status is per Order Code (batch.parcelStatus)

  const PAYMENT_STATUSES = ['Pending', 'Paid', 'Cancelled'];
  const PARCEL_STATUSES = ['Secured', 'Arrived in KR', 'Arrived in CN', 'Arrived in JP', 'Arrived in PH'];
  const ISF_STATUSES = ['Pending', 'OC Sent', 'Paid'];

  /* Managed ISF item types. Built-in types cannot be renamed or deleted;
     custom types created by the user get id custom-<timestamp>. */
  const DEFAULT_ISF_TYPES = [
    { id: 'pc', label: 'PC', builtin: true },
    { id: 'album', label: 'Album', builtin: true },
    { id: 'standee', label: 'Standee', builtin: true },
    { id: 'wappen', label: 'Wappen', builtin: true },
  ];

  /* Default members whose names colour-tag masterlist items. Never overwritten
     once the user has saved their own list. */
  const DEFAULT_MEMBERS = [
    { name: 'Yooyeon', color: '#EC118F', aliases: [] },
    { name: 'Mayu', color: '#FFA089', aliases: [] },
    { name: 'Xinyu', color: '#C80815', aliases: [] },
    { name: 'Nakyoung', color: '#5F9EA0', aliases: [] },
    { name: 'Sohyun', color: '#1034A6', aliases: [] },
    { name: 'Dahyun', color: '#FBA0E3', aliases: [] },
    { name: 'Nien', color: '#FFA343', aliases: [] },
    { name: 'Seoyeon', color: '#1E90FF', aliases: [] },
    { name: 'Jiyeon', color: '#FEAA61', aliases: [] },
    { name: 'Kotone', color: '#FFDF00', aliases: [] },
    { name: 'Chaeyeon', color: '#66CC33', aliases: [] },
    { name: 'Yubin', color: '#FFE4E1', aliases: [] },
    { name: 'Jiwoo', color: '#FAFA33', aliases: [] },
    { name: 'Kaede', color: '#FFCC33', aliases: [] },
    { name: 'Shion', color: '#FF428A', aliases: [] },
    { name: 'Sullin', color: '#7BBA8D', aliases: [] },
    { name: 'Lynn', color: '#AB62B4', aliases: [] },
    { name: 'Hyerin', color: '#BF00FF', aliases: [] },
    { name: 'Chaewon', color: '#C7A3DF', aliases: [] },
    { name: 'Hayeon', color: '#52D9BB', aliases: [] },
    { name: 'Soomin', color: '#EF98AA', aliases: [] },
    { name: 'Yeonji', color: '#4169E1', aliases: [] },
    { name: 'Joobin', color: '#B7F54A', aliases: [] },
    { name: 'Seoah', color: '#CFF4FF', aliases: [] },
  ];

  /* Defaults for the settings keys. Old saved data gets these keys merged in on
     load, without touching existing entries, batches or prefixes. ISF rates no
     longer live here — they live on each ISF sheet (sheet.rates). */

  const DEFAULT_TEMPLATE = `Hi @{username}!

Thank you for joining Sparkz Hub GO.
Here is your order confirmation for parcel {order_code}:

{items}

TOTAL: {total}
Payment status: {payment_status}
Please pay on or before: {dop}

Pay via: {payment_methods}

Please send your proof of payment in your ticket. Thank you!`;

  const TEMPLATE_PLACEHOLDERS = ['{username}', '{order_code}', '{items}', '{total}', '{payment_status}', '{payment_methods}', '{dop}', '{fees}', '{post_link}', '{parcel_fee}'];

/* Default Discord announcement template. Uses only text-safe placeholders — no
   HTML, no user-controlled values reach innerHTML. */
const DEFAULT_DISCORD_TEMPLATE = `ISF is now open for {parcels}
Pay until {due_date}
Check your total here: {sheet_link}
{payment_methods}`;

/* Discord announcement placeholders the renderer understands. */
const DISCORD_TEMPLATE_PLACEHOLDERS = ['{sheet_title}', '{due_date}', '{dop}', '{parcels}', '{payment_methods}', '{sheet_link}'];

  /* Default ISF rates for a brand-new sheet when there is no previous sheet to
     copy from: PC is ₱20 per item, every other type is blank (null = no rate
     set for this type on the sheet). Keyed by ISF type id. */
  const defaultSheetRates = () => {
    const rates = {};
    (state.settings.isfTypes || DEFAULT_ISF_TYPES).forEach((type) => {
      rates[type.id] = type.id === 'pc' ? 20 : null;
    });
    return rates;
  };

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
  const today = () => new Date().toISOString().slice(0, 10);

  /* Validate 'YYYY-MM-DD' as a real calendar date, so '2026-02-30' is rejected. */
  function isIsoDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
    const d = new Date(value);
    const [y, m, day] = String(value).split('-').map(Number);
    return Number.isFinite(d.getTime()) &&
      d.getUTCFullYear() === y &&
      d.getUTCMonth() + 1 === m &&
      d.getUTCDate() === day;
  }

  /* Format an ISO date as 'Nov 20, 2026' for parcel DoP display. */
  function formatDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
    if (!m) return '';
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  /* Format enabled payment methods exactly like renderConfirmation: one per line,
     `${name} — ${accountName} — ${accountNumber}`, joined with "\n", "—" if none. */
  function formatPaymentMethods(settings) {
    const enabled = (settings && settings.paymentMethods || []).filter((m) => m.enabled);
    return enabled.length
      ? enabled.map((m) => `${m.name} — ${m.accountName} — ${m.accountNumber}`).join('\n')
      : '—';
  }

  /* Render a Discord announcement template by replacing placeholders with values.
     Pure function: no DOM, no network, easy to unit-test. Only the documented
     placeholders are replaced; anything else passes through unchanged. */
  function renderDiscordTemplate(template, values) {
    let text = String(template ?? '');
    DISCORD_TEMPLATE_PLACEHOLDERS.forEach((key) => {
      if (key in values) {
        text = text.split(key).join(String(values[key] ?? ''));
      }
    });
    return text;
  }

  function seed() {
    return {
      settings: {
        version: STORE_VERSION,
        prefixes: [
          { prefix: 'KR2', label: 'Korea Batch 2', nextNumber: 1, padding: 3 },
          { prefix: 'CN2', label: 'China Batch 2', nextNumber: 1, padding: 3 },
          { prefix: 'JP2', label: 'Japan Batch 2', nextNumber: 1, padding: 3 },
        ],
        defaultPrefix: 'KR2',
        profile: {
          name: '',
          handle: '',
          email: '',
        },
        paymentMethods: [],
        paymentInstructions: '',
        confirmationTemplate: DEFAULT_TEMPLATE,
        discordTemplate: DEFAULT_DISCORD_TEMPLATE,
        isfTypes: [...DEFAULT_ISF_TYPES],
        members: clone(DEFAULT_MEMBERS),
        autoBackup: false,
      },
      batches: [],
      currentBatch: null,
      entries: [],
      isfSheets: [],
    };
  }

  /* Normalize a buyer username for grouping: trimmed, leading @ removed, lowercased.
     The display name comes from the buyer's first entry (see computeIsfSheet). */
  function normalizeUsername(username) {
    return String(username ?? '').trim().replace(/^@+/, '').toLowerCase();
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

  /* Convert old settings.isfRates rows (either the pre-Phase-2 {id, route, rate, unit}
     shape or the Phase-2 {id, prefix, short, mode, rate} shape) into a
     { [prefix]: rate | null } map, then remove settings.isfRates so rates live
     only on sheets. Returns the prefix→rate map. */
  function migrateIsfRates(state) {
    const s = state.settings || {};
    const rates = s.isfRates;
    const map = {};
    if (Array.isArray(rates)) {
      rates.forEach((r) => {
        let prefix;
        let rate = null;
        if (r.prefix !== undefined) {
          prefix = r.prefix;
          rate = r.mode === 'per_piece' ? round2(Number(r.rate) || 0) : null;
        } else if (r.route) {
          const text = String(r.route || '').toLowerCase();
          if (text.includes('korea')) prefix = 'KR2';
          else if (text.includes('china')) prefix = 'CN2';
          else if (text.includes('japan')) prefix = 'JP2';
          const unit = String(r.unit || '').toLowerCase();
          rate = unit === 'per kg' || unit === 'per item' || unit === 'per parcel'
            ? round2(Number(r.rate) || 0) : null;
        }
        if (prefix) map[prefix] = rate;
      });
    }
    delete s.isfRates;
    return map;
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
    state = migrateLegacyPrefixes(state);
    migrateIsfRates(state); // deletes settings.isfRates; rates now live only on sheets
    /* Make sure settings.isfTypes exists (old backups lack it) before computing
       default sheet rates. */
    if (!Array.isArray(state.settings.isfTypes) || !state.settings.isfTypes.length) {
      state.settings.isfTypes = clone(DEFAULT_ISF_TYPES);
    }
    const prefixes = (state.settings && state.settings.prefixes) || [];
    const entries = Array.isArray(state.entries) ? state.entries : [];
    /* Normalize legacy item types before anything recomputes sheet snapshots. */
    entries.forEach((e) => {
      (e.items || []).forEach((i) => {
        if (i.isfType === 'other') i.isfType = 'album';
        if (i.isfType === undefined) i.isfType = 'pc';
      });
    });
    /* Backfill the parcel DoP field on batches saved before it existed. */
    const batches = Array.isArray(state.batches) ? state.batches : [];
    let batchesDirty = false;
    batches.forEach((b) => {
      if (b.dop === undefined) { b.dop = ''; batchesDirty = true; }
      if (b.postLink === undefined) { b.postLink = ''; batchesDirty = true; }
      if (b.description === undefined) { b.description = ''; batchesDirty = true; }
      if (b.fee === undefined) { b.fee = 0; batchesDirty = true; }
    });
    /* One parcel (Order Code) status shared by every buyer in it. Batches saved
       before parcelStatus existed inherit the most common entry status (ties go
       to the status later in PARCEL_STATUSES), empty parcels start 'Secured'.
       Then every entry copies its parcel's status. */
    let parcelsDirty = false;
    batches.forEach((batch) => {
      if (batch.parcelStatus === undefined) {
        const counts = {};
        entries.forEach((e) => {
          if (e.orderCode === batch.code && PARCEL_STATUSES.includes(e.parcelStatus)) {
            counts[e.parcelStatus] = (counts[e.parcelStatus] || 0) + 1;
          }
        });
        let status = 'Secured';
        if (Object.keys(counts).length) {
          status = [...PARCEL_STATUSES].sort(
            (a, b) => (counts[b] || 0) - (counts[a] || 0) || PARCEL_STATUSES.indexOf(b) - PARCEL_STATUSES.indexOf(a),
          )[0];
        }
        batch.parcelStatus = status;
        parcelsDirty = true;
      }
    });
    entries.forEach((entry) => {
      const batch = batches.find((b) => b.code === entry.orderCode);
      const status = batch && batch.parcelStatus !== undefined ? batch.parcelStatus : 'Secured';
      if (entry.parcelStatus !== status) {
        entry.parcelStatus = status;
        parcelsDirty = true;
      }
    });

    const sheets = Array.isArray(state.isfSheets) ? state.isfSheets : [];
    let sheetsDirty = false;
    sheets.forEach((sheet) => {
      const oldRates = sheet.rates || {};
      const typeIds = (state.settings.isfTypes || []).map((t) => t.id);
      /* Only sheets whose rates are still keyed by legacy prefix ids get
         converted. Type-keyed rates (what the sheet modal saves) must survive
         a reload untouched — otherwise every non-PC rate is wiped on load. */
      const isLegacyRates = Object.keys(oldRates).some(
        (k) => !typeIds.includes(k) && prefixes.some((p) => p.prefix === k));
      const rates = {};
      if (isLegacyRates) {
        typeIds.forEach((id) => { rates[id] = null; });
        /* pc takes the first non-null legacy prefix rate; everything else blank. */
        const firstNonNull = Object.values(oldRates).find((value) => typeof value === 'number');
        if (firstNonNull !== undefined) rates.pc = firstNonNull;
      } else {
        Object.keys(oldRates).forEach((k) => { rates[k] = oldRates[k]; }); // keep every saved rate
        typeIds.forEach((id) => { if (!(id in rates)) rates[id] = null; }); // add keys for new types
      }
      sheet.rates = rates;
      /* Rename legacy prefix-keyed qty overrides to the 'pc' type id. On
         already-converted sheets the override keys are type ids, so no key
         matches a prefix and this is a no-op. */
      const rows = sheet.rows || {};
      Object.values(rows).forEach((row) => {
        if (!row.qtyOverrides) return;
        const oldKey = Object.keys(row.qtyOverrides).find((key) =>
          prefixes.some((p) => p.prefix === key),
        );
        if (oldKey !== undefined) {
          row.qtyOverrides.pc = row.qtyOverrides[oldKey];
          delete row.qtyOverrides[oldKey];
        }
        /* The 'Others' manual amount no longer exists: drop any saved value so
           unlocked rows stop carrying it. Harmless once migrated — converted
           rows no longer carry an 'others' key. */
        if ('others' in row) { delete row.others; sheetsDirty = true; }
      });
      /* Locked sheets keep a frozen snapshot. Recompute only when converting a
         legacy sheet or when the snapshot is missing; a normal reload must not
         touch a locked sheet's frozen totals. */
      if (sheet.locked && (isLegacyRates || !sheet.snapshot)) {
        sheet.snapshot = computeIsfSheet(sheet, entries);
      }
    });
    state.isfSheets = sheets;
    if (sheetsDirty || batchesDirty || parcelsDirty) {
      markDirty(); // was a localStorage write here; now persisted after load
    }
    state = mergeSettingsDefaults(state);
    repairCorruptedData(state);
    if (!Array.isArray(state.isfSheets)) state.isfSheets = [];
    return state;
  }

  /* Repair data corrupted by the old createBatch bug: NaN nextNumbers and
     malformed batch codes such as KR2-NaN / KR2-null. Runs on load via
     migrate(); never wipes real entries — only renumbers or drops unused bad
     batches, and persists the repair. */
  function repairCorruptedData(state) {
    const settings = state.settings || {};
    const prefixes = Array.isArray(settings.prefixes) ? settings.prefixes : [];
    const batches = Array.isArray(state.batches) ? state.batches : [];
    const entries = Array.isArray(state.entries) ? state.entries : [];
    const sheets = Array.isArray(state.isfSheets) ? state.isfSheets : [];
    let dirty = false;

    /* 1. Prefix nextNumber must be a finite integer >= 1; otherwise derive it
       from the existing batches for that prefix, or reset to 1. */
    prefixes.forEach((p) => {
      if (Number.isFinite(p.nextNumber) && p.nextNumber >= 1) return;
      const nums = batches
        .filter((b) => b.prefix === p.prefix)
        .map((b) => {
          const m = String(b.code).match(/-(\d+)$/);
          return m ? parseInt(m[1], 10) : 0;
        })
        .filter((n) => Number.isFinite(n) && n >= 1);
      const next = nums.length ? Math.max(...nums) + 1 : 1;
      if (p.nextNumber !== next) { dirty = true; p.nextNumber = next; }
    });

    /* 2. Malformed batch codes (not PREFIX-NNN): drop unused ones, renumber
       used ones and move their entries, currentBatch and sheet parcel codes. */
    batches.forEach((b) => {
      const oldCode = String(b.code);
      if (/^[A-Z0-9]+-\d+$/.test(oldCode)) return;
      const prefix = b.prefix || oldCode.split('-')[0];
      const p = prefixes.find((x) => x.prefix === prefix) || { prefix, nextNumber: 1, padding: 3 };
      const used = entries.filter((e) => e.orderCode === oldCode);
      if (!used.length) { dirty = true; b.__dead = true; return; }
      let number = Math.max(1, Math.floor(Number(p.nextNumber)) || 1);
      let next = `${prefix}-${String(number).padStart(p.padding || 3, '0')}`;
      while (batches.some((x) => x.code === next) || entries.some((e) => e.orderCode === next)) {
        number += 1;
        next = `${prefix}-${String(number).padStart(p.padding || 3, '0')}`;
      }
      dirty = true;
      b.code = next;
      b.prefix = prefix;
      p.nextNumber = number + 1;
      used.forEach((e) => { e.orderCode = next; });
      if (state.currentBatch === oldCode) state.currentBatch = next;
      sheets.forEach((s) => {
        s.parcelCodes = (s.parcelCodes || []).map((c) => c === oldCode ? next : c);
      });
    });
    state.batches = batches.filter((b) => !b.__dead).map((b) => { delete b.__dead; return b; });

    /* 3. currentBatch must point to an existing batch, else the newest or null. */
    const codes = new Set(state.batches.map((b) => b.code));
    if (state.currentBatch && !codes.has(state.currentBatch)) {
      const latest = state.batches[state.batches.length - 1];
      state.currentBatch = latest ? latest.code : null;
      dirty = true;
    }

    if (dirty) {
      markDirty(); // was a localStorage write here; now persisted after load
    }
  }

  /* ------------------------------------------------------------------ */
  /* Server sync                                                        */
  /* ------------------------------------------------------------------ */

  let state = null; // empty until the initial server load resolves
  let revision = 0;
  let localOnly = false; // true when the server is empty and we run off localStorage
  let conflictLocked = false; // set on 409: stop all saving until a reload
  let dirty = false; // migration/repair changed data; persist after load

  function markDirty() { dirty = true; }

  function readLocalStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  function writeLocalStorage() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* no-op */ }
  }

  /* Readiness: SparkzStore.ready resolves after the initial server load. Until
     then the store is empty by design — no page may read it. */
  let readyResolve, readyReject;
  let ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  ready.catch(() => {});
  const whenReady = (fn) => ready.then(fn);

  /* Persist machinery: debounced PUT, one request in flight, retry with backoff. */
  let persistTimer = null;
  let retryTimer = null;
  let retryCount = 0;
  let inFlight = false;
  let pending = null; // { state } snapshot awaiting the server
  let keepaliveNext = false; // true when the next flush may outlive the page
  let saveWaiters = []; // [{ resolve: (success: boolean) => void }] notified when a save attempt finishes

  function showServerUnavailable() {
    document.body.textContent = '';
    const box = document.createElement('div');
    box.style.padding = '2rem';
    box.setAttribute('role', 'alert');
    box.setAttribute('aria-live', 'polite');
    const msg = document.createElement('h1');
    msg.textContent = "Can't reach the server";
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => location.reload());
    box.appendChild(msg);
    box.appendChild(retry);
    document.body.appendChild(box);
  }

  async function load() {
    try {
      const res = await fetch('/api/state', { credentials: 'same-origin' });
      if (res.status === 401) { location.href = '/login'; return; }
      if (!res.ok) { readyReject(new Error(`HTTP ${res.status}`)); return; }
      const body = await res.json();
      revision = Number.isInteger(body.revision) && body.revision >= 0 ? body.revision : 0;
      if (body.state) {
        state = migrate(body.state);
        localOnly = false;
      } else {
        const local = readLocalStorage();
        if (local) {
          state = migrate(local);
          revision = 0;
          localOnly = true;
        } else {
          state = seed();
          revision = 0;
          localOnly = false;
        }
      }
      if (dirty) {
        if (localOnly) writeLocalStorage();
        else persist();
        dirty = false;
      }
      if (localOnly) {
        showSyncBanner({
          kind: 'upload',
          message: 'Your data is only saved in this browser. Upload it to the server so both admins can use it.',
          actionLabel: 'Upload to server',
          onAction: uploadToServer,
        });
      }
      readyResolve();
    } catch (err) {
      readyReject(err);
    }
  }

  function reload() {
    ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    load();
    return ready;
  }

  load(); // kick off the initial load (async; ready resolves when it finishes)

  function persist() {
    if (conflictLocked) return;
    if (localOnly) { writeLocalStorage(); return; }
    pending = { state: clone(state) };
    if (inFlight || retryTimer) return;
    if (persistTimer) return;
    persistTimer = setTimeout(flushPending, 400);
  }

  async function flushPending() {
    if (inFlight || conflictLocked || localOnly || retryTimer || !pending) return;
    const attempt = pending;
    pending = null;
    persistTimer = null;
    inFlight = true;
    let success = false;
    try {
      const res = await fetch('/api/state', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        keepalive: keepaliveNext,
        body: JSON.stringify({ baseRevision: revision, state: attempt.state }),
      });
      if (res.status === 200) {
        const result = await res.json();
        revision = Number.isInteger(result.revision) ? result.revision : revision;
        hideSaveFailedBanner();
        retryCount = 0;
        success = true;
      } else if (res.status === 409) {
        const result = await res.json();
        conflictLocked = true;
        revision = Number.isInteger(result.revision) ? result.revision : revision;
        showConflictBanner();
        success = true;
      } else if (res.status === 401) {
        location.href = '/login';
        success = true;
      }
      // 5xx or any other status: success stays false -> retry
    } catch {
      // network failure: success stays false -> retry
    }
    inFlight = false;
    const willRetry = !success && !conflictLocked && !localOnly;
    if (!success) {
      pending = { state: clone(state) };
      if (willRetry) scheduleRetry();
    }
    // Notify waiters when this save attempt finishes (success or final failure)
    if (saveWaiters.length) {
      const waiters = saveWaiters;
      saveWaiters = [];
      const finalSuccess = success && !willRetry && !conflictLocked && !(localOnly && pending);
      waiters.forEach((w) => w.resolve(finalSuccess));
    }
    if (pending && !persistTimer && !retryTimer && !inFlight && !conflictLocked && !localOnly) {
      persistTimer = setTimeout(flushPending, 0);
    }
  }

  /* Wait for all pending saves to complete. Returns true if the last save
     succeeded (HTTP 200) and nothing is pending; false on 409, local-only
     with unsynced changes, or if saves fail after ~5s of retries. */
  async function whenSaved() {
    if (conflictLocked) return false;
    if (localOnly && pending) return false;
    // Nothing pending, nothing in flight, no retry scheduled -> already saved
    if (!pending && !inFlight && !retryTimer) return true;

    // If a debounced save is pending but not yet sent, send it now
    if (pending && !inFlight && !retryTimer && persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
      flushPending();
    }

    // Wait for the current or next save attempt to finish
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        // Timeout after ~5s: remove this waiter if still registered
        const idx = saveWaiters.indexOf(waiter);
        if (idx !== -1) saveWaiters.splice(idx, 1);
        resolve(false);
      }, 5500);
      const waiter = { resolve: (ok) => { clearTimeout(timeout); resolve(ok); } };
      saveWaiters.push(waiter);
    });
  }

  function scheduleRetry() {
    if (retryTimer) return;
    showSaveFailedBanner();
    const delay = retryCount < 3 ? [2000, 5000, 10000][retryCount] : 15000;
    retryCount += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      flushPending();
    }, delay);
  }

  /* ------------------------------------------------------------------ */
  /* Upload from local-only mode                                        */
  /* ------------------------------------------------------------------ */

  async function uploadToServer() {
    if (conflictLocked || localOnly === false) return;
    try {
      const res = await fetch('/api/state', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ baseRevision: 0, state: clone(state) }),
      });
      if (res.status === 200) {
        const result = await res.json();
        revision = Number.isInteger(result.revision) ? result.revision : revision;
        localOnly = false;
        // Keep a backup copy of the old local-only data, then drop the live key.
        try {
          const value = localStorage.getItem(STORAGE_KEY);
          if (value !== null) localStorage.setItem(BACKUP_KEY, value);
          localStorage.removeItem(STORAGE_KEY);
        } catch { /* no-op */ }
        hideUploadBanner();
        showToast('Uploaded to server.');
      } else if (res.status === 409) {
        conflictLocked = true;
        showSyncBanner({
          kind: 'conflict',
          message: 'The server already has data. Please reload to sync.',
          actionLabel: 'Reload',
          onAction: () => location.reload(),
        });
      } else if (res.status === 401) {
        location.href = '/login';
      } else {
        showToast('Upload failed. Try again.', { variant: 'danger' });
      }
    } catch {
      showToast('Upload failed. Try again.', { variant: 'danger' });
    }
  }

  /* ------------------------------------------------------------------ */
  /* UI bridges (implemented in main.js; resolved at call time)         */
  /* ------------------------------------------------------------------ */

  function showSyncBanner(options) {
    if (typeof Sparkz === 'undefined' || !Sparkz.showSyncBanner) return;
    Sparkz.showSyncBanner(options);
  }

  function hideUploadBanner() {
    if (typeof Sparkz === 'undefined' || !Sparkz.showSyncBanner) return;
    Sparkz.showSyncBanner({ kind: 'upload', message: '' });
  }

  function showSaveFailedBanner() {
    if (typeof Sparkz === 'undefined' || !Sparkz.showSyncBanner) return;
    Sparkz.showSyncBanner({ kind: 'failed', message: "Can't save — retrying…" });
  }

  function hideSaveFailedBanner() {
    if (typeof Sparkz === 'undefined' || !Sparkz.showSyncBanner) return;
    Sparkz.showSyncBanner({ kind: 'failed', message: '' });
  }

  function showConflictBanner() {
    if (typeof Sparkz === 'undefined' || !Sparkz.showSyncBanner) return;
    Sparkz.showSyncBanner({
      kind: 'conflict',
      message: 'Someone else saved a newer version. Your last change was not saved.',
      actionLabel: 'Reload',
      onAction: () => location.reload(),
    });
  }

  function showToast(message, options) {
    if (typeof Sparkz === 'undefined' || !Sparkz.showToast) return;
    Sparkz.showToast(message, options);
  }

  /* ------------------------------------------------------------------ */
  /* Page-leave / visibility handling                                   */
  /* ------------------------------------------------------------------ */

  addEventListener('beforeunload', (event) => {
    if (pending) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  let lastFreshnessCheck = 0;

  addEventListener('visibilitychange', () => {
    if (document.hidden) {
      // Flush pending changes through the normal path so revision stays in sync.
      if (pending && !inFlight && !conflictLocked && !localOnly && !retryTimer) {
        if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
        keepaliveNext = true;
        flushPending().finally(() => { keepaliveNext = false; });
      }
    } else {
      const now = Date.now();
      if (now - lastFreshnessCheck < 30000) return;
      lastFreshnessCheck = now;
      checkFreshness();
    }
  });

  async function checkFreshness() {
    if (conflictLocked || localOnly || pending) return;
    if (document.querySelector('.modal.show')) return;
    try {
      const res = await fetch('/api/state', { credentials: 'same-origin' });
      if (!res.ok) return;
      const body = await res.json();
      const serverRev = Number.isInteger(body.revision) ? body.revision : 0;
      if (serverRev > revision) location.reload();
    } catch { /* ignore — server may be briefly unreachable */ }
  }

  /* ------------------------------------------------------------------ */
  /* Pure calculations (unchanged behaviour)                            */
  /* ------------------------------------------------------------------ */

  const entryTotal = (entry) => entry.items.reduce((sum, i) => sum + (Number(i.qty) || 0) * (Number(i.price) || 0), 0);
  const itemCount = (entry) => entry.items.reduce((sum, i) => sum + (Number(i.qty) || 0), 0);

  /* The Order Code's fee, charged once to the first non-cancelled entry of each
   username in that parcel (by createdAt, then array order). Computed on the fly
   from the full state, never from a filtered list. */
const getBatchFee = (code) => {
  const batch = (state.batches || []).find((b) => b.code === code);
  return batch ? Number(batch.fee) || 0 : 0;
};

const getEntryFee = (entry) => {
  if (!entry || entry.paymentStatus === 'Cancelled') return 0;
  const fee = getBatchFee(entry.orderCode);
  if (!fee) return 0;
  /* The carrier is the first non-cancelled entry of THIS username in this Order
     Code (by createdAt, then array order), so every username pays once. */
  const key = normalizeUsername(entry.username);
  const mine = (state.entries || [])
    .filter((e) => e.orderCode === entry.orderCode && e.paymentStatus !== 'Cancelled' && normalizeUsername(e.username) === key)
    .map((e, i) => ({ e, i }))
    .sort((a, b) => (a.e.createdAt - b.e.createdAt) || (a.i - b.i));
  return mine.length && mine[0].e.id === entry.id ? fee : 0;
};

const entryTotalWithFee = (entry) => round2(entryTotal(entry) + getEntryFee(entry));

/* Fee shown on the buyer's message: every non-cancelled entry of the buyer
   shows the Order Code's fee, not just the entry that carries it. */
const getBuyerFee = (entry) => {
  if (!entry || entry.paymentStatus === 'Cancelled') return 0;
  return getBatchFee(entry.orderCode);
};

/* ---------- ISF sheets ---------- */

  /* Pure calculation delegated to the shared module (public/js/isf-calc.js),
     which the worker also uses so public share links render identical totals.
     isf-calc.js sets window.SparkzIsfCalc before data.js is used on every page
     that loads it. */
  function computeIsfSheet(sheet, entries) {
    const calc = typeof window !== 'undefined' ? window.SparkzIsfCalc : null;
    if (!calc) throw new Error('isf-calc.js must be loaded before data.js');
    return calc.computeIsfView(sheet, entries, state.settings.isfTypes || []);
  }

  /* ---------- Managed ISF types ---------- */

  function getIsfTypes() {
    return clone(state.settings.isfTypes || []);
  }

  /* ---------- Members ---------- */

  /* Normalise an item name or member name/alias the same way everyone:
     lowercase, strip diacritics, collapse every non-alphanumeric run to a single
     space, then trim. */
  function normalizeMemberText(text) {
    return String(text ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  const MEMBER_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

  function validateMembers(list) {
    if (!Array.isArray(list) || list.length > 100) return false;
    const seen = new Set();
    for (const m of list) {
      if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
      const name = String(m.name ?? '').trim();
      if (!name || name.length > 40) return false;
      if (!MEMBER_COLOR_RE.test(String(m.color))) return false;
      const aliases = m.aliases;
      if (!Array.isArray(aliases)) return false;
      for (const a of aliases) {
        if (typeof a !== 'string') return false;
        const t = a.trim();
        if (!t || t.length > 40) return false;
      }
      const key = name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
    }
    return true;
  }

  /* A copy of the configured member list. Missing on old data is seeded with the
     default list by mergeSettingsDefaults on load — an existing list is never
     touched. */
  function getMembers() {
    return clone(state.settings.members || []);
  }

  /* The default list, for Settings "Restore default list". */
  function getDefaultMembers() {
    return clone(DEFAULT_MEMBERS);
  }

  /* Replaces the member list once every entry validates. Returns false on
     invalid input without touching state. */
  function setMembers(list) {
    if (!validateMembers(list)) return false;
    state.settings.members = list.map((m) => ({
      name: String(m.name).trim(),
      color: String(m.color),
      aliases: (m.aliases || []).map((a) => String(a).trim()),
    }));
    persist();
    return true;
  }

  /* Returns the member whose name or any alias appears in the item name as a
     whole word or whole phrase (start/end/space boundaries), accent-insensitive.
     Only when exactly one distinct member matches — otherwise null. */
  function memberForItem(itemName) {
    const members = state.settings.members || [];
    const target = normalizeMemberText(itemName);
    if (!target) return null;
    const matches = members.filter((member) => {
      const candidates = [
        normalizeMemberText(member.name),
        ...(member.aliases || []).map(normalizeMemberText),
      ].filter(Boolean);
      return candidates.some((c) => {
        const re = new RegExp(`(?:^| )${escapeRegExp(c)}(?:$| )`);
        return re.test(target);
      });
    });
    const unique = [...new Set(matches)];
    return unique.length === 1 ? unique[0] : null;
  }

  function addIsfType(label) {
    const name = String(label || '').trim();
    if (!name) return { ok: false, error: 'required' };
    const types = state.settings.isfTypes || [];
    if (types.some((t) => t.label.toLowerCase() === name.toLowerCase())) {
      return { ok: false, error: 'duplicate', name };
    }
    const type = { id: `custom-${Date.now()}`, label: name, builtin: false };
    types.push(type);
    persist();
    return { ok: true, type: clone(type) };
  }

  function deleteIsfType(id) {
    const types = state.settings.isfTypes || [];
    const type = types.find((t) => t.id === id);
    if (!type) return { ok: false, error: 'ISF type not found.' };
    if (type.builtin) return { ok: false, error: 'Built-in types cannot be deleted.' };
    let count = 0;
    (state.entries || []).forEach((e) => {
      (e.items || []).forEach((i) => { if (i.isfType === id) { i.isfType = 'pc'; count += 1; } });
    });
    state.settings.isfTypes = types.filter((t) => t.id !== id);
    /* Remove the type's rate from every sheet. Billed items were reassigned to
       'pc' above, so unlocked sheets recompute on next render; locked sheets
       keep their frozen snapshot until unlocked. */
    (state.isfSheets || []).forEach((sheet) => {
      if (sheet.rates) delete sheet.rates[id];
    });
    persist();
    return { ok: true, count, label: type.label };
  }

  function getIsfSheets() {
    return clone(state.isfSheets);
  }

  function getIsfSheet(id) {
    const sheet = state.isfSheets.find((s) => s.id === id);
    return sheet ? clone(sheet) : null;
  }

  function createIsfSheet({ title, dop, parcelCodes, note, rates } = {}) {
    const lastSheet = (state.isfSheets || [])[0]; // newest first (unshift)
    const types = state.settings.isfTypes || DEFAULT_ISF_TYPES;
    const defaults = defaultSheetRates();
    const ensureKeys = (rateMap) => {
      types.forEach((type) => { if (!(type.id in rateMap)) rateMap[type.id] = null; });
      return rateMap;
    };
    let sheetRates;
    if (rates !== undefined) {
      sheetRates = ensureKeys(clone(rates)); // passed in from the sheet modal
    } else if (lastSheet && lastSheet.rates) {
      /* New sheets prefill from the most recent sheet's rates. Types missing
         from that sheet start blank (null = no rate set for that type). */
      sheetRates = ensureKeys(clone(lastSheet.rates));
    } else {
      sheetRates = defaults; // PC defaults to ₱20, everything else blank
    }
    const sheet = {
      id: `isf-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      title: String(title || `ISF sheet ${today()}`).trim() || `ISF sheet ${today()}`,
      dop: String(dop || ''),
      parcelCodes: Array.isArray(parcelCodes) ? parcelCodes.slice() : [],
      note: String(note || ''),
      createdAt: Date.now(),
      locked: false,
      snapshot: null,
      rows: {},
      rates: sheetRates,
      shareEnabled: false,
    };
    state.isfSheets.unshift(sheet); // newest first
    persist();
    return clone(sheet);
  }

  function updateIsfSheet(id, partial) {
    const sheet = state.isfSheets.find((s) => s.id === id);
    if (!sheet) return null;
    if (partial.title !== undefined) sheet.title = String(partial.title).trim() || sheet.title;
    if (partial.dop !== undefined) sheet.dop = String(partial.dop || '');
    if (partial.note !== undefined) sheet.note = String(partial.note || '');
    if (partial.parcelCodes !== undefined) sheet.parcelCodes = Array.isArray(partial.parcelCodes) ? partial.parcelCodes.slice() : [];
    if (partial.rates !== undefined) sheet.rates = clone(partial.rates);
    // Existing row data is intentionally kept when the parcel list changes.
    persist();
    return clone(sheet);
  }

  function deleteIsfSheet(id) {
    const before = state.isfSheets.length;
    state.isfSheets = state.isfSheets.filter((s) => s.id !== id);
    if (state.isfSheets.length !== before) persist();
    return state.isfSheets.length !== before;
  }

  /* Merge partial fields into one buyer's row on the sheet. qtyOverrides values of
     null/undefined remove that prefix's override (reset to live calculation). */
  function setIsfRow(id, username, partial) {
    const sheet = state.isfSheets.find((s) => s.id === id);
    if (!sheet) return null;
    const key = normalizeUsername(username);
    if (!sheet.rows[key]) sheet.rows[key] = { qtyOverrides: {}, remarks: '', status: 'Pending' };
    const row = sheet.rows[key];
    for (const [field, value] of Object.entries(partial || {})) {
      if (field === 'qtyOverrides') {
        row.qtyOverrides = { ...row.qtyOverrides, ...value };
        for (const [k, v] of Object.entries(row.qtyOverrides)) {
          if (v == null) delete row.qtyOverrides[k];
        }
      } else if (field !== 'others') {
        /* The 'Others' manual amount no longer exists; ignore it if saved data
           still carries it. */
        row[field] = value;
      }
    }
    persist();
    return clone(row);
  }

  /* Set one ISF type's rate on a sheet. '' / null → blank (null). Rejects
     negatives and non-finite values. Returns the updated sheet clone or null. */
  function setIsfRate(sheetId, typeId, value) {
    const sheet = state.isfSheets.find((s) => s.id === sheetId);
    if (!sheet) return null;
    if (!sheet.rates) sheet.rates = {};
    const num = value === '' || value === null || value === undefined ? null : Number(value);
    if (num !== null && (!Number.isFinite(num) || num < 0)) return null;
    sheet.rates[typeId] = num;
    persist();
    return clone(sheet);
  }

  function lockIsfSheet(id) {
    const sheet = state.isfSheets.find((s) => s.id === id);
    if (!sheet || sheet.locked) return false;
    const entries = (state.entries || []).filter((e) => (sheet.parcelCodes || []).includes(e.orderCode) && e.paymentStatus !== 'Cancelled');
    sheet.snapshot = computeIsfSheet(sheet, entries);
    sheet.locked = true;
    persist();
    return true;
  }

  function unlockIsfSheet(id) {
    const sheet = state.isfSheets.find((s) => s.id === id);
    if (!sheet || !sheet.locked) return false;
    sheet.snapshot = null;
    sheet.locked = false;
    persist();
    return true;
  }

  /* 16 random bytes, base64url without padding -> 22 chars. */
  function makeShareToken() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /* Turn sharing on/off for a sheet. The token is created on first enable and
     kept across toggles so the same link keeps working. Returns { shareEnabled, shareToken } or null. */
  function setIsfSharing(sheetId, enabled) {
    const sheet = state.isfSheets.find((s) => s.id === sheetId);
    if (!sheet) return null;
    if (enabled) {
      if (!sheet.shareToken) sheet.shareToken = makeShareToken();
      sheet.shareEnabled = true;
    } else {
      sheet.shareEnabled = false;
    }
    persist();
    return { shareEnabled: sheet.shareEnabled, shareToken: sheet.shareToken };
  }

  /* Mark a sheet as announced in local state only (no server round-trip, no
     revision clash). Used after a successful Discord post so the UI shows
     "Already announced" immediately without a reload. */
  function setIsfAnnouncedAt(sheetId, announcedAt) {
    const sheet = state.isfSheets.find((s) => s.id === sheetId);
    if (!sheet) return false;
    sheet.announcedAt = announcedAt;
    return true;
  }

  /* New token; any previously handed-out link stops working. Sharing stays on.
     Returns { shareEnabled, shareToken } or null. */
  function regenerateIsfShareToken(sheetId) {
    const sheet = state.isfSheets.find((s) => s.id === sheetId);
    if (!sheet) return null;
    sheet.shareToken = makeShareToken();
    sheet.shareEnabled = true;
    persist();
    return { shareEnabled: sheet.shareEnabled, shareToken: sheet.shareToken };
  }

  /* Parcels (batches) that have at least one non-cancelled entry and are not
     on any ISF sheet yet. Archived parcels don't show here. */
  function getUnsheetedParcels() {
    const sheeted = new Set();
    (state.isfSheets || []).forEach((s) => (s.parcelCodes || []).forEach((c) => sheeted.add(c)));
    return (state.batches || []).filter(
      (b) =>
        !b.archivedAt &&
        !sheeted.has(b.code) &&
        (state.entries || []).some((e) => e.orderCode === b.code && e.paymentStatus !== 'Cancelled'),
    );
  }

  /* A parcel is archived when its batch carries archivedAt (an ISO string).
     Missing or null means active — batches saved before this existed need no
     migration, they're all active. */
  function isArchived(code) {
    const batch = (state.batches || []).find((b) => b.code === code);
    return Boolean(batch && batch.archivedAt);
  }

  function getActiveBatches() {
    return (state.batches || []).filter((b) => !b.archivedAt);
  }

  function getArchivedBatches() {
    return (state.batches || []).filter((b) => Boolean(b.archivedAt));
  }

  /* Archive or unarchive whole parcels in a single state save. Returns the
     codes that actually changed (skips ones already in the target state). */
  function archiveBatches(codes) {
    const changed = [];
    (codes || []).forEach((code) => {
      const batch = (state.batches || []).find((b) => b.code === code);
      if (batch && !batch.archivedAt) { batch.archivedAt = new Date().toISOString(); changed.push(code); }
    });
    if (changed.length) persist();
    return changed;
  }

  function unarchiveBatches(codes) {
    const changed = [];
    (codes || []).forEach((code) => {
      const batch = (state.batches || []).find((b) => b.code === code);
      if (batch && batch.archivedAt) { delete batch.archivedAt; changed.push(code); }
    });
    if (changed.length) persist();
    return changed;
  }

  /* Parcels eligible for the ISF parcel picker: at least one non-cancelled
     entry and not already on another sheet. `sheetId` is the sheet being
     edited — its own parcels stay eligible even if archived. */
  function getParcelPickerParcels(sheetId) {
    const sheetedByOthers = new Set();
    (state.isfSheets || []).forEach((s) => {
      if (s.id !== sheetId) (s.parcelCodes || []).forEach((c) => sheetedByOthers.add(c));
    });
    const ownCodes = new Set(((state.isfSheets || []).find((s) => s.id === sheetId) || {}).parcelCodes || []);
    const entries = state.entries || [];
    const available = [];
    const archived = [];
    (state.batches || []).forEach((b) => {
      const hasEntries = entries.some((e) => e.orderCode === b.code && e.paymentStatus !== 'Cancelled');
      if (!hasEntries || sheetedByOthers.has(b.code)) return;
      const item = { code: b.code, prefix: b.prefix, archived: Boolean(b.archivedAt), onSheet: ownCodes.has(b.code) };
      (item.archived ? archived : available).push(item);
    });
    return { available, archived };
  }

  function isSheetFullyPaid(sheetId) {
    const sheet = (state.isfSheets || []).find((s) => s.id === sheetId);
    const codes = sheet ? new Set(sheet.parcelCodes || []) : null;
    if (!codes || !codes.size) return false;
    const entries = (state.entries || []).filter((e) => codes.has(e.orderCode) && e.paymentStatus !== 'Cancelled');
    // A sheet is fully paid when every non-cancelled entry covering it is paid.
    // Sheet row status ('Pending' by default) is the per-buyer ISF payment mark,
    // not the order payment status this function is meant to detect.
    return entries.length > 0 && entries.every((e) => e.paymentStatus === 'Paid');
  }

  /* Buyer's ISF (international shipping fee) total from the newest ISF sheet that
     covers this entry's parcel. Locked sheets use their frozen snapshot. Pure
     logic over current state — no storage writes, no DOM. */
  function getBuyerIsfFee(entry) {
    const entries = state.entries || [];
    const sheet = (state.isfSheets || []).find((s) => (s.parcelCodes || []).includes(entry.orderCode));
    if (!sheet) return { status: 'none' };
    const view = sheet.locked && sheet.snapshot ? sheet.snapshot : computeIsfSheet(sheet, entries);
    const row = view.rows.find((r) => r.key === normalizeUsername(entry.username));
    if (!row) return { status: 'none' };
    if (row.rates.some((rate) => rate.qty > 0 && rate.boxTotal === null)) return { status: 'incomplete' };
    return { status: 'ok', total: row.total, sheetTitle: sheet.title };
  }

  function formatOrderCode(prefixObj, number = prefixObj.nextNumber) {
    return `${prefixObj.prefix}-${String(number).padStart(prefixObj.padding || 3, '0')}`;
  }

  function nextCodeFor(prefixKey) {
    const prefix = state.settings.prefixes.find((p) => p.prefix === prefixKey);
    if (!prefix) return null;
    let number = Math.max(1, Math.floor(Number(prefix.nextNumber)) || 1);
    let code = formatOrderCode(prefix, number);
    let guard = 0;
    while (state.batches.some((b) => b.code === code)) {
      number += 1;
      code = formatOrderCode(prefix, number);
      if (++guard > 10000) return null; // never spin forever on a corrupt nextNumber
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
    const number = parseInt(String(code).split('-').pop(), 10);
    if (!Number.isFinite(number) || number < 1) return null;
    state.batches.push({ code, prefix: prefixKey, createdAt: Date.now(), dop: '', postLink: '', description: '', parcelStatus: 'Secured' });
    prefix.nextNumber = number + 1;
    state.currentBatch = code;
    persist();
    return code;
  }

  function setCurrentBatch(code) {
    if (code === null || code === undefined) {
      if (state.currentBatch !== null) { state.currentBatch = null; persist(); }
      return;
    }
    if (state.batches.some((b) => b.code === code)) {
      state.currentBatch = code;
      persist();
    }
  }

  function getBatch(code) {
    const batch = state.batches.find((b) => b.code === code);
    return batch ? clone(batch) : null;
  }

  /* How many buyer entries currently carry this Order Code. */
  function getBatchEntryCount(code) {
    return (state.entries || []).filter((e) => e.orderCode === code).length;
  }

  /* The parcel's status, shared by every buyer entry of this Order Code.
     Falls back to 'Secured' when the parcel or its status is missing. */
  function getParcelStatus(entry) {
    const batch = entry && state.batches.find((b) => b.code === entry.orderCode);
    return batch && batch.parcelStatus !== undefined ? batch.parcelStatus : 'Secured';
  }

  /* Set a parcel's payment deadline: '' or a real 'YYYY-MM-DD' date.
     Returns false for an unknown parcel or an invalid date. */
  function setBatchDop(code, dop) {
    const batch = state.batches.find((b) => b.code === code);
    if (!batch) return false;
    if (dop !== '' && !isIsoDate(dop)) return false;
    batch.dop = dop;
    persist();
    return true;
  }

  /* Validate a Discord product-post link: https://discord.com/channels/<server>/<channel>/<message>
     (ptb/canary and app subdomains also allowed). '' clears the link. */
  const POST_LINK_RE = /^https:\/\/((ptb\.|canary\.)?discord(app)?\.com)\/channels\/(\d+|@me)\/\d+\/\d+\/?$/;

  /* Set a parcel's Discord product-post link: '' or a Discord message URL.
     Returns false for an unknown parcel or a non-Discord URL. */
  function setBatchPostLink(code, url) {
    const batch = state.batches.find((b) => b.code === code);
    if (!batch) return false;
    const value = String(url ?? '').trim();
    if (value !== '' && !POST_LINK_RE.test(value)) return false;
    batch.postLink = value;
    persist();
    return true;
  }

  /* Set a parcel's description: '' or up to 1000 characters of text.
     Returns false only for an unknown parcel. */
  function setBatchDescription(code, text) {
    const batch = state.batches.find((b) => b.code === code);
    if (!batch) return false;
    batch.description = String(text ?? '').trim().slice(0, 1000);
    persist();
    return true;
  }

  /* Set a parcel's fee: number or numeric string, blank → 0. Rejects negative
     and non-numeric values (false). Rounded to 2 decimals, capped at 1,000,000. */
  function setBatchFee(code, amount) {
    const batch = state.batches.find((b) => b.code === code);
    if (!batch) return false;
    if (amount === '' || amount === null || amount === undefined) { batch.fee = 0; persist(); return true; }
    const num = Number(amount);
    if (!Number.isFinite(num) || num < 0) return false;
    batch.fee = Math.min(round2(num), 1000000);
    persist();
    return true;
  }

  /* Set a parcel's status: one of PARCEL_STATUSES. The same status is written
     onto every buyer entry of this Order Code. Returns false for an unknown
     parcel or an invalid status. */
  function setBatchParcelStatus(code, status) {
    const batch = state.batches.find((b) => b.code === code);
    if (!batch || !PARCEL_STATUSES.includes(status)) return false;
    batch.parcelStatus = status;
    (state.entries || []).forEach((e) => { if (e.orderCode === code) e.parcelStatus = status; });
    persist();
    return true;
  }

  /* Delete an Order Code (parcel): its batch, every entry under it, and — when
     it was the latest number for its prefix — that number so it can be reused.
     Refuses when the code is on an ISF sheet; the caller tells the user. */
  function deleteBatch(code) {
    const batch = state.batches.find((b) => b.code === code);
    if (!batch) return { ok: false, reason: 'not_found' };
    if ((state.isfSheets || []).some((sheet) => (sheet.parcelCodes || []).includes(code))) {
      return { ok: false, reason: 'on_isf_sheet' };
    }
    const entries = (state.entries || []).filter((e) => e.orderCode === code);
    state.entries = state.entries.filter((e) => e.orderCode !== code);
    state.batches = state.batches.filter((b) => b.code !== code);
    if (state.currentBatch === code) {
      state.currentBatch = state.batches.length ? state.batches[state.batches.length - 1].code : null;
    }
    const number = parseInt(String(code).split('-').pop(), 10);
    const prefix = state.settings.prefixes.find((p) => p.prefix === batch.prefix);
    if (prefix && Number.isFinite(number) && number === prefix.nextNumber - 1) prefix.nextNumber = number;
    persist();
    return { ok: true, removedEntries: entries.length };
  }

  function addEntry(data) {
    /* Parcel status is per Order Code: the parcel's status always wins, any
       incoming parcelStatus is ignored. */
    const batch = state.batches.find((b) => b.code === data.orderCode);
    const parcelStatus = batch && batch.parcelStatus !== undefined ? batch.parcelStatus : 'Secured';
    const entry = {
      id: `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      orderCode: data.orderCode,
      username: data.username,
      items: (data.items || []).map((i) => ({ ...i, isfType: i.isfType === undefined ? 'pc' : i.isfType })),
      paymentStatus: data.paymentStatus,
      parcelStatus,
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
    /* The parcel's status always wins: any incoming parcelStatus is ignored. */
    const batch = state.batches.find((b) => b.code === entry.orderCode);
    entry.username = data.username;
    entry.items = (data.items || []).map((i) => ({ ...i, isfType: i.isfType === undefined ? 'pc' : i.isfType }));
    entry.paymentStatus = data.paymentStatus;
    entry.parcelStatus = batch && batch.parcelStatus !== undefined ? batch.parcelStatus : 'Secured';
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
    /* Moving parcels means taking the target parcel's status. */
    const target = state.batches.find((b) => b.code === targetCode);
    entry.parcelStatus = target && target.parcelStatus !== undefined ? target.parcelStatus : 'Secured';
    persist();
    return true;
  }

  function savePrefixes(list) {
    state.settings.prefixes = list.map((p) => ({
      ...p,
      nextNumber: Math.max(1, Math.floor(Number(p.nextNumber)) || 1),
    }));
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
        isfSheets: clone(state.isfSheets),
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
        isfSheets: Array.isArray(data.isfSheets) ? clone(data.isfSheets) : [],
      };
      migrate(state);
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
    ISF_STATUSES,
    DEFAULT_TEMPLATE,
    TEMPLATE_PLACEHOLDERS,
    entryTotal,
    itemCount,
    formatDate,
    formatPaymentMethods,
    renderDiscordTemplate,
    DISCORD_TEMPLATE_PLACEHOLDERS,
    DEFAULT_DISCORD_TEMPLATE,
    computeIsfSheet,
    normalizeUsername,
    getEntries: () => clone(state.entries),
    getEntry: (id) => clone(state.entries.find((e) => e.id === id) || null),
    getBatches: () => clone(state.batches),
    getBatch,
    getBatchEntryCount,
    getParcelStatus,
    getCurrentBatch: () => state.currentBatch,
    getSettings: () => clone(state.settings),
    getPrefixes,
    getDefaultPrefix,
    getIsfTypes,
    addIsfType,
    deleteIsfType,
    getMembers,
    getDefaultMembers,
    setMembers,
    memberForItem,
    formatOrderCode,
    previewCode,
    createBatch,
    setCurrentBatch,
    setBatchDop,
    setBatchPostLink,
    setBatchDescription,
    setBatchFee,
    setBatchParcelStatus,
    getBatchFee,
    getEntryFee,
    entryTotalWithFee,
    getBuyerFee,
    deleteBatch,
    addEntry,
    updateEntry,
    deleteEntry,
    updateSettings,
    savePrefixes,
    setDefaultPrefix,
    moveEntry,
    getIsfSheets,
    getIsfSheet,
    createIsfSheet,
    updateIsfSheet,
    deleteIsfSheet,
    setIsfRow,
    setIsfRate,
    lockIsfSheet,
    unlockIsfSheet,
    setIsfSharing,
    setIsfAnnouncedAt,
    regenerateIsfShareToken,
    getUnsheetedParcels,
    getBuyerIsfFee,
    isArchived,
    getActiveBatches,
    getArchivedBatches,
    archiveBatches,
    unarchiveBatches,
    getParcelPickerParcels,
    isSheetFullyPaid,
    exportBackup,
    importBackup,
    reset,
    whenSaved,
    get ready() { return ready; },
    reload,
    showServerUnavailable,
    whenReady,
  };
})();