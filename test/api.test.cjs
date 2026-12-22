const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const TEST_DB_PATH = path.join(os.tmpdir(), 'tailorfit-ai-api-test.db');
process.env.DATABASE_PATH = TEST_DB_PATH;

process.env.NODE_ENV = 'production';
process.env.JWT_SECRET = 'local-test-only-not-a-production-secret';
process.env.ADMIN_PASSWORD = 'local-test-only';
for (const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OMNIROUTE_API_KEY','GEMINI_API_KEY','ANTHROPIC_API_KEY','NVIDIA_API_KEY']) delete process.env[key];
test('HTTP validation and application startup', async () => {
  const app = require('../server');
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    
    const response = await fetch(base + '/api/auth/login', {method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    assert.equal(response.status,400);
    assert.ok((await response.json()).error);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-powered-by'), null);
    const unauthenticated = await fetch(base + '/api/auth/me');
    assert.equal(unauthenticated.status, 401);

    // /api/analyze requires auth before AI config check (401 unauth, 403 invalid token, 503 when no key + valid token)
    const analyzeNoAuth = await fetch(base + '/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resume: 'Sample developer', jobDescription: 'Sample job' })
    });
    assert.equal(analyzeNoAuth.status, 401);

    const analyzeInvalidToken = await fetch(base + '/api/analyze', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer invalid-token' },
      body: JSON.stringify({ resume: 'Sample developer', jobDescription: 'Sample job' })
    });
    assert.equal(analyzeInvalidToken.status, 403);

  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

// Cleanup temp DB
process.on('exit', () => {
  try { fs.rmSync(TEST_DB_PATH, { force: true }); } catch {}
});
