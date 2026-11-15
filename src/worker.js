const ITERATIONS = 100000; // Workers maximum for PBKDF2
const SESSION_MAX_AGE = 2592000; // 30 days in seconds
const COOKIE_NAME = 'sz_session';
const LOGIN_PATHS = ['/login', '/login.html'];
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 5;
// Dummy salt (hex) used when a username is unknown, so a missing-admin failure
// does the same PBKDF2 work as a wrong-password failure.
const DUMMY_SALT_HEX = '00000000000000000000000000000000';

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
    state: JSON.parse(row.state_json),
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
    state: JSON.parse(row.state_json),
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
    bytes = Uint8Array.from(atob(row.data_b64), (c) => c.charCodeAt(0));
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
