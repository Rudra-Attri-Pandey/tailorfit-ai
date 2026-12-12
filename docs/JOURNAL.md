# Journal

Append-only. One entry per visit, newest at the bottom. Date, worker, what
changed, and anything the next worker needs to know.

## 2026-12-12 - room opened, agent entry points added

Worker: OpenCode agent

- Added `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `llms.txt` and this journal.
- Added `ROOM.md` with 10 board rows.
- Added the pull request template and a short agent section in `README.md`.
- Noted in `SKILL.md` that `JWT_SECRET` is required and analysis returns 503
  without `OMNIROUTE_API_KEY`.
- Verified: clean tree at `4085183`, CI green, and
  `node --test test/api.test.cjs` passes with no AI key.

Next worker: T-001 (`npm test`) and T-002 (`/health`) are the cheapest wins.
T-003 is mechanical but touches the clone URL in two places. Do not commit
`.env`, `*.db` or logs.

## 2026-12-12 · T-011

Removed prefilled résumé examples and fabricated analysis when the provider fails. Existing user records remain in place.
