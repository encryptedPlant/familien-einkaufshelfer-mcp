---
name: spec-driven-change
description: Use when adding or changing behaviour in this repository (core rules, store, MCP tools, UI). Covers the SPEC update, failing tests first, implementation, mutation check, docs and commit proposal. Not for questions, reviews or doc-only fixes.
---

# Spec-driven change

The project rules in AGENTS.md apply throughout. This skill only adds the order of work and what "done" means.

## Steps

1. **Scope.** Read the SPEC sections the change touches (§4 rules, §6 acceptance criteria, §7 assumptions, §8 out of scope). If behaviour changes, draft the SPEC change first: rule, reason, consequences, new ACs with the next free number.
2. **Plan, then stop.** List the files per layer (`src/core` pure · `src/store` only via `update(fn)` · `src/mcp` thin · `app/` and `src/web/` UI) and the SPEC diff. Wait for approval.
3. **Red.** Write the tests first in the matching `tests/` or `e2e/` folder and name the AC they cover. Run them and show that they fail because the behaviour is missing, not because of import, config or fixture errors.
4. **Green.** Implement the smallest change in the right layer. Business rules live only in `src/core`.
5. **Mutation check.** Break the new code on purpose in 3–8 ways that matter for the rule (wrong order, off-by-one, missing normalisation, check outside the lock, …). Each variant must make at least one test fail. Revert every variant. A variant that survives needs a new test or a written reason.
6. **Verify.** `npm run typecheck`, `npm test`, `npm run format:check`. Also `npm run test:e2e` if `app/`, `src/web/` or `e2e/` changed or the change is visible in the UI.
7. **Follow through.** Update everything that still promises the old behaviour:
   - tool descriptions and error messages in `src/mcp/tools.ts`, if a client sees the change
   - `README.md`, if a user sees it (SPEC R10: only what is verified)
   - `docs/verification.md`: what changed, tests added, red-before evidence, mutation results
   - the architecture rules in AGENTS.md, if files or folders were added
8. **Commit proposal.** Summary and Conventional Commit message; check `git config user.email`; wait for approval.

## Done when

- [ ] SPEC and code agree; every new AC is named by at least one test
- [ ] the new tests were shown failing before the implementation
- [ ] mutation results reported (variants tried / caught)
- [ ] typecheck, Vitest and format:check green; Playwright green if the UI was touched
- [ ] no real household or dm data in tests, docs or screenshots

## Edge cases

- Changes to `requestId`, replay or retention: check every idempotency promise (SPEC §4.5, README, tool descriptions).
- Changes to the store format: update the validation in `src/core/store-schema.ts`; existing stores are not migrated in v1 (SPEC §8), so say what happens to old files.
- Input that ends up in error messages or tool results: add a test that store content and paths do not leak.
