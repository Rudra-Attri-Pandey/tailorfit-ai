'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const crypto = require('node:crypto');

const PROJECT = 'void-reformer-auth';
const ORIGIN = 'https://tailorfit-preview.example.com';
const SUPABASE_URL = 'https://example.supabase.co';
const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const PUBLISHABLE = 'sb_publishable_synthetic_tailorfit';
const FORBIDDEN_SERVICE_KEY = 'must-never-be-sent-in-firebase-mode';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const certPem = publicKey.export({ type: 'spki', format: 'pem' });
const encode = v => Buffer.from(JSON.stringify(v)).toString('base64url');
function mintToken(sub) {
  const now = Math.floor(Date.now() / 1000);
  const input = encode({ alg: 'RS256', kid: 'tf-test-kid' }) + '.' + encode({
    iss: 'https://securetoken.google.com/' + PROJECT,
    aud: PROJECT,
    sub,
    iat: now,
    auth_time: now,
    exp: now + 3600,
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
  });
  return input + '.' + crypto.sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url');
}

test('TailorFit Firebase mode: two-account isolation, logout, origin enforcement, no service_role, private files 404', async () => {
  const savedEnv = { ...process.env };
  const originalFetch = globalThis.fetch;
  const rows = [
    { id: 'tf-alice-1', user_id: 'uid-alice', owner_id: 'uid-alice', missing_keywords: [], score_breakdown: {}, created_at: '2026-01-02T00:00:00Z' },
    { id: 'tf-bob-1', user_id: 'uid-bob', owner_id: 'uid-bob', missing_keywords: [], score_breakdown: {}, created_at: '2026-01-01T00:00:00Z' },
    { id: 'tf-null-1', user_id: null, owner_id: null, missing_keywords: [], score_breakdown: {}, created_at: '2026-01-01T00:00:00Z' },
  ];
  const captured = [];

  globalThis.fetch = async (input, init = {}) => {
    const urlStr = typeof input === 'string' ? input : (input instanceof URL ? input.href : input.url);
    if (urlStr.startsWith('http://127.0.0.1')) return originalFetch(input, init);
    if (urlStr === CERTS_URL) {
      return new Response(JSON.stringify({ 'tf-test-kid': certPem }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'cache-control': 'max-age=300' },
      });
    }
    if (urlStr.startsWith(SUPABASE_URL + '/rest/v1/')) {
      const u = new URL(urlStr);
      const headers = new Headers(init.headers || {});
      captured.push({
        method: init.method || 'GET',
        pathname: u.pathname,
        authorization: headers.get('authorization'),
      });
      assert.equal(headers.get('apikey'), PUBLISHABLE, 'must send publishable key only');
      assert.ok(!String(headers.get('authorization') || '').includes(FORBIDDEN_SERVICE_KEY), 'service role must never be sent');
      assert.ok(!String(headers.get('apikey') || '').includes(FORBIDDEN_SERVICE_KEY), 'service role must never be sent');
      assert.equal(u.pathname, '/rest/v1/tailorfit_analyses_firebase_accounts', 'must target firebase accounts table');

      const ownerEq = u.searchParams.get('owner_id');
      assert.ok(ownerEq && ownerEq.startsWith('eq.'), 'must filter by owner_id');
      const owner = ownerEq.slice(3);
      const idEq = u.searchParams.get('id');
      const userIdEq = u.searchParams.get('user_id');

      if ((init.method || 'GET') === 'DELETE') {
        const targetId = idEq ? idEq.slice(3) : null;
        const idx = rows.findIndex(r => r.id === targetId && r.owner_id === owner);
        if (idx < 0) return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } });
        const [removed] = rows.splice(idx, 1);
        return new Response(JSON.stringify([removed]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const matched = rows.filter(r =>
        r.owner_id === owner
        && (!idEq || r.id === idEq.slice(3))
        && (!userIdEq || r.user_id === userIdEq.slice(3))
      );
      return new Response(JSON.stringify(matched), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    throw new Error('Unexpected outbound fetch: ' + urlStr);
  };

  let server;
  try {
    process.env.APP_AUTH_MODE = 'firebase';
    process.env.APP_AUTH_ORIGIN = ORIGIN;
    process.env.FIREBASE_WEB_API_KEY = 'synthetic-public-firebase-key';
    process.env.FIREBASE_WEB_APP_ID = '1:123456:web:abcdef';
    process.env.SUPABASE_URL = SUPABASE_URL;
    process.env.SUPABASE_PUBLISHABLE_KEY = PUBLISHABLE;
    process.env.SUPABASE_SERVICE_ROLE_KEY = FORBIDDEN_SERVICE_KEY;
    delete process.env.JWT_SECRET;

    for (const mod of ['../firebase-token', '../firebase-auth', '../supabase', '../db', '../server']) {
      delete require.cache[require.resolve(mod)];
    }
    const app = require('../server');
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    // Public assets stay reachable signed out
    for (const pub of ['/styles.css', '/app.js', '/logo.svg']) {
      assert.equal((await fetch(base + pub)).status, 200, `expected 200 for ${pub}`);
    }

    // Private files return 404 (never 401/303)
    for (const priv of ['/firebase-auth.js', '/firebase-token.js', '/account-schema.sql', '/FIREBASE-AUTH-ROLLOUT.md', '/server.js', '/db.js', '/supabase.js', '/%66irebase-auth.js', '/%2566irebase-token.js', '/AGENTS.md', '/package.json']) {
      assert.equal((await fetch(base + priv)).status, 404, `expected 404 for ${priv}`);
    }

    // Signed-out root redirects 303 to /auth/login; API returns 401
    const rootOut = await fetch(base + '/', { redirect: 'manual' });
    assert.equal(rootOut.status, 303);
    assert.equal(rootOut.headers.get('location'), '/auth/login');
    assert.equal((await fetch(base + '/api/history')).status, 401);
    assert.equal((await fetch(base + '/auth/unknown')).status, 404);

    // Distinct accounts
    const aliceToken = mintToken('uid-alice');
    const bobToken = mintToken('uid-bob');
    const aliceCookie = '__Host-vr-session=' + encodeURIComponent(aliceToken);
    const bobCookie = '__Host-vr-session=' + encodeURIComponent(bobToken);

    const meRes = await fetch(base + '/api/auth/me', { headers: { Cookie: aliceCookie } });
    assert.equal(meRes.status, 200);
    assert.deepEqual(await meRes.json(), { user: { id: 'uid-alice', name: 'Google account' } });

    const aliceHist = await (await fetch(base + '/api/history', { headers: { Cookie: aliceCookie } })).json();
    assert.deepEqual(aliceHist.history.map(r => r.id), ['tf-alice-1']);
    const bobHist = await (await fetch(base + '/api/history', { headers: { Cookie: bobCookie } })).json();
    assert.deepEqual(bobHist.history.map(r => r.id), ['tf-bob-1']);

    // Cross-origin rejected
    assert.equal((await fetch(base + '/api/history/tf-alice-1', {
      method: 'DELETE',
      headers: { Cookie: aliceCookie, Origin: 'https://evil.example' },
    })).status, 403);

    // Cross-account and null-owner deletes rejected with 404
    assert.equal((await fetch(base + '/api/history/tf-bob-1', {
      method: 'DELETE',
      headers: { Cookie: aliceCookie, Origin: ORIGIN },
    })).status, 404);
    assert.equal((await fetch(base + '/api/history/tf-null-1', {
      method: 'DELETE',
      headers: { Cookie: aliceCookie, Origin: ORIGIN },
    })).status, 404);
    assert.ok(rows.some(r => r.id === 'tf-bob-1'));
    assert.ok(rows.some(r => r.id === 'tf-null-1'));

    // Legacy auth returns 410 signed in under Firebase mode
    assert.equal((await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', Cookie: aliceCookie, Origin: ORIGIN },
      body: JSON.stringify({ email: 'a@b.com', password: 'x' }),
    })).status, 410);

    // Owner deletes own row (200)
    assert.equal((await fetch(base + '/api/history/tf-alice-1', {
      method: 'DELETE',
      headers: { Cookie: aliceCookie, Origin: ORIGIN },
    })).status, 200);
    assert.ok(!rows.some(r => r.id === 'tf-alice-1'));

    assert.ok(captured.some(c => c.authorization === 'Bearer ' + aliceToken));
    assert.ok(captured.some(c => c.authorization === 'Bearer ' + bobToken));

    // Logout rejects cross-origin and clears cookie same-origin
    assert.equal((await fetch(base + '/auth/logout', { method: 'POST', headers: { Origin: 'https://evil.example' } })).status, 403);
    const logoutRes = await fetch(base + '/auth/logout', { method: 'POST', headers: { Origin: ORIGIN } });
    assert.equal(logoutRes.status, 200);
    const setCookie = logoutRes.headers.get('set-cookie') || '';
    assert.match(setCookie, /__Host-vr-session=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Secure/i);
    assert.match(setCookie, /SameSite=Lax/i);
  } finally {
    globalThis.fetch = originalFetch;
    if (server) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k];
    }
    Object.assign(process.env, savedEnv);
    for (const mod of ['../firebase-token', '../firebase-auth', '../supabase', '../db', '../server']) {
      delete require.cache[require.resolve(mod)];
    }
  }
});

test('TailorFit Firebase mode: fails closed (503) when Supabase publishable key is missing', async () => {
  const savedEnv = { ...process.env };
  let server;
  try {
    process.env.APP_AUTH_MODE = 'firebase';
    process.env.APP_AUTH_ORIGIN = ORIGIN;
    process.env.FIREBASE_WEB_API_KEY = 'synthetic-public-firebase-key';
    process.env.FIREBASE_WEB_APP_ID = '1:123456:web:abcdef';
    process.env.SUPABASE_URL = SUPABASE_URL;
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    delete process.env.JWT_SECRET;

    for (const mod of ['../firebase-token', '../firebase-auth', '../supabase', '../db', '../server']) {
      delete require.cache[require.resolve(mod)];
    }
    const app = require('../server');
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    assert.equal((await fetch(base + '/api/history')).status, 503);
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k];
    }
    Object.assign(process.env, savedEnv);
    for (const mod of ['../firebase-token', '../firebase-auth', '../supabase', '../db', '../server']) {
      delete require.cache[require.resolve(mod)];
    }
  }
});
