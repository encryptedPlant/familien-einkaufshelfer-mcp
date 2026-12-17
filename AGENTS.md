# AGENTS.md

Rules for every coding agent working in this repository. Tool-specific additions live in their own files (`CLAUDE.md` for Claude Code).

MCP server (TypeScript, stdio) that turns structured shopping requests from an AI client into a clean family shopping list, plus a small local Next.js UI on the same store. `SPEC.md` is the source of truth for behaviour and acceptance criteria; review changes against it. `README.md` must reflect the state actually reached (SPEC R10).

## Architecture rules

- `src/core/` is pure domain logic without I/O. Business rules (validation, normalisation, identity, matching, merging, idempotency) live only here; time and ID generators are passed in by the caller.
- `src/store/` owns storage. Every change goes through `Store.update(fn)`: one locked read-change-write. Never write the store file directly.
- `src/mcp/` is a thin layer: tool handlers only combine validation, core logic and `Store`; no business rules.
- `app/` is the Next.js UI (App Router, Server Actions); pages that show store data run on the Node.js runtime and read the store per request, never from a static or cached render. Server-side UI glue (store access, page data, change outcomes, German messages, Host check) lives in `src/web/`, not in `app/`.
- The UI's project root is its start-up directory, checked against `package.json` (SPEC A8); the UI uses one store per process and logs the store path once at start. `proxy.ts` refuses every request whose Host is not loopback.
- The MCP server starts through `bin/einkaufshelfer-mcp.mjs` (node + the local tsx loader). Claude combines our server and dm's public server via `.mcp.json`; our server never calls dm. `.mcp.json` only points at the demo store `data/demo-store.json`; private stores belong in the local MCP scope, never in `.mcp.json`.
- `data/` holds local stores and is git-ignored; only fictional `data/sample-*.json` is committed.
- Tests: Vitest in `tests/` (`*.test.ts` only), Playwright in `e2e/` (`*.spec.ts` only, against the production build). `tests/fixtures/` holds fixed, fictional sample data. Cross-process tests run real separate processes (worker via the tsx loader); MCP tests drive the real server process through the SDK client.
- `docs/manual-check.md` records manual runs with an AI client; record only observed results.

## Commands

- `npm run dev` Next.js dev server on http://127.0.0.1:3000 · `npm run build` / `npm run start` production build and server on 127.0.0.1:3000 (all servers bind to 127.0.0.1 only)
- `npm run typecheck` `tsc --noEmit`
- `npm test` Vitest once (`vitest run --passWithNoTests`); never starts browsers
- `npm run test:e2e` Playwright: `next build`, then `next start` on 127.0.0.1:3100 with an absolute temp store (`EINKAUFSHELFER_E2E_STORE`); never reuses a running server; overwrites `.next/` build output
- `npm run format` / `npm run format:check` Prettier (Markdown is excluded)
- `npm run seed` fictional sample favourites into a missing or empty store (honours `EINKAUFSHELFER_DATA_FILE`)
- `npm run mcp` MCP server on stdio (`node bin/einkaufshelfer-mcp.mjs`)

## Conventions

- TypeScript `strict` + `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`; validate every tool input with Zod.
- Code, comments and docs in English; UI texts and sample data in German.
- Automated tests use fixed sample data only: never call dm's MCP server or an LLM.
- Tests use their own temp directories and must never touch `data/store.json`; synchronise processes with messages, not sleeps.
- MCP server: stdout is reserved for MCP messages; log only to stderr. Tool input is validated by `src/core/validation.ts` (not by the SDK) so that every error, including invalid input, is a tool result `{ code, message, details }` with `isError: true`.
- Next.js 16 differs from older versions: read the guide in `node_modules/next/dist/docs/` before writing UI code.
- Before handing work over: run `npm run format`, then `npm run typecheck`, `npm test` and `npm run format:check`; also `npm run test:e2e` if `app/`, `src/web/` or `e2e/` changed. This applies to every agent, whether or not a hook runs checks automatically. Fix the cause of a failure; never weaken, skip or delete tests to get green.
- Never commit real household data, secrets, `.env*` files (only the template `.env.example` without secrets is committed), the local store (`data/store.json`) or test artefacts (`test-results/`, `playwright-report/`).
- Commits: small and focused; show the summary and planned message and wait for approval before committing, pushing or merging.
- Before every commit, check the effective author address with `git config user.email`. It must be the confirmed GitHub noreply address of the account encryptedPlant, `69851071+encryptedPlant@users.noreply.github.com`. If it differs, stop. Never change the global Git configuration.

## Skills

- `.agents/skills/spec-driven-change/` – order of work for adding or changing behaviour (SPEC first, failing tests, mutation check, docs, commit proposal).
