const firebaseAuth = require('./firebase-auth');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const dotenv = require('dotenv');
const { OpenAI } = require('openai');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const db = require('./db');

dotenv.config();

if (!firebaseAuth.enabled && !process.env.JWT_SECRET) {
  console.warn('[Security] WARNING: JWT_SECRET environment variable is not set. Auth routes will return 503 until configured.');
}

const app = express();

// API responses may contain user-provided data; prevent HTTP cache retention.
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.use(cors({ origin: (process.env.CORS_ORIGINS || 'http://localhost:3002').split(',') }));
app.use(helmet());
const apiLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 100, standardHeaders: true, legacyHeaders: false });
app.use('/api/', apiLimiter);
app.use(express.json());

// Degraded-mode visibility: every response names the storage tier that served
// it (X-Storage-Tier: supabase | sqlite-wasm | unavailable), so "sometimes the
// data disappears" is debuggable in production without guessing.
app.use((req, res, next) => {
  res.setHeader('X-Storage-Tier', db.storageTier());
  next();
});
// SECURITY: Decode (up to 3 passes) + lowercase before blocking private files
// and enforcing explicit public asset allowlist. Runs BEFORE firebaseAuth.install
// so private source/config/schema/doc files always return 404 (never 401/303).
const BLOCKED_PREFIXES = ['/agents.md', '/room.md', '/skill.md', '/claude.md', '/gemini.md', '/llms.txt', '/readme.md', '/test/', '/docs/'];
const BLOCKED_FILES = ['/package.json', '/package-lock.json', '/vercel.json', '/server.js', '/db.js', '/supabase.js', '/firebase-auth.js', '/firebase-token.js', '/account-schema.sql', '/firebase-auth-rollout.md', '/.env', '/.npmrc'];
const PUBLIC_AUTH_SKIP = new Set(['/health', '/api/health', '/styles.css', '/app.js', '/logo.svg', '/logo.jpg', '/logo.png', '/favicon.ico']);
const PUBLIC_ASSETS = new Set(['index.html', 'styles.css', 'app.js', 'logo.svg']);
function decodeAndLowerPath(rawPath) {
  let p = rawPath;
  for (let i = 0; i < 3; i++) {
    let decoded;
    try { decoded = decodeURIComponent(p); } catch { return null; }
    if (decoded === p) break;
    p = decoded;
  }
  return p.toLowerCase();
}
app.use((req, res, next) => {
  const lower = decodeAndLowerPath(req.path);
  if (lower === null) return res.sendStatus(400);
  if (/\.(db|db-journal|sqlite|sqlite-journal|env)$/i.test(lower)
      || lower.includes('/.git')
      || /(^|\/)node_modules(\/|$)/.test(lower)
      || /(^|\/)(server|supabase|db|firebase-auth|firebase-token)\.js$/i.test(lower)
      || /(^|\/)(account-schema\.sql|firebase-auth-rollout\.md)$/i.test(lower)
      || /(^|\/)package(-lock)?\.json$/i.test(lower)
      || /(^|\/)vercel\.json$/i.test(lower)
      || BLOCKED_PREFIXES.some(prefix => lower.startsWith(prefix))
      || BLOCKED_FILES.includes(lower)) {
    return res.status(404).send('Not found');
  }
  next();
});

firebaseAuth.install(app, {
  requireAccount: req => {
    const lower = decodeAndLowerPath(req.path);
    if (lower === null) return true;
    if (lower === '/auth' || (lower.startsWith('/auth/') && !lower.includes('..'))) return false;
    return !PUBLIC_AUTH_SKIP.has(lower);
  },
  storageReady: require('./supabase').storageReady,
});
app.use('/auth', (_req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/api/auth', (req, res, next) => (
  firebaseAuth.enabled && req.method === 'POST'
    ? res.status(410).json({ error: 'Use Google sign-in instead.' })
    : next()
));

function servePublicAsset(fileName, contentType) {
  return (_req, res) => {
    res.setHeader('Content-Type', contentType);
    res.sendFile(path.join(__dirname, fileName));
  };
}

app.get('/', servePublicAsset('index.html', 'text/html'));
app.get('/styles.css', servePublicAsset('styles.css', 'text/css'));
app.get('/app.js', servePublicAsset('app.js', 'application/javascript'));
app.get('/logo.svg', servePublicAsset('logo.svg', 'image/svg+xml'));

const JWT_SECRET = process.env.JWT_SECRET;
const PORT = process.env.PORT || 3002;

app.use(async (req, res, next) => {
  try {
    await db.initDb();
  } catch (err) {
    console.error('[Server] DB initialization warning:', err.message);
  }
  next();
});

function authenticateToken(req, res, next) {
  if (firebaseAuth.enabled) return req.user ? next() : res.status(401).json({ error: 'Sign in with Google to continue.' });
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return next();

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (!err) req.user = user;
    next();
  });
}

function requireAuth(req, res, next) {
  if (firebaseAuth.enabled) return req.user ? next() : res.status(401).json({ error: 'Sign in with Google to continue.' });
  if (!JWT_SECRET) return res.status(503).json({ error: 'Authentication service is not configured (missing JWT_SECRET)' });
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Authentication token required' });

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
  });
}

const AI_ENABLED = Boolean(process.env.OMNIROUTE_API_KEY);
if (!AI_ENABLED) {
  console.warn('[WARN] OMNIROUTE_API_KEY not set — AI_ENABLED=false, /api/analyze will return 503.');
}
const omniRouteClient = new OpenAI({
  baseURL: process.env.OMNIROUTE_GATEWAY_URL || 'https://integrate.api.nvidia.com/v1',
  apiKey: process.env.OMNIROUTE_API_KEY || ''
});

const SYSTEM_PROMPT = `
You are an elite ATS (Applicant Tracking System) Specialist, Hiring Manager, and Senior Resume Coach.
Analyze the candidate's resume against the target job description.

REQUIRED CHECKS & TAILORING PROCESS:
1. Extract top hard skills, soft skills, tools, frameworks, and domain action verbs from the job description.
2. Estimate realistic Original ATS Match Score (20-65%) and Optimized Score (88-98%).
3. Calculate detailed sub-scores: keyword_match (0-100), formatting (0-100), quantified_metrics (0-100), hard_skills (0-100).
4. Identify 5-8 high-impact missing ATS keywords.
5. Rewrite and tailor the candidate's bullet points to incorporate missing keywords with measurable metrics.
6. Write a tailored, persuasive, professional Cover Letter addressed to the Hiring Manager.

Return a RAW JSON object matching this exact schema:
{
  "original_score": <number 20-65>,
  "optimized_score": <number 88-98>,
  "score_breakdown": {
    "keyword_match": <number 70-98>,
    "formatting": <number 85-100>,
    "quantified_metrics": <number 80-95>,
    "hard_skills": <number 85-98>
  },
  "missing_keywords": ["<kw 1>", "<kw 2>", "<kw 3>", "<kw 4>", "<kw 5>", "<kw 6>"],
  "added_action_verbs": ["<verb 1>", "<verb 2>", "<verb 3>"],
  "executive_summary": "<1-paragraph strategic summary of resume alignment>",
  "optimized_resume": "<full tailored ATS-friendly Markdown resume>",
  "cover_letter": "<full professional 3-paragraph tailored cover letter>"
}
DO NOT wrap in markdown codeblocks. Return raw valid JSON only.
`;

// AUTH ROUTES
app.post('/api/auth/register', async (req, res) => {
  if (!JWT_SECRET) return res.status(503).json({ error: 'Authentication service is not configured (missing JWT_SECRET)' });
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required' });
    }

    const existingUser = await db.findUserByEmail(email);
    if (existingUser) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);
    const user = await db.createUser(name, email, passwordHash);

    const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user });
  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  if (!JWT_SECRET) return res.status(503).json({ error: 'Authentication service is not configured (missing JWT_SECRET)' });
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = await db.findUserByEmail(email);
    if (!user) {
      return res.status(400).json({ error: 'Invalid email or password' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ error: 'Invalid email or password' });
    }

    const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  try {
    const user = firebaseAuth.enabled ? req.user : await db.findUserById(req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({ user });
  } catch (err) {
    console.error('Auth me error:', err);
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

// HISTORY ROUTES
app.get('/api/history', requireAuth, async (req, res) => {
  try {
    const history = await db.getUserHistory(req.user.id);
    res.json({ history });
  } catch (err) {
    console.error('History fetch error:', err);
    res.status(500).json({ error: 'Failed to fetch history' });
  }
});

app.delete('/api/history/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const deleted = await db.deleteAnalysis(id, req.user.id);
    if (!deleted) return res.status(404).json({ error: 'Saved resume not found' });
    res.json({ success: true, message: 'Saved resume deleted' });
  } catch (err) {
    console.error('Delete error:', err);
    res.status(500).json({ error: 'Failed to delete resume' });
  }
});

// ANALYZE & OPTIMIZE ENDPOINT
app.post('/api/analyze', requireAuth, async (req, res) => {
  const { resume, jobDescription } = req.body;
  if (!resume || !jobDescription) {
    return res.status(400).json({ error: 'Both candidate resume and target job description are required' });
  }
  if (typeof resume === 'string' && resume.length > 15000) {
    return res.status(400).json({ error: 'Resume exceeds maximum length of 15000 characters' });
  }
  if (typeof jobDescription === 'string' && jobDescription.length > 15000) {
    return res.status(400).json({ error: 'Job description exceeds maximum length of 15000 characters' });
  }
  if (!AI_ENABLED) {
    return res.status(503).json({ error: 'AI service disabled: OMNIROUTE_API_KEY is not configured' });
  }

  const promptContent = `--- CANDIDATE RESUME ---\n${resume}\n\n--- TARGET JOB DESCRIPTION ---\n${jobDescription}`;

  let finalData;

  try {
    const selectedModel = process.env.MODEL_NAME || 'nvidia/nemotron-3-ultra-550b-a55b';
    console.log(`[TailorFit AI Engine] Dispatching request for ATS Optimization & Cover Letter to: ${selectedModel}`);

    const response = await omniRouteClient.chat.completions.create({
      model: selectedModel,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: promptContent }
      ],
      temperature: 0.2,
      max_tokens: 2200
    });

    let rawContent = response.choices[0].message.content.trim();
    if (rawContent.startsWith('```json')) {
      rawContent = rawContent.replace(/^```json/g, '').replace(/```$/g, '').trim();
    }

    finalData = JSON.parse(rawContent);

  } catch (omniErr) {
    console.error('[TailorFit] Analysis provider failed:', omniErr.message);
    return res.status(503).json({ error: 'Resume analysis is temporarily unavailable. Please try again later.' });
  }

  // Save to persistent store (Supabase Postgres when configured, else local sql.js)
  try {
    const userId = req.user ? req.user.id : null;
    const savedRecord = await db.saveAnalysis(userId, resume, jobDescription, finalData);
    finalData.id = savedRecord.id;
    console.log(`[Database] Resume & Cover Letter saved with ID: ${savedRecord.id}`);
  } catch (dbErr) {
    console.error('[Database] Failed to save analysis:', dbErr.message);
  }

  return res.json(finalData);
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`🚀 TailorFit.ai API running on port ${PORT}`);
    console.log(`🛡️ WASM SQLite & JWT Auth Active (resume_tailor.db)`);
  });
}

module.exports = app;
