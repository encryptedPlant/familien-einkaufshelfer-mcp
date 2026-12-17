@AGENTS.md

## Claude Code

- Stop hook: `.claude/settings.json` runs `.claude/hooks/check.mjs` when you finish a turn. It runs typecheck, Vitest and the Prettier check and blocks on failure (exit 2). Fix the cause; never weaken, skip or delete tests to get green. After 3 blocked stops in one turn a loop guard lets the turn end and says so explicitly. If nothing changed since the last fully green run (HEAD, working tree, untracked files, Node version), the hook skips silently; after `npm install` or other changes to git-ignored files, reset it with `node .claude/hooks/check.mjs --reset-cache`. The hook mirrors the `typecheck`, `test` and `format:check` scripts; keep both in sync. The hook does not run Playwright; run `npm run test:e2e` yourself when AGENTS.md says so.
