import * as assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Loads public/js/data.js as a script in Node. data.js only touches browser
// globals (document, localStorage, fetch) inside methods, never at module
// top-level, so stubbing them here is enough to evaluate the source safely.
// Capture the store instance via a property so renderDiscordTemplate is
// reachable from the test (it is returned from the SparkzStore factory).
const modulePath = new URL('../public/js/data.js', import.meta.url);
const source = readFileSync(fileURLToPath(modulePath), 'utf8');

globalThis.window = globalThis;
globalThis.document = {
  body: { textContent: '', appendChild: () => {} },
  hidden: false,
  querySelector: () => null,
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

globalThis.eval(source.replace(/^const SparkzStore = /m, 'globalThis.__testStore = '));
const store = globalThis.__testStore;
const { renderDiscordTemplate, DISCORD_TEMPLATE_PLACEHOLDERS, DEFAULT_DISCORD_TEMPLATE, formatPaymentMethods } = store;

const values = {
  '{sheet_title}': 'November shipment',
  '{due_date}': 'NOVEMBER 28, 2026, 11:59 pm',
  '{dop}': '2026-11-28',
  '{parcels}': 'KR2-001, KR2-002',
  '{payment_methods}': 'GCash — Juan Dela Cruz — 09123456789',
  '{sheet_link}': 'https://example.com/isf/abc123',
};

// documented placeholder set
assert.deepStrictEqual(
  DISCORD_TEMPLATE_PLACEHOLDERS,
  ['{sheet_title}', '{due_date}', '{dop}', '{parcels}', '{payment_methods}', '{sheet_link}'],
  'documented placeholder list',
);

// default template is a non-empty string using the spec placeholders
assert.ok(typeof DEFAULT_DISCORD_TEMPLATE === 'string' && DEFAULT_DISCORD_TEMPLATE.length > 0);
for (const key of ['{parcels}', '{due_date}', '{sheet_link}', '{payment_methods}']) {
  assert.ok(DEFAULT_DISCORD_TEMPLATE.includes(key), `default template includes ${key}`);
}

// full replacement with all values
const rendered = renderDiscordTemplate(DEFAULT_DISCORD_TEMPLATE, values);
for (const key of ['{parcels}', '{due_date}', '{sheet_link}', '{payment_methods}']) {
  assert.ok(!rendered.includes(key), `no unreplaced ${key}`);
  assert.ok(rendered.includes(values[key]), `${key} replaced with its value`);
}

// placeholders in the documented set but not in the values object pass through unchanged
const missing = renderDiscordTemplate('{sheet_title} — {due_date}', { '{sheet_title}': 'X' });
assert.equal(missing, 'X — {due_date}');

// partial values: placeholders without a value pass through unchanged
const partial = renderDiscordTemplate('{sheet_title} — {missing_key} — {dop}', { '{sheet_title}': 'X' });
assert.equal(partial, 'X — {missing_key} — {dop}');

// unknown placeholders (not in the documented set) pass through unchanged
const unknown = renderDiscordTemplate('Hello {not_a_placeholder}!', values);
assert.equal(unknown, 'Hello {not_a_placeholder}!');

// duplicate occurrences of a placeholder are all replaced
const dupes = renderDiscordTemplate('{sheet_title} and {sheet_title}', values);
assert.equal(dupes, 'November shipment and November shipment');

// null / undefined values become empty strings
const empties = renderDiscordTemplate('{sheet_title}|{due_date}', { '{sheet_title}': null, '{due_date}': undefined });
assert.equal(empties, '|');

// null / undefined template falls back to empty string
assert.equal(renderDiscordTemplate(null, values), '');
assert.equal(renderDiscordTemplate(undefined, values), '');

// non-string template is stringified
assert.equal(renderDiscordTemplate(12345, values), '12345');

// formatPaymentMethods: enabled methods only, one per line, "—" if none
assert.equal(
  formatPaymentMethods({ paymentMethods: [] }),
  '—',
  'no methods -> em dash'
);
assert.equal(
  formatPaymentMethods({ paymentMethods: [
    { name: 'GCash', accountName: 'Juan', accountNumber: '09123456789', enabled: true },
    { name: 'Maya', accountName: 'Maria', accountNumber: '09987654321', enabled: false },
  ] }),
  'GCash — Juan — 09123456789',
  'enabled methods only, one per line'
);
assert.equal(
  formatPaymentMethods({ paymentMethods: [
    { name: 'GCash', accountName: 'Juan', accountNumber: '09123456789', enabled: true },
    { name: 'Maya', accountName: 'Maria', accountNumber: '09987654321', enabled: true },
  ] }),
  'GCash — Juan — 09123456789\nMaya — Maria — 09987654321',
  'multiple enabled methods joined with newline'
);
assert.equal(formatPaymentMethods({}), '—', 'no settings -> em dash');
assert.equal(formatPaymentMethods(undefined), '—', 'undefined settings -> em dash');

delete globalThis.__testStore;
console.log('tests/discord-template.mjs: all assertions passed');
