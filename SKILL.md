# TailorFit AI — Skill: Resume → ATS Score & Tailored Cover Letters

## What this skill does
TailorFit AI rewrites a resume against a target job post, extracts missing ATS keywords, calculates multi-metric match scores, and generates tailored cover letters — all in real-time.

## Capabilities
- **Resume parsing** — Extracts skills, experience, education from uploaded resumes
- **Job description matching** — Compares resume against target JD keywords
- **ATS score calculation** — Multi-metric match score (0–100)
- **Keyword gap analysis** — Identifies missing keywords and suggests additions
- **Cover letter generation** — Writes tailored cover letters per job post
- **Real-time processing** — Sub-second analysis via Nemotron

## How to invoke
```bash
git clone https://github.com/Rudra-Attri-Pandey/tailorfit-ai.git
cd tailorfit-ai
npm install
npm run dev
# Open http://localhost:3002

# Live app: https://03resumetailortool.vercel.app
```

`JWT_SECRET` must be set or the server refuses to start. Without
`OMNIROUTE_API_KEY`, auth and history work while `/api/analyze` returns 503.

## Verify
```bash
node --test test/api.test.cjs
```

The test boots the app on a random port and needs no network or AI keys.

## Input/Output
- **Input:** Resume (PDF/text) + Job description (text/URL)
- **Output:** ATS score, missing keywords, optimized resume, tailored cover letter

## Stack
- Express.js + sql.js (WASM SQLite)
- NVIDIA Nemotron 3 Ultra 550B
- Slate Dark Neumorphic frontend

## License
MIT License 2026 — VoidReformer
