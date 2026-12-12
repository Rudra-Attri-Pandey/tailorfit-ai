# CLAUDE.md

TailorFit AI is an Express app (MIT) that scores a resume against a job post,
lists missing ATS keywords, and writes a tailored cover letter. Storage is
embedded sql.js or optional Supabase Postgres. AI calls go through an
OpenAI-compatible gateway and are optional.

Repo rules, layout and commands live in `AGENTS.md` and are imported below.
Task-level usage lives in `SKILL.md`.

@AGENTS.md

@SKILL.md

## Quick check before you finish

```bash
npm ci
node --test test/api.test.cjs
```
