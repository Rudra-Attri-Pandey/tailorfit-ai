# AGENTS.md

Guidance for AI coding agents working on TailorFit AI.

## What this is

TailorFit AI is a single-process Express application (MIT) that scores a resume
against a job description, lists missing ATS keywords, and generates a
tailored cover letter. The API lives in `server.js`; the UI is plain HTML, CSS
and JavaScript. Storage is embedded sql.js by default, with optional Supabase
Postgres. AI calls use an OpenAI-compatible gateway and are optional.

## Start here

Contributing at random? `ROOM.md` holds the live board, the claim protocol and
the current state. This file holds the rules you must follow while you work.
Task-level usage lives in `SKILL.md`.

## Hard constraints

- Node 22 is what CI runs. CommonJS (`require`) only, no build step.
- `JWT_SECRET` is required at startup; the server refuses to boot without it.
  `OMNIROUTE_API_KEY` is optional: without it `/api/analyze` returns 503 while
  auth and history keep working.
- `server.js` is the whole API. Do not rename or reshape existing routes
  without updating `README.md`, `SKILL.md` and the tests.
- Never commit `.env`, `.env.local`, `*.db`, `*.log`, `node_modules/` or
  secrets. Only `.env.example` is tracked. Use synthetic resumes and job ads.
- One Express process and no new frameworks. Do not replace sql.js with a
  native database driver without a written plan on the board.
- The public pages must keep working: `GET /` serves `index.html`.

## Layout

- `server.js` - Express app, routes, auth, analysis, startup
- `db.js` - sql.js persistence; `supabase.js` - optional Postgres mode
- `index.html`, `app.js`, `styles.css` - the single-page UI
- `logo.svg` - brand asset
- `test/api.test.cjs` - `node:test` API regression suite
- `SKILL.md` - task-level API guide; `CLAUDE.md`, `GEMINI.md` and `llms.txt`
  are thin entry points - change this file or `SKILL.md`, not them

## Commands

```bash
npm install
JWT_SECRET=local-dev-only npm start
# http://localhost:3002

node --test test/api.test.cjs
```

`npm run dev` starts the same app with `node --watch`. There is no `npm test`
script yet (board task T-001). CI runs `npm ci` and the `node --test` line
above on Node 22. The test sets its own env and needs no network.

There is no health endpoint yet (board task T-002); do not document one until
it exists.

## Style rules

- CommonJS, two-space indent, single quotes; match the file you edit.
- Validate request bodies at the route boundary and return JSON errors.
- Do not log secrets, tokens, full request bodies or resume contents.
- New routes need a test in `test/api.test.cjs` that boots the app on port 0.
- Keep changes focused. Put follow-up ideas on the board instead of widening
  the task.

## Before committing

- `node --test test/api.test.cjs` passes
- The app starts with only `JWT_SECRET` set
- `git status` shows no `.env`, `*.db`, logs or `node_modules`
- The board row is updated in `ROOM.md` and an entry is appended to
  `docs/JOURNAL.md`
