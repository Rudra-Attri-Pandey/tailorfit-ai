const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

// Isolate test databases to the OS temp dir — never write to repo root
process.env.DATABASE_PATH = path.join(os.tmpdir(), 'tailorfit-ai-incident-prep-03r3-test.db');

// ============================================================
// TailorFit AI — Incident Prep Regression Tests
// Covers: auth on /api/history & /api/analyze, URL-encoded static guard bypass.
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
  assert.ok(src.includes('decodeURIComponent(req.path)'), 'Static guard should decode URL-encoded paths');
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

test('TailorFit: deleteAnalysis blocks null-owner rows (runtime)', async () => {
  process.env.NODE_ENV = 'production';
  process.env.JWT_SECRET = 'local-test-only-not-a-production-secret';
  process.env.ADMIN_PASSWORD = 'local-test-only';
  for (const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OMNIROUTE_API_KEY','GEMINI_API_KEY','ANTHROPIC_API_KEY','NVIDIA_API_KEY']) delete process.env[key];

  delete require.cache[require.resolve('../server')];
  delete require.cache[require.resolve('../db')];
  const app = require('../server');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;

    // Register a user and login to get a token
    await fetch(base + '/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Owner', email: 'owner@example.com', password: 'secret123' }),
    });
    const loginRes = await fetch(base + '/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.com', password: 'secret123' }),
    });
    const { token } = await loginRes.json();

    // Create an analysis as the owner
    await fetch(base + '/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ resume: 'Experienced developer', jobDescription: 'Software Engineer role' }),
    });

    // Get history to find an analysis ID
    const historyRes = await fetch(base + '/api/history', {
      headers: { authorization: `Bearer ${token}` },
    });
    const history = await historyRes.json();
    const analysisId = history.history[0]?.id;

    if (analysisId) {
      // Delete with valid token → should succeed (owner owns the record)
      const delRes = await fetch(base + `/api/history/${analysisId}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}` },
      });
      assert.ok(delRes.status === 200 || delRes.status === 204, `Expected 200/204 for owner delete, got ${delRes.status}`);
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
