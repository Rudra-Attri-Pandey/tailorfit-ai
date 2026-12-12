# GEMINI.md

TailorFit AI is an Express app (MIT) that scores a resume against a job post,
lists missing ATS keywords, and writes a tailored cover letter. Storage is
embedded sql.js or optional Supabase Postgres. AI calls go through an
OpenAI-compatible gateway and are optional.

Project instructions, layout and commands:

@./AGENTS.md

When you need to use the app rather than change it, load the API quick
reference:

@./SKILL.md

Verify any change with `node --test test/api.test.cjs`. The suite sets its own
env and needs no network.
