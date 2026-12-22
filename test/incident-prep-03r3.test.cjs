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
