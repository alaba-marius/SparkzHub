const ITERATIONS = 100000; // Workers maximum for PBKDF2
const SESSION_MAX_AGE = 2592000; // 30 days in seconds
const COOKIE_NAME = 'sz_session';
const LOGIN_PATHS = ['/login', '/login.html'];
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 5;
// Dummy salt (hex) used when a username is unknown, so a missing-admin failure
// does the same PBKDF2 work as a wrong-password failure.
const DUMMY_SALT_HEX = '00000000000000000000000000000000';

/* Shared ISF calculation (same module the app uses), so public share links
   render exactly what the ISF page computes. */
import { computeIsfView } from '../public/js/isf-calc.js';

const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{22,64}$/;
/* Public read-only ISF routes: 60 requests per minute per IP, per worker
   instance. Simple in-memory limiter — enough to make probing/scraping costly
   without any new tables. */
const PUBLIC_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const PUBLIC_RATE_LIMIT_MAX = 60;
const publicRateLimit = new Map(); // ip -> { count, resetAt }

function publicRateLimitCheck(ip) {
  const now = Date.now();
  if (publicRateLimit.size > 500) {
    for (const [key, entry] of publicRateLimit) {
      if (entry.resetAt < now) publicRateLimit.delete(key);
    }
  }
  let entry = publicRateLimit.get(ip);
  if (!entry || now >= entry.resetAt) {
    publicRateLimit.set(ip, { count: 1, resetAt: now + PUBLIC_RATE_LIMIT_WINDOW_MS });
    return { ok: true, retryAfter: 0 };
  }
  if (entry.count >= PUBLIC_RATE_LIMIT_MAX) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  return { ok: true, retryAfter: 0 };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const lower = url.pathname.toLowerCase();

    if (lower.startsWith('/api/')) {
      return handleApi(request, env, url, lower);
    }

    // Static assets and favicon-type files are always public.
    if (
      lower.startsWith('/css/') ||
      lower.startsWith('/js/') ||
      lower.startsWith('/img/') ||
      lower === '/favicon.ico' ||
      lower.startsWith('/favicon.')
    ) {
      return env.ASSETS.fetch(request);
    }

    // Public ISF share page: /isf/<token>. No session required — the page
    // itself shows a friendly 404 when the token is invalid or sharing is off.
    if (lower.startsWith('/isf/')) return handlePublicIsfPage(request, env, url);

    const session = await getSession(request, env);

    if (LOGIN_PATHS.includes(lower)) {
      if (session) return redirectTo(url.origin + '/');
      return env.ASSETS.fetch(new Request(url.origin + '/login'));
    }

    if (!session) return redirectTo(url.origin + '/login');
    return env.ASSETS.fetch(request);
  },
};

async function handleApi(request, env, url, lower) {
  // Every non-GET /api request needs an Origin header matching the request host.
  if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) {
    return json({ error: 'forbidden' }, 403);
  }

  if (lower === '/api/health') {
    const { results } = await env.DB.prepare(
      "select value from app_meta where key = 'schema_version'"
    ).all();
    return json({
      ok: true,
      schema_version: results.length ? results[0].value : null,
      time: new Date().toISOString(),
    });
  }

  if (lower === '/api/login') {
    if (request.method === 'POST') return handleLogin(request, env, url);
  } else if (lower === '/api/logout') {
    if (request.method === 'POST') return handleLogout(request, env, url);
  } else if (lower === '/api/me') {
    if (request.method === 'GET') return handleMe(request, env);
  } else if (lower === '/api/state') {
    return handleState(request, env);
  }

  /* Public read-only ISF share routes — no session required. Every lookup
     failure returns the same generic 404 so nothing can be probed. */
  if (lower.startsWith('/api/public/')) {
    return handlePublicApi(request, env, url, lower);
  }

  // Every other /api endpoint needs a valid, unexpired session.
  const session = await getSession(request, env);
  if (!session) return json({ error: 'unauthorized' }, 401);

  if (lower === '/api/backups') {
    if (request.method === 'GET') return handleBackupsList(env);
    if (request.method === 'POST') return handleBackupsCreate(request, env, session);
    return json({ error: 'method_not_allowed' }, 405);
  }

  if (lower.startsWith('/api/backups/')) {
    const tail = lower.slice('/api/backups/'.length).split('/');
    const idRaw = tail[0] ?? '';
    if (!/^\d+$/.test(idRaw)) return json({ error: 'bad_request' }, 400);
    const id = Number(idRaw);
    if (tail.length === 1) {
      if (request.method === 'GET') return handleBackupsGet(env, id);
      return json({ error: 'method_not_allowed' }, 405);
    }
    if (tail.length === 2 && tail[1] === 'restore') {
      if (request.method === 'POST') return handleBackupsRestore(request, env, session, id);
      return json({ error: 'method_not_allowed' }, 405);
    }
    return json({ error: 'not_found' }, 404);
  }

  if (lower === '/api/photos' || lower.startsWith('/api/photos/')) {
    return handlePhotos(request, env, session, url);
  }

  if (lower === '/api/discord') {
    if (request.method === 'GET') return handleDiscordGet(env);
    if (request.method === 'PUT') return handleDiscordPut(request, env, session);
    if (request.method === 'DELETE') return handleDiscordDelete(env, session);
    return json({ error: 'method_not_allowed' }, 405);
  }

  if (lower === '/api/discord/test') {
    if (request.method === 'POST') return handleDiscordTest(request, env, session);
    return json({ error: 'method_not_allowed' }, 405);
  }

  if (lower === '/api/discord/post') {
    if (request.method === 'POST') return handleDiscordPost(request, env, session);
    return json({ error: 'method_not_allowed' }, 405);
  }

  return json({ error: 'not_found' }, 404);
}

async function handleLogin(request, env, url) {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return json({ error: 'forbidden' }, 403);
  }

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const now = new Date().toISOString();
  const windowStart = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString();

  const attemptRow = await env.DB.prepare(
    'select count(*) as c from login_attempts where ip = ? and at > ?'
  ).bind(ip, windowStart).first();
  if (Number(attemptRow?.c) > RATE_LIMIT_MAX_FAILURES) {
    return json({ error: 'too_many_attempts' }, 429);
  }

  let username = '';
  let password = '';
  try {
    const body = await request.json();
    if (typeof body.username === 'string') username = body.username;
    if (typeof body.password === 'string') password = body.password;
  } catch {
    // malformed body: treated as a failed credential check below
  }

  const adminCount = await env.DB.prepare('select count(*) as c from admins').first();
  const isEmpty = Number(adminCount?.c) === 0;

  let admin = null;
  if (
    isEmpty &&
    constantTimeEqual(username.toLowerCase(), (env.ADMIN_USERNAME || '').toLowerCase()) &&
    constantTimeEqual(password, env.ADMIN_PASSWORD || '')
  ) {
    // First-admin bootstrap: create the admin from env.ADMIN_PASSWORD, then log in.
    const salt = randomBytes(16);
    const passwordHash = await pbkdf2Sha256(password, salt, ITERATIONS);
    await env.DB.prepare(
      'insert into admins (username, password_hash, password_salt, iterations, created_at) values (?, ?, ?, ?, ?)'
    ).bind(username, passwordHash, hex(salt), ITERATIONS, now).run();
    const row = await env.DB.prepare('select id from admins where username = ?').bind(username).first();
    admin = { id: row.id, username };
  } else {
    admin = await env.DB.prepare(
      'select id, username, password_hash, password_salt, iterations from admins where username = ?'
    ).bind(username).first();
    if (admin) {
      const providedHash = await pbkdf2Sha256(password, hexToBytes(admin.password_salt), admin.iterations);
      if (!constantTimeEqual(providedHash, admin.password_hash)) admin = null;
    } else {
      // Unknown username: do the same work so failures take similar time.
      await pbkdf2Sha256(password, hexToBytes(DUMMY_SALT_HEX), ITERATIONS);
    }
  }

  if (!admin) {
    await env.DB.prepare('insert into login_attempts (ip, at) values (?, ?)').bind(ip, now).run();
    return json({ error: 'invalid_credentials' }, 401);
  }

  return createSession(env, admin, request, url);
}

async function createSession(env, admin, request, url) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const token = hex(randomBytes(32));

  await env.DB.prepare('delete from login_attempts where ip = ?').bind(ip).run();
  await env.DB.prepare('delete from sessions where expires_at <= ?').bind(now).run();
  await env.DB.prepare(
    'insert into sessions (token_hash, admin_id, created_at, expires_at) values (?, ?, ?, ?)'
  ).bind(await sha256Hex(token), admin.id, now, expiresAt).run();

  return json(
    { ok: true, username: admin.username },
    200,
    { 'set-cookie': cookieString(token, url) }
  );
}

async function handleLogout(request, env, url) {
  const token = getCookie(request.headers.get('cookie'), COOKIE_NAME);
  if (token) {
    await env.DB.prepare('delete from sessions where token_hash = ?').bind(await sha256Hex(token)).run();
  }
  return json({ ok: true }, 200, { 'set-cookie': cookieString('', url, 0) });
}

async function handleMe(request, env) {
  const session = await getSession(request, env);
  if (!session) return json({ error: 'unauthorized' }, 401);
  return json({ username: session.username });
}

async function handleState(request, env) {
  const session = await getSession(request, env);
  if (!session) return json({ error: 'unauthorized' }, 401);

  if (request.method === 'GET') return handleStateGet(env);
  if (request.method === 'PUT') return handleStatePut(request, env, session);
  return json({ error: 'method_not_allowed' }, 405);
}

async function handleStateGet(env) {
  const row = await env.DB.prepare(
    'select state_json, revision, updated_at, updated_by from app_state where id = 1'
  ).first();
  if (!row) return json({ revision: 0, state: null });
  return json({
    revision: row.revision,
    state: JSON.parse(stateJsonText(row.state_json)),
    updated_at: row.updated_at,
    updated_by: row.updated_by,
  });
}

async function handleStatePut(request, env, session) {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return json({ error: 'bad_request' }, 400);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  if (!Number.isInteger(body?.baseRevision) || body.baseRevision < 0) {
    return json({ error: 'bad_request' }, 400);
  }

  const state = body.state;
  if (
    state === null ||
    typeof state !== 'object' ||
    Array.isArray(state) ||
    state.settings === null ||
    typeof state.settings !== 'object' ||
    typeof state.settings.version !== 'number'
  ) {
    return json({ error: 'bad_request' }, 400);
  }

  const stateJson = JSON.stringify(state);
  if (new TextEncoder().encode(stateJson).length > 1500000) {
    return json({ error: 'too_large' }, 413);
  }

  // Automatic backup of the current state before applying the update. A backup
  // problem must never block saving.
  if (body.baseRevision > 0) {
    try {
      await maybeAutoBackup(env, session);
    } catch {
      // continue with the normal save
    }
  }

  const now = new Date().toISOString();

  let result;
  if (body.baseRevision === 0) {
    // Insert only when no row exists yet; first write becomes revision 1.
    result = await env.DB.prepare(
      'insert into app_state (id, state_json, revision, updated_at, updated_by) ' +
      'select 1, ?, 1, ?, ? where not exists (select 1 from app_state where id = 1)'
    ).bind(stateJson, now, session.username).run();
  } else {
    result = await env.DB.prepare(
      'update app_state set state_json = ?, revision = revision + 1, updated_at = ?, updated_by = ? ' +
      'where id = 1 and revision = ?'
    ).bind(stateJson, now, session.username, body.baseRevision).run();
  }

  if (result.meta.changes === 1) {
    return json({ ok: true, revision: body.baseRevision === 0 ? 1 : body.baseRevision + 1 });
  }

  const row = await env.DB.prepare(
    'select state_json, revision from app_state where id = 1'
  ).first();
  const current = row
    ? { revision: row.revision, state: JSON.parse(row.state_json) }
    : { revision: 0, state: null };
  return json({ error: 'conflict', revision: current.revision, state: current.state }, 409);
}

/* ---------- Backups ---------- */

const BACKUP_RETENTION_DAYS = 30;
const BACKUP_DAY_RETENTION_DAYS = 3;
const BACKUP_AUTO_HOURS = 1;

/* Keep the most recent backup per calendar day for the last 3 days, and nothing
   older than 30 days. Runs right after a backup insert. */
async function retainBackups(env) {
  const now = new Date();
  const thirtyDaysAgo = new Date(now - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare('delete from backups where created_at < ?').bind(thirtyDaysAgo).run();

  const threeDaysAgo = new Date(now - BACKUP_DAY_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    'delete from backups where created_at < ? and id not in ' +
    '(select max(id) from backups where created_at < ? group by substr(created_at, 1, 10))'
  ).bind(threeDaysAgo, threeDaysAgo).run();
}

/* Back up the current (previous) app_state at most once per hour, before an
   update is applied. Only when a row already exists. */
async function maybeAutoBackup(env, session) {
  const row = await env.DB.prepare('select state_json, revision from app_state where id = 1').first();
  if (!row) return;

  const newest = await env.DB.prepare('select created_at from backups order by created_at desc limit 1').first();
  if (newest) {
    const created = new Date(newest.created_at).getTime();
    if (Number.isFinite(created) && Date.now() - created <= BACKUP_AUTO_HOURS * 60 * 60 * 1000) return;
  }

  const createdAt = new Date().toISOString();
  const size = new TextEncoder().encode(row.state_json).length;
  await env.DB.prepare(
    'insert into backups (created_at, kind, revision, size, created_by, state_json) values (?, ?, ?, ?, ?, ?)'
  ).bind(createdAt, 'auto', row.revision, size, session.username, row.state_json).run();

  try {
    await retainBackups(env);
  } catch {
    // retention must not fail the save
  }
}

async function handleBackupsList(env) {
  const { results } = await env.DB.prepare(
    'select id, created_at, kind, revision, size, created_by from backups order by created_at desc limit 100'
  ).all();
  return json({ backups: results });
}

async function handleBackupsCreate(request, env, session) {
  const row = await env.DB.prepare('select state_json, revision from app_state where id = 1').first();
  if (!row) return json({ error: 'no_data' }, 409);

  const createdAt = new Date().toISOString();
  const size = new TextEncoder().encode(row.state_json).length;
  const result = await env.DB.prepare(
    'insert into backups (created_at, kind, revision, size, created_by, state_json) values (?, ?, ?, ?, ?, ?)'
  ).bind(createdAt, 'manual', row.revision, size, session.username, row.state_json).run();

  try {
    await retainBackups(env);
  } catch {
    // retention must not fail the backup
  }

  return json({ ok: true, id: Number(result.meta.last_row_id), created_at: createdAt });
}

async function handleBackupsGet(env, id) {
  const row = await env.DB.prepare(
    'select id, created_at, revision, state_json from backups where id = ?'
  ).bind(id).first();
  if (!row) return json({ error: 'not_found' }, 404);

  const body = {
    app: 'sparkz-hub',
    exportedAt: row.created_at,
    revision: row.revision,
    state: JSON.parse(stateJsonText(row.state_json)),
  };
  const date = row.created_at.slice(0, 10);
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'content-disposition': `attachment; filename="sparkz-backup-${date}-${row.id}.json"`,
      'cache-control': 'no-store',
    },
  });
}

async function handleBackupsRestore(request, env, session, id) {
  const backup = await env.DB.prepare('select state_json from backups where id = ?').bind(id).first();
  if (!backup) return json({ error: 'not_found' }, 404);

  let state;
  try {
    state = JSON.parse(backup.state_json);
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  if (
    state === null ||
    typeof state !== 'object' ||
    Array.isArray(state) ||
    state.settings === null ||
    typeof state.settings !== 'object' ||
    typeof state.settings.version !== 'number'
  ) {
    return json({ error: 'bad_request' }, 400);
  }

  const stateJson = JSON.stringify(state);
  const now = new Date().toISOString();

  const current = await env.DB.prepare('select state_json, revision from app_state where id = 1').first();
  const statements = [];
  if (current) {
    const size = new TextEncoder().encode(current.state_json).length;
    statements.push(env.DB.prepare(
      'insert into backups (created_at, kind, revision, size, created_by, state_json) values (?, ?, ?, ?, ?, ?)'
    ).bind(now, 'pre-restore', current.revision, size, session.username, current.state_json));
    statements.push(env.DB.prepare(
      'update app_state set state_json = ?, revision = revision + 1, updated_at = ?, updated_by = ? where id = 1'
    ).bind(stateJson, now, session.username));
  } else {
    statements.push(env.DB.prepare(
      'insert into app_state (id, state_json, revision, updated_at, updated_by) values (1, ?, 1, ?, ?)'
    ).bind(stateJson, now, session.username));
  }

  await env.DB.batch(statements);
  return json({ ok: true, revision: current ? current.revision + 1 : 1 });
}

async function getSession(request, env) {
  const token = getCookie(request.headers.get('cookie'), COOKIE_NAME);
  if (!token) return null;
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    'select a.username from sessions s join admins a on a.id = s.admin_id where s.token_hash = ? and s.expires_at > ?'
  ).bind(await sha256Hex(token), now).first();
  return row ? { username: row.username } : null;
}

function getCookie(cookieHeader, name) {
  const match = (cookieHeader || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
  return match ? match[1] : null;
}

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

function cookieString(token, url, maxAge = SESSION_MAX_AGE) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}

function redirectTo(location) {
  return new Response(null, { status: 302, headers: { location } });
}

function hex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(text) {
  return new Uint8Array(text.match(/[0-9a-f]{2}/gi).map((h) => parseInt(h, 16)));
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return hex(digest);
}

async function pbkdf2Sha256(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256
  );
  return hex(bits);
}

function randomBytes(n) {
  const bytes = new Uint8Array(n);
  crypto.getRandomValues(bytes);
  return bytes;
}

function constantTimeEqual(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  const len = Math.min(x.length, y.length);
  for (let i = 0; i < len; i += 1) diff |= x[i] ^ y[i];
  return diff === 0;
}

/* ---------- Parcel photos (own table, not app state) ---------- */

/* Validate the order code from the URL path. Case-sensitive, 1-40 chars. */
function validatePhotoCode(code) {
  return /^[A-Za-z0-9_-]{1,40}$/.test(code);
}

/* Encode raw bytes as base64 in chunks so large buffers do not overflow
   the call stack (String.fromCharCode.apply would). Never logs image data. */
function base64Encode(bytes) {
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return btoa(chunks.join(''));
}

async function handlePhotos(request, env, session, url) {
  const pathname = url.pathname;

  if (pathname === '/api/photos') {
    if (request.method === 'GET') return handlePhotosList(env);
    return json({ error: 'method_not_allowed' }, 405);
  }

  const match = pathname.match(/^\/api\/photos\/([^/]+)$/);
  if (!match) return json({ error: 'not_found' }, 404);
  let code;
  try {
    code = decodeURIComponent(match[1]);
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  if (!validatePhotoCode(code)) return json({ error: 'bad_request' }, 400);

  if (request.method === 'GET') return handlePhotoGet(request, env, code);
  if (request.method === 'PUT') return handlePhotoPut(request, env, code, session);
  if (request.method === 'DELETE') return handlePhotoDelete(env, code);
  return json({ error: 'method_not_allowed' }, 405);
}

async function handlePhotosList(env) {
  const { results } = await env.DB.prepare(
    'select order_code, mime, size, width, height, updated_at from parcel_photos order by order_code'
  ).all();
  return json({ photos: results });
}

async function handlePhotoGet(request, env, code) {
  const row = await env.DB.prepare(
    'select mime, data_b64, updated_at from parcel_photos where order_code = ?'
  ).bind(code).first();
  if (!row) return json({ error: 'not_found' }, 404);

  const etag = `"${row.updated_at}"`;
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, {
      status: 304,
      headers: { etag, 'cache-control': 'private, max-age=3600' },
    });
  }

  let bytes;
  try {
    const b64 = typeof row.data_b64 === 'string' ? row.data_b64 : new TextDecoder().decode(row.data_b64);
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch {
    return json({ error: 'not_found' }, 404);
  }

  return new Response(bytes, {
    status: 200,
    headers: {
      'content-type': row.mime,
      'cache-control': 'private, max-age=3600',
      etag,
    },
  });
}

async function handlePhotoPut(request, env, code, session) {
  const contentType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
    return json({ error: 'unsupported_type' }, 415);
  }

  let body;
  try {
    body = new Uint8Array(await request.arrayBuffer());
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  if (body.length === 0) return json({ error: 'bad_request' }, 400);
  if (body.length > 1000000) return json({ error: 'too_large' }, 413);

  const width = parsePhotoDimension(request.headers.get('x-width'));
  const height = parsePhotoDimension(request.headers.get('x-height'));

  let data_b64;
  try {
    data_b64 = base64Encode(body);
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  const now = new Date().toISOString();
  await env.DB.prepare(
    'insert or replace into parcel_photos (order_code, mime, size, width, height, data_b64, updated_at, updated_by) values (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(code, contentType, body.length, width, height, data_b64, now, session.username).run();

  return json({ ok: true, order_code: code, size: body.length, updated_at: now });
}

async function handlePhotoDelete(env, code) {
  await env.DB.prepare('delete from parcel_photos where order_code = ?').bind(code).run();
  return json({ ok: true }, 200);
}

function parsePhotoDimension(value) {
  if (value === null) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

/* ---------- Discord webhook (ISF announcements) ---------- */

/* Discord webhook URL: https://discord.com/api/webhooks/<id>/<token>
   (ptb/canary subdomains and the legacy discordapp.com host also allowed). */
const DISCORD_WEBHOOK_RE = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;

/* Allow localhost/127.0.0.1 webhooks only when DISCORD_TEST_ALLOW_LOCAL=1,
   so a fake local webhook server can be used for testing. Off by default. */
function validateDiscordWebhookUrl(value, allowLocal = false) {
  if (typeof value !== 'string') return false;
  if (DISCORD_WEBHOOK_RE.test(value)) return true;
  if (allowLocal) {
    try {
      const url = new URL(value);
      if ((url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1')
        && (url.protocol === 'http:' || url.protocol === 'https:')) {
        return true;
      }
    } catch {}
  }
  return false;
}

/* Mask a webhook URL so it can be shown in the UI without revealing the token. */
function maskWebhookUrl(url) {
  if (!url) return null;
  const last = url.slice(-6);
  return `…${last}`;
}

/* True when the URL points at localhost or a private IP range — these are
   rejected for test posts unless DISCORD_TEST_ALLOW_LOCAL is set to "1". */
function isLocalOrPrivateUrl(value) {
  try {
    const host = new URL(value).hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (host.startsWith('192.168.') || host.startsWith('10.') || host.startsWith('172.')) return true;
    return false;
  } catch {
    return true;
  }
}

async function handleDiscordGet(env) {
  const row = await env.DB.prepare('select webhook_url, channel_label from discord_config where id = 1').first();
  const url = row && typeof row.webhook_url === 'string' ? row.webhook_url : '';
  const allowLocal = (env.DISCORD_TEST_ALLOW_LOCAL || '') === '1';
  const configured = validateDiscordWebhookUrl(url, allowLocal);
  return json({
    configured,
    webhookLast4: configured ? maskWebhookUrl(url) : null,
    channelLabel: row && typeof row.channel_label === 'string' ? row.channel_label : '',
  });
}

async function handleDiscordPut(request, env, session) {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return json({ error: 'bad_request' }, 400);
  }
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }

  const webhookUrl = String(body?.webhook_url ?? '').trim();
  const channelLabel = String(body?.channel_label ?? '').trim();
  const allowLocal = (env.DISCORD_TEST_ALLOW_LOCAL || '') === '1';
  if (webhookUrl !== '' && !validateDiscordWebhookUrl(webhookUrl, allowLocal)) {
    return json({ error: 'invalid_webhook_url' }, 400);
  }

  const now = new Date().toISOString();
  await env.DB.prepare(
    'insert or replace into discord_config (id, webhook_url, channel_label, updated_at, updated_by) values (1, ?, ?, ?, ?)'
  ).bind(webhookUrl, channelLabel, now, session.username).run();

  return json({
    ok: true,
    configured: webhookUrl !== '',
    webhookLast4: webhookUrl ? maskWebhookUrl(webhookUrl) : null,
    channelLabel,
  });
}

async function handleDiscordDelete(env, session) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'insert or replace into discord_config (id, webhook_url, updated_at, updated_by) values (1, ?, ?, ?)'
  ).bind('', now, session.username).run();
  return json({ ok: true });
}

/* Send a message to the configured Discord webhook.
   mentionHere: when true, allowed_mentions includes 'everyone' and the content
   must start with @here. Returns { ok } or { error, friendly, status, retryAfter? }. */
async function postToDiscord(webhookUrl, content, mentionHere = false) {
  const MAX_LENGTH = 2000;
  if (content.length > MAX_LENGTH) {
    return { error: 'message_too_long', friendly: 'Message is over 2000 characters — Discord will not send it.', status: 400 };
  }

  const allowedMentions = mentionHere ? { parse: ['everyone'] } : { parse: [] };

  let res;
  try {
    res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content, allowed_mentions: allowedMentions }),
    });
  } catch {
    return { error: 'network_error', friendly: 'Could not reach Discord. Check the webhook URL and try again.', status: 502 };
  }

  if (res.ok) return { ok: true };

  if (res.status === 401 || res.status === 404) {
    return {
      error: 'webhook_invalid',
      friendly: 'That webhook no longer exists. Create a new one in Discord and save it in Settings.',
      status: 400,
    };
  }
  if (res.status === 429) {
    let retryAfter = 0;
    try {
      const header = res.headers.get('Retry-After');
      if (header) {
        retryAfter = Number(header);
      }
    } catch {}
    if (!retryAfter) {
      try {
        const body = await res.json();
        retryAfter = Number(body.retry_after) || 0;
      } catch {}
    }
    retryAfter = Math.ceil(retryAfter);
    return {
      error: 'rate_limited',
      friendly: retryAfter > 0
        ? `Discord is rate limiting. Try again in ${retryAfter} seconds.`
        : 'Discord is rate limiting. Try again later.',
      status: 429,
      retryAfter,
    };
  }
  return { error: `discord_${res.status}`, friendly: `Discord returned ${res.status}.`, status: res.status >= 500 ? 502 : 400 };
}

async function handleDiscordTest(request, env, session) {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return json({ error: 'bad_request' }, 400);
  }
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }

  const row = await env.DB.prepare('select webhook_url from discord_config where id = 1').first();
  const webhookUrl = row && typeof row.webhook_url === 'string' ? row.webhook_url : '';
  const allowLocal = (env.DISCORD_TEST_ALLOW_LOCAL || '') === '1';
  if (!validateDiscordWebhookUrl(webhookUrl, allowLocal)) {
    return json({ error: 'webhook_not_configured' }, 400);
  }

  /* Local/private webhooks are blocked by default so a test can't be used to
     probe internal services. Set DISCORD_TEST_ALLOW_LOCAL=1 to allow them. */
  if (isLocalOrPrivateUrl(webhookUrl) && !allowLocal) {
    return json({ error: 'local_webhook_not_allowed' }, 403);
  }

  const message = typeof body.message === 'string' && body.message.trim() !== ''
    ? body.message.trim()
    : 'Sparkz Hub Discord webhook test message.';

  const result = await postToDiscord(webhookUrl, message);
  if (result.error) return json({ error: result.error }, result.status);
  return json({ ok: true });
}

async function handleDiscordPost(request, env, session) {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    return json({ error: 'bad_request' }, 400);
  }
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad_request' }, 400); }

  const sheetId = typeof body.sheetId === 'string' ? body.sheetId.trim() : '';
  const message = typeof body.message === 'string' ? body.message : '';
  const mentionHere = Boolean(body.mentionHere);
  if (!sheetId || !message) return json({ error: 'bad_request' }, 400);

  if (mentionHere && !message.trim().startsWith('@here')) {
    return json({ error: 'bad_request', friendly: '@here mentions must start with @here.' }, 400);
  }

  const row = await env.DB.prepare('select webhook_url from discord_config where id = 1').first();
  const webhookUrl = row && typeof row.webhook_url === 'string' ? row.webhook_url : '';
  const allowLocal = (env.DISCORD_TEST_ALLOW_LOCAL || '') === '1';
  if (!validateDiscordWebhookUrl(webhookUrl, allowLocal)) {
    return json({ error: 'webhook_not_configured' }, 400);
  }

  /* Look up the sheet before posting so we never hit Discord for an unknown sheet. */
  const doc = await readAppState(env);
  if (!doc) return json({ error: 'not_found' }, 404);
  const sheet = (doc.state.isfSheets || []).find((s) => s.id === sheetId);
  if (!sheet) return json({ error: 'not_found' }, 404);

  if (isLocalOrPrivateUrl(webhookUrl) && !allowLocal) {
    return json({ error: 'local_webhook_not_allowed', friendly: 'Local webhooks are not allowed.' }, 403);
  }

  /* Post to Discord first. If Discord accepts, record the announcement in app state. */
  const result = await postToDiscord(webhookUrl, message, mentionHere);
  if (result.error) {
    return json({ error: result.friendly || result.error, recorded: false }, result.status);
  }

  /* Mark the sheet as announced in app state (revision-checked save). Never fail the post
     because of this: if recording fails, return ok:true with recorded:false. */
  let recorded = false;
  let announcedAt = null;
  try {
    const now = new Date().toISOString();
    recorded = await announceIsfInState(env, sheetId, now);
    announcedAt = recorded ? now : null;
  } catch {
    // Discord accepted the message; recording failure is non-fatal.
  }

  return json({
    ok: true,
    recorded,
    announcedAt,
    parcelCount: (sheet && sheet.parcelCodes || []).length,
  });
}

/* Record the announcement timestamp on the sheet in app state, using the same
   revision-checked save as /api/state. Returns true on success, false on conflict
   or if the sheet isn't found. Never throws. */
async function announceIsfInState(env, sheetId, announcedAt) {
  const doc = await readAppState(env);
  if (!doc) return false;
  const sheets = doc.state.isfSheets || [];
  const sheet = sheets.find((s) => s.id === sheetId);
  if (!sheet) return false;
  sheet.announcedAt = announcedAt;

  const now = new Date().toISOString();
  const current = await env.DB.prepare('select revision from app_state where id = 1').first();
  const baseRevision = current ? current.revision : 0;
  const stateJson = JSON.stringify(doc.state);

  let result;
  if (baseRevision === 0) {
    result = await env.DB.prepare(
      'insert into app_state (id, state_json, revision, updated_at, updated_by) ' +
      'select 1, ?, 1, ?, ? where not exists (select 1 from app_state where id = 1)'
    ).bind(stateJson, now, 'system').run();
  } else {
    result = await env.DB.prepare(
      'update app_state set state_json = ?, revision = revision + 1, updated_at = ?, updated_by = ? ' +
      'where id = 1 and revision = ?'
    ).bind(stateJson, now, 'system', baseRevision).run();
  }
  return result.meta.changes === 1;
}


/* Long month names, uppercase — same formatting the Excel export uses for its
   DOP row, plus the end-of-day deadline time. */
const LONG_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const dueText = (dop) => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dop ?? ''));
  if (!parts) return null;
  const y = Number(parts[1]);
  const m = Number(parts[2]);
  const d = Number(parts[3]);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() + 1 !== m ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return `${LONG_MONTHS[m - 1].toUpperCase()} ${d}, ${y}, 11:59 pm`;
};

const normalizeUsername = (username) =>
  String(username ?? '').trim().replace(/^@+/, '').toLowerCase();

/* Round qty/ISF totals to 2 decimals; non-numbers count as zero. Same helper as
   public/js/data.js — buildPublicClaimers needs it; it was dropped by the
   Discord announcements edit. */
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

/* ---------- Public ISF share routes ---------- */

/* Read the app state document (same source as /api/state) without any session. */
async function readAppState(env) {
  const row = await env.DB.prepare('select state_json from app_state where id = 1').first();
  if (!row) return null;
  let state;
  try {
    state = JSON.parse(stateJsonText(row.state_json));
  } catch {
    return null;
  }
  return { state };
}

/* D1 hands TEXT columns back as strings in production Workers, but as a
   Uint8Array (or array-like) in local miniflare. Normalize before parsing JSON. */
const stateJsonText = (value) => {
  if (typeof value === 'string') return value;
  const bytes = value instanceof Uint8Array ? value : Uint8Array.from(value || []);
  return new TextDecoder().decode(bytes);
};

/* Order codes that currently have a photo — one small query, reused for the
   JSON payload's hasPhoto flags and the photo membership check. */
async function publicPhotoCodes(env) {
  const { results } = await env.DB.prepare('select order_code from parcel_photos').all();
  return new Set((results || []).map((row) => row.order_code));
}

/* Serves public/isf-public.html for any /isf/<token>. The shell reveals
   nothing about the token; the page calls the API and shows a friendly 404
   when the link is invalid or sharing is off. */
async function handlePublicIsfPage(request, env, url) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const limit = publicRateLimitCheck(ip);
  if (!limit.ok) {
    return json({ error: 'too_many_requests' }, 429, { 'retry-after': String(limit.retryAfter) });
  }

  /* Only /isf/<token> where the token fits the share-token regex serves the
     shell. /isf/css/x, /isf/anything, /isf/ and any other path get the identical
     generic 404 so nothing returns the HTML shell. */
  if (!/^\/isf\/[A-Za-z0-9_-]{22,64}\/?$/.test(url.pathname)) return publicNotFound();

  const res = await env.ASSETS.fetch(new Request(url.origin + '/isf-public.html'));
  return new Response(res.body, {
    status: res.status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'x-robots-tag': 'noindex, nofollow',
      'cache-control': 'no-store',
    },
  });
}

function publicNotFound() {
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not found · Sparkz Hub</title><style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;padding:2rem;color:#24262a;line-height:1.5}h1{font-size:1.5rem;margin-bottom:0.5rem}p{color:#4a4d56}</style></head><body><h1>Not found</h1><p>This link isn&rsquo;t available.</p></body></html>';
  return new Response(html, {
    status: 404,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

async function handlePublicApi(request, env, url, lower) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const limit = publicRateLimitCheck(ip);
  if (!limit.ok) {
    return json({ error: 'too_many_requests' }, 429, { 'retry-after': String(limit.retryAfter) });
  }

  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);

  /* Token is matched against the original-case path: share tokens are
     case-sensitive (base64url), so lowercasing the path would silently break
     any token containing uppercase letters. */
  const match = url.pathname.match(/^\/api\/public\/isf\/([^/]+)(?:\/photo\/([^/]+))?\/?$/);
  if (!match) return json({ error: 'not_found' }, 404);

  let token;
  try {
    token = decodeURIComponent(match[1]);
  } catch {
    return json({ error: 'not_found' }, 404);
  }
  /* Generic 404 for anything that isn't a valid-looking token, so an attacker
     cannot distinguish 'invalid format' from 'unknown token' or 'sharing off'. */
  if (!SHARE_TOKEN_RE.test(token)) return json({ error: 'not_found' }, 404);

  const doc = await readAppState(env);
  if (!doc) return json({ error: 'not_found' }, 404);
  const sheet = (doc.state.isfSheets || []).find(
    (s) => s.shareEnabled === true && s.shareToken === token,
  );
  if (!sheet) return json({ error: 'not_found' }, 404);

  const orderCode = match[2];
  if (orderCode !== undefined) return handlePublicPhoto(env, sheet, orderCode);

  const photoCodes = await publicPhotoCodes(env);
  return json(buildPublicIsfJson(doc.state, sheet, photoCodes));
}

/* Serve a parcel photo only when its order code is on this sheet's parcel list.
   Same generic 404 for every failure. */
async function handlePublicPhoto(env, sheet, orderCode) {
  if (!validatePhotoCode(orderCode)) return json({ error: 'not_found' }, 404);
  if (!sheet || !(sheet.parcelCodes || []).includes(orderCode)) return json({ error: 'not_found' }, 404);

  const row = await env.DB.prepare(
    'select mime, data_b64 from parcel_photos where order_code = ?'
  ).bind(orderCode).first();
  if (!row) return json({ error: 'not_found' }, 404);

  let bytes;
  try {
    const b64 = typeof row.data_b64 === 'string' ? row.data_b64 : new TextDecoder().decode(row.data_b64);
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch {
    return json({ error: 'not_found' }, 404);
  }

  return new Response(bytes, {
    status: 200,
    headers: {
      'content-type': row.mime,
      'cache-control': 'private, max-age=300',
    },
  });
}

/* Allowlisted JSON shape for the public ISF endpoint. Nothing else from state
   is returned. Mirrors computeIsfView so totals match the ISF page exactly. */
function buildPublicIsfJson(state, sheet, photoCodes) {
  const entries = (state.entries || []).filter(
    (e) => e.paymentStatus !== 'Cancelled' && (sheet.parcelCodes || []).includes(e.orderCode),
  );
  const isfTypes = (state.settings && state.settings.isfTypes) || [];
  const view = computeIsfView(sheet, entries, isfTypes);
  const rates = (sheet && sheet.rates) || {};

  const types = view.types.map((type) => ({ id: type.id, label: type.label }));
  const rows = view.rows.map((row) => ({
    username: row.username,
    perType: row.rates.map((rate) => ({ type: rate.type, qty: rate.qty, total: rate.boxTotal })),
    remarks: row.remarks,
    total: row.total,
    status: row.status,
  }));
  const paidCount = view.rows.filter((row) => row.status === 'Paid').length;
  const totals = {
    byType: Object.fromEntries(
      Object.entries(view.totals.byType).map(([id, t]) => [id, { qty: t.qty, total: t.boxTotal }]),
    ),
    total: view.totals.grandTotal,
    paidCount,
    count: view.totals.buyerCount,
  };
  const parcels = (sheet.parcelCodes || []).map((code) => ({
    code,
    hasPhoto: photoCodes.has(code),
    claimers: buildPublicClaimers(code, entries, rates),
  }));
  const settings = state.settings || {};
  const methods = (settings.paymentMethods || [])
    .filter((m) => m.enabled)
    .map((m) => ({ name: m.name, accountName: m.accountName, accountNumber: m.accountNumber }));
  return {
    title: sheet.title,
    dop: sheet.dop || null,
    dueText: sheet.dop ? dueText(sheet.dop) : null,
    note: String(sheet.note || ''),
    generatedAt: new Date().toISOString(),
    parcelCodes: sheet.parcelCodes || [],
    types,
    rows,
    totals,
    parcels,
    payment: { methods, instructions: String(settings.paymentInstructions || '') },
  };
}

/* One claimer block per parcel, exactly like the Breakdown tab: item names,
   total qty and ISF total (null when any item's type has no rate). */
function buildPublicClaimers(code, entries, rates) {
  const byUser = new Map();
  entries.forEach((e) => {
    if (e.orderCode !== code) return;
    const key = normalizeUsername(e.username);
    let group = byUser.get(key);
    if (!group) {
      group = { username: e.username, items: [], qty: 0 };
      byUser.set(key, group);
    }
    (e.items || []).forEach((item) => {
      if (!item.name) return;
      group.items.push({ name: String(item.name), type: item.isfType, qty: Number(item.qty || 0) });
      group.qty += Number(item.qty || 0);
    });
  });

  const claimers = [];
  byUser.forEach((group) => {
    let isfTotal = 0;
    let missing = false;
    for (const item of group.items) {
      const rate = rates[item.type];
      if (typeof rate !== 'number') { missing = true; break; }
      isfTotal += item.qty * rate;
    }
    claimers.push({
      username: group.username,
      items: group.items.map((item) => item.name),
      qty: round2(group.qty),
      isfTotal: missing ? null : round2(isfTotal),
    });
  });

  claimers.sort((a, b) =>
    a.username.toLowerCase().localeCompare(b.username.toLowerCase(), undefined, { sensitivity: 'base' }),
  );
  return claimers;
}
