const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

// Declare TEST_DB_PATH so process.on('exit') cleanup actually deletes it.
const TEST_DB_PATH = path.join(os.tmpdir(), 'tailorfit-ai-incident-prep-03r3-test.db');
process.env.DATABASE_PATH = TEST_DB_PATH;

// ============================================================
// TailorFit AI — Incident Prep Regression Tests
// Covers: auth on /api/history & /api/analyze, URL-encoded static guard bypass,
// deterministic cross-user + null-owner + nonexistent-record deletion.
// ============================================================

test('TailorFit: /api/history and /api/analyze require authentication', async () => {
  process.env.NODE_ENV = 'production';
  process.env.JWT_SECRET = 'local-test-only-not-a-production-secret';
  process.env.ADMIN_PASSWORD = 'local-test-only';
  for (const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OMNIROUTE_API_KEY','GEMINI_API_KEY','ANTHROPIC_API_KEY','NVIDIA_API_KEY']) delete process.env[key];

  const app = require('../server');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    // /api/history GET without auth → 401
    const history = await fetch(base + '/api/history');
    assert.equal(history.status, 401, `Expected 401 for GET /api/history, got ${history.status}`);

    // /api/history GET with invalid token → 403
    const historyInvalid = await fetch(base + '/api/history', {
      headers: { authorization: 'Bearer invalid-token' },
    });
    assert.equal(historyInvalid.status, 403, `Expected 403 for GET /api/history with invalid token, got ${historyInvalid.status}`);

    // /api/analyze POST without auth → 401
    const analyze = await fetch(base + '/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resume: 'Sample', jobDescription: 'Sample job' }),
    });
    assert.equal(analyze.status, 401, `Expected 401 for POST /api/analyze, got ${analyze.status}`);

    // /api/analyze POST with invalid token → 403
    const analyzeInvalid = await fetch(base + '/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer invalid-token' },
      body: JSON.stringify({ resume: 'Sample', jobDescription: 'Sample job' }),
    });
    assert.equal(analyzeInvalid.status, 403, `Expected 403 for POST /api/analyze with invalid token, got ${analyzeInvalid.status}`);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test('TailorFit: URL-encoded static guard blocks sensitive files', async () => {
  process.env.NODE_ENV = 'production';
  process.env.JWT_SECRET = 'local-test-only-not-a-production-secret';
  process.env.ADMIN_PASSWORD = 'local-test-only';
  for (const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OMNIROUTE_API_KEY','GEMINI_API_KEY','ANTHROPIC_API_KEY','NVIDIA_API_KEY']) delete process.env[key];

  const app = require('../server');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    const encodedPaths = [
      '/%73erver.js',      // URL-encoded server.js
      '/%2eserver.js',     // decodes to /.server.js (nonexistent)
      '/%2esupabase.js',
      '/%2edb.js',
      '/%2eenv',
      '/%2e.git/config',
      '/account-schema.sql',
      '/firebase-auth.js',
      '/firebase-token.js',
      '/FIREBASE-AUTH-ROLLOUT.md',
      '/%66irebase-auth.js',
      '/%2566irebase-token.js',
      '/%41GENTS.md',
      '/%74est/api.test.cjs',
    ];
    for (const p of encodedPaths) {
      const res = await fetch(base + p);
      // TailorFit returns 403 for blocked sensitive files
      assert.ok(res.status === 403 || res.status === 404, `Expected 403/404 for ${p}, got ${res.status}`);
    }
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test('TailorFit: source contains requireAuth guard on data routes', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const getHistory = "app.get('/api/history', requireAuth";
  const postAnalyze = "app.post('/api/analyze', requireAuth";
  assert.ok(src.includes(getHistory), 'GET /api/history should use requireAuth');
  assert.ok(src.includes(postAnalyze), 'POST /api/analyze should use requireAuth');
  assert.ok(src.includes('decodeAndLowerPath(req.path)') && src.includes('decodeURIComponent('), 'Static guard should decode URL-encoded paths');
});

test('TailorFit: missing JWT_SECRET returns 503 on auth routes (no crash)', async () => {
  process.env.NODE_ENV = 'production';
  delete process.env.JWT_SECRET;
  process.env.ADMIN_PASSWORD = 'local-test-only';
  for (const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OMNIROUTE_API_KEY','GEMINI_API_KEY','ANTHROPIC_API_KEY','NVIDIA_API_KEY']) delete process.env[key];

  // Clear cache to force fresh load without JWT_SECRET
  delete require.cache[require.resolve('../server')];
  const app = require('../server');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    // /api/history without JWT_SECRET → 503 (not 500)
    const history = await fetch(base + '/api/history');
    assert.equal(history.status, 503, `Expected 503 for GET /api/history without JWT_SECRET, got ${history.status}`);

    // /api/auth/register without JWT_SECRET → 503 (not 500)
    const register = await fetch(base + '/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Test', email: 'test@example.com', password: 'secret' }),
    });
    assert.equal(register.status, 503, `Expected 503 for POST /api/auth/register without JWT_SECRET, got ${register.status}`);

    // /api/auth/login without JWT_SECRET → 503 (not 500)
    const login = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'test@example.com', password: 'secret' }),
    });
    assert.equal(login.status, 503, `Expected 503 for POST /api/auth/login without JWT_SECRET, got ${login.status}`);

  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    process.env.JWT_SECRET = 'local-test-only-not-a-production-secret';
  }
});

test('TailorFit: deterministic cross-user + null-owner + nonexistent deletion', async () => {
  process.env.NODE_ENV = 'production';
  process.env.JWT_SECRET = 'local-test-only-not-a-production-secret';
  process.env.ADMIN_PASSWORD = 'local-test-only';
  for (const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OMNIROUTE_API_KEY','GEMINI_API_KEY','ANTHROPIC_API_KEY','NVIDIA_API_KEY']) delete process.env[key];

  // Clear cache to force fresh load with DATABASE_PATH set
  delete require.cache[require.resolve('../server')];
  delete require.cache[require.resolve('../db')];
  const app = require('../server');
  const db = require('../db');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    // Register two users and login to get tokens and actual user IDs
    const aliceReg = await fetch(base + '/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Alice', email: 'alice@example.com', password: 'secret123' }),
    });
    assert.equal(aliceReg.status, 200, `Expected 200 for Alice registration, got ${aliceReg.status}`);
    const aliceUser = (await aliceReg.json()).user;

    const bobReg = await fetch(base + '/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Bob', email: 'bob@example.com', password: 'secret123' }),
    });
    assert.equal(bobReg.status, 200, `Expected 200 for Bob registration, got ${bobReg.status}`);
    const bobUser = (await bobReg.json()).user;

    const aliceLogin = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'alice@example.com', password: 'secret123' }),
    });
    const aliceToken = (await aliceLogin.json()).token;

    const bobLogin = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'secret123' }),
    });
    const bobToken = (await bobLogin.json()).token;

    // Seed records directly via db.saveAnalysis (AI unavailable → /api/analyze returns 503)
    // Use actual user IDs so records appear in the correct user's history
    const aliceRecord = await db.saveAnalysis(aliceUser.id, 'Experienced developer', 'Software Engineer role', {
      original_score: 55, optimized_score: 90, missing_keywords: [], optimized_resume: '', executive_summary: '', cover_letter: '', score_breakdown: {}
    });
    const bobRecord = await db.saveAnalysis(bobUser.id, 'Senior engineer', 'DevOps role', {
      original_score: 60, optimized_score: 92, missing_keywords: [], optimized_resume: '', executive_summary: '', cover_letter: '', score_breakdown: {}
    });
    const nullOwnerRecord = await db.saveAnalysis(null, 'Orphan resume', 'General role', {
      original_score: 50, optimized_score: 85, missing_keywords: [], optimized_resume: '', executive_summary: '', cover_letter: '', score_breakdown: {}
    });

    const aliceId = aliceRecord.id;
    const bobId = bobRecord.id;
    const nullOwnerId = nullOwnerRecord.id;

    // Helper to fetch history and find a record by id
    const findInHistory = async (token, targetId) => {
      const res = await fetch(base + '/api/history', { headers: { authorization: `Bearer ${token}` } });
      assert.equal(res.status, 200, `Expected 200 for history fetch, got ${res.status}`);
      const history = await res.json();
      return history.history.find(r => r.id === targetId);
    };

    // Verify records exist before deletion attempts
    assert.ok(await findInHistory(aliceToken, aliceId), 'Alice record should exist in history');
    assert.ok(await findInHistory(bobToken, bobId), 'Bob record should exist in history');
    // Null-owner record is not tied to any user, so it won't appear in either user's history

    // 1. Alice deletes her own record → 200
    const delOwn = await fetch(base + `/api/history/${aliceId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(delOwn.status, 200, `Expected 200 for owner delete of own record, got ${delOwn.status}`);
    assert.ok(!(await findInHistory(aliceToken, aliceId)), 'Alice record should be gone from history after delete');

    // 2. Alice tries to delete Bob's record (cross-account) → 404 (doesn't leak existence)
    const delCross = await fetch(base + `/api/history/${bobId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(delCross.status, 404, `Expected 404 for cross-account delete, got ${delCross.status}`);
    assert.ok(await findInHistory(bobToken, bobId), 'Bob record should still exist after rejected cross-delete');

    // 3. Alice tries to delete null-owner record → 404 (doesn't leak existence)
    const delNullOwner = await fetch(base + `/api/history/${nullOwnerId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(delNullOwner.status, 404, `Expected 404 for null-owner delete, got ${delNullOwner.status}`);
    const allRowsAfterNull = await db.getUserHistory(null);
    assert.ok(allRowsAfterNull.some(r => r.id === nullOwnerId), 'Null-owner record should still exist after rejected delete');

    // 4. Delete nonexistent record → 404
    const delNonexistent = await fetch(base + '/api/history/does-not-exist-id', {
      method: 'DELETE',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(delNonexistent.status, 404, `Expected 404 for nonexistent delete, got ${delNonexistent.status}`);

    // 5. Bob deletes his own record → 200
    const delBobOwn = await fetch(base + `/api/history/${bobId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${bobToken}` },
    });
    assert.equal(delBobOwn.status, 200, `Expected 200 for Bob owner delete, got ${delBobOwn.status}`);
    assert.ok(!(await findInHistory(bobToken, bobId)), 'Bob record should be gone from history after delete');

    // 6. Supabase-mode deleteAnalysis rejects falsy userId, cross-user, and null-owner rows
    const sb = require('../supabase');
    const origCfg = sb.sbConfigured;
    const origGet = sb.sbGet;
    const origDel = sb.sbDelete;
    const deletedIds = [];
    const sbRows = {
      'sb-alice': { id: 'sb-alice', user_id: 'uid-alice' },
      'sb-bob': { id: 'sb-bob', user_id: 'uid-bob' },
      'sb-null': { id: 'sb-null', user_id: null },
    };
    try {
      sb.sbConfigured = () => true;
      sb.sbGet = async (_t, id) => sbRows[id] || null;
      sb.sbDelete = async (_t, id) => { deletedIds.push(id); return true; };
      delete require.cache[require.resolve('../db')];
      const dbSb = require('../db');
      assert.equal(await dbSb.deleteAnalysis('sb-alice', null), false);
      assert.equal(await dbSb.deleteAnalysis('sb-alice', ''), false);
      assert.equal(await dbSb.deleteAnalysis('sb-bob', 'uid-alice'), false);
      assert.equal(await dbSb.deleteAnalysis('sb-null', 'uid-alice'), false);
      assert.equal(await dbSb.deleteAnalysis('missing', 'uid-alice'), false);
      assert.equal(await dbSb.deleteAnalysis('sb-alice', 'uid-alice'), true);
      assert.deepEqual(deletedIds, ['sb-alice']);
    } finally {
      sb.sbConfigured = origCfg;
      sb.sbGet = origGet;
      sb.sbDelete = origDel;
      delete require.cache[require.resolve('../db')];
    }

  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

// Guaranteed temp DB cleanup after all tests complete
process.on('exit', () => {
  try { fs.rmSync(TEST_DB_PATH, { force: true }); } catch {}
});
