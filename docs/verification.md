# Verification

Detailed record of what is built and how it was checked (SPEC R10). The [README](../README.md) gives the overview; [SPEC.md](../SPEC.md) defines the behaviour and acceptance criteria; [manual-check.md](manual-check.md) holds the manual Claude Code runs.

## Status


Phase 1 (SPEC §2) is implemented and tested automatically: the core logic as pure, unit-tested functions (validation, normalisation, product identity, matching; merging, rejection of faulty requests, payload hash, replay decision), the JSON file storage with cross-process locking, and an MCP server (stdio) with `resolve_items`, `add_to_shopping_list` and `get_shopping_list`, tested through the MCP SDK client. A manual run in Claude Code (two sessions, demo store) passed all five checks ([manual-check.md](manual-check.md)).

Phase 2 is merged into `main`: `get_favorites` and `save_favorite` are implemented and tested automatically, and dm's public MCP server is configured in `.mcp.json`. A live run in Claude Code with both servers (two sessions, demo store) passed: dm search, saving a favourite after explicit confirmation, duplicate alias, resolve and add, persistence across sessions ([manual-check.md](manual-check.md#phase-2-run)). Still open: a private local store with three personal favourites.

Phase 3: the first usable shopping UI (Next.js, German) on the shared store – open list with "Gekauft" and "Entfernen", favourites read-only – tested with Vitest and with Playwright against the production build, including an item added through the real MCP server. Not done: a manual run with Claude and the UI together (see [below](#manual-end-to-end-check-with-dm-and-ui)).

Processed request records are retained for 30 days and at most 500 (SPEC §4.5); older ones are removed with the next successful new request.

The UI was redesigned for phones first (December 2026), with reopening of recent purchases and automatic refresh (SPEC §6.7, AC-U11–AC-U15). Actions on an outdated view are refused and entries stay in place while the user works on them (AC-U16, AC-U17).

Done and verified:

- [x] Tooling installed and configured: TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Zod, Prettier, Vitest, MCP TypeScript SDK. `npm run typecheck` and `npm run format:check` pass.
- [x] Next.js scaffold (phase 3 replaced the placeholder page, see below).
- [x] Stop hook script checked by calling it directly: exit 0 when green; exit 2 with a readable report for a failing Vitest test, a type error and missing tools; the loop guard releases after 3 blocked stops and reports that explicitly.
- [x] Stop hook verified in a real Claude Code turn (earlier version: typecheck and Vitest): a deliberately failing Vitest test blocked the end of the turn and the failure report reached Claude; after removing the test the next stop was not blocked (see [Stop hook](#stop-hook)).
- [x] Agent setup: shared rules in `AGENTS.md` (`CLAUDE.md` imports it and adds the stop hook); skill `spec-driven-change` in `.agents/skills/` with a pointer in `.claude/skills/`. The stop hook also runs the Prettier check and skips silently when nothing changed since the last fully green run; checked by calling the script directly (see [Stop hook](#stop-hook)). Not yet checked in a real Claude Code turn.
- [x] Core part (a) in `src/core/` (pure, no I/O), covered by 110 Vitest unit tests in `tests/core/`:
  - input validation for `resolve_items` and `add_to_shopping_list` (SPEC §6.1, §6.2), incl. trimming and dm URL normalisation
  - text normalisation (§4.1) and dm URL normalisation (§4.2)
  - product identity incl. mixed and contradicting identifiers (§4.2)
  - matching with alias → name → category priority; results `resolved`, `ambiguous` or `unknown` (§4.3)

  The first 96 tests failed before the implementation (all with "not implemented", no import or configuration errors); the 12 tests added for the dm start-page rule (SPEC §4.2) failed before that rule was implemented. Deliberately broken variants of the code (8 cases, e.g. name before alias, no NFC, no URL normalisation, no conflict detection) each made the corresponding tests fail.
- [x] Core part (b) in `src/core/` (pure, no I/O), covered by 37 further Vitest unit tests (147 in total):
  - `addToShoppingList(store, input, { now, newId })`: applies items in input order to the open entries, merges the same product (also within one request), increases quantities, fills missing article number / URL without overwriting, never merges into bought entries (§4.4)
  - rejects the whole request on `FAVORITE_NOT_FOUND`, `QUANTITY_LIMIT` or `PRODUCT_IDENTITY_CONFLICT`, even after valid items; returns no state and records nothing, so a corrected retry with the same `requestId` is processed normally
  - canonical JSON (sorted keys, array order kept) and SHA-256 payload hash over the validated items; `favoriteId` is hashed as given (§4.5)
  - known `requestId` is checked before any favourite is resolved: same payload → stored result with `replayed: true`, different payload or order → `REQUEST_ID_CONFLICT`

  The 37 new tests failed before the implementation (all with "not implemented", no setup errors). Store and input are deep-frozen in every test and compared after the call. 8 deliberately broken variants (e.g. merging into bought entries, hash depending on favourites, limit off by one, ignoring conflicts, order-insensitive hash) each made the corresponding tests fail.

- [x] JSON file storage in `src/store/` (SPEC §4.6, assumptions A9–A12), covered by 84 further tests (231 in total):
  - `resolveStorePath()`: one shared path function; `<project root>/data/store.json` or `EINKAUFSHELFER_DATA_FILE` (relative to the project root), independent of the working directory
  - `Store` interface with `read()` and `update(fn)`; JSON adapter `createJsonFileStore(path)`: full StoreFile validation incl. consistency rules (missing file → empty store, never created on read; invalid content or version → `STORAGE_CORRUPT`, file untouched; I/O errors → `STORAGE_UNAVAILABLE`)
  - `update(fn)` under an exclusive cross-process lock (`proper-lockfile`, lock wait 5 s, stale after 4 s, refreshed nominally every 1 s), unique temp file in the same directory, rename retried on `EPERM`/`EBUSY` every 50 ms for up to 2 s, the store file is never deleted, a cleanup failure is logged without hiding the original error, the lock is always released unless it was lost
  - the lock state is checked before writing and before every rename attempt: once a lock loss is known, no further rename starts, the temp file is removed and the result is `STORAGE_UNAVAILABLE`; a rename that has already started cannot be undone, so arbitrary process pauses are not fully covered (A9)
  - `addToShoppingListInStore()`: list change and processed request in one write; business errors and replays write nothing; success only after the write
  - `data/sample-favorites.json` (fictional) and `npm run seed`, which only fills a missing or empty store and uses the same store logic and lock

  Concurrency and crashes are tested with separate OS processes synchronised by messages (no sleeps): two writers, the same request from two processes, a replay after a restart, different working directories, a lock held beyond the timeout, an actively refreshed lock that is not stolen, and a killed lock holder whose stale lock is taken over. I/O errors are simulated through an injected file-system adapter. All tests use their own temp directories. The 81 new tests failed before the implementation (all due to "not implemented", 9 of them inside worker processes; no setup errors). 11 deliberately broken variants were tried: 10 made the corresponding tests fail; retrying non-`ELOCKED` lock errors until the timeout went unnoticed (same result, only later; such errors cannot be simulated without bypassing the library). 3 regression tests for a lock lost during the write (detected while the temp file is written, or after a failed rename; also with a failing cleanup) trigger a real takeover of the lock directory, failed with the earlier code (it reported success) and pass now.

- [x] MCP server (`src/mcp/`, entry `bin/einkaufshelfer-mcp.mjs`, `npm run mcp`), covered by 23 further tests (254 in total):
  - stdio transport; stdout carries only MCP messages; diagnostics and the absolute store path go to stderr; the server exits cleanly when the client closes stdin
  - started directly with `node` and a local entry point that registers the installed tsx loader relative to its own location: no npm/npx, no downloads, independent of the working directory
  - `resolve_items` (read-only), `add_to_shopping_list` (requestId check, merge and write in one locked `update`; IDs and timestamps generated in the server layer), `get_shopping_list` (open entries by `addedAt`, never creates the file); tool descriptions contain the client guidance for `ambiguous`/`unknown` and the `requestId` rules; annotations `readOnlyHint`, `idempotentHint`, `destructiveHint: false`, `openWorldHint: false`
  - errors as tool results with `isError: true` and a JSON body `{ code, message, details }`, also for invalid input
  - integration tests start the real server as a separate process through the SDK client (`StdioClientTransport`), each with its own temp store, also from another working directory and with the exact command from `.mcp.json`

  The new tests failed before the implementation because of missing behaviour (empty tool list or "not implemented"); server start, connection and shutdown already worked, so one protocol test passed early. 7 deliberately broken variants (e.g. error without `isError`, diagnostics on stdout, request applied twice, wrong annotation) each made the corresponding tests fail.
- [x] Favourite tools (phase 2), covered by 36 further tests (290 in total):
  - `get_favorites` (read-only): all favourites with id, name, category, aliases and dm identifiers; never creates the store file
  - `save_favorite`: validates name, required category, optional aliases (0–20), article number and dm URL (start page rejected) with the existing validation; generates id and `createdAt` in the server layer; checks alias uniqueness after normalisation – against all favourites and within the input – inside the same locked `update` as the write; duplicate names allowed; `DUPLICATE_ALIAS` or any error writes nothing; success only after the write
  - annotations: `get_favorites` read-only; `save_favorite` not read-only and **not idempotent** (every successful call creates another favourite); its description tells the client to save only confirmed products and identifiers, and to call `get_favorites` before retrying after an unclear outcome
  - tests: core functions, the JSON store (no write on conflict, failing write without success), two separate OS processes saving the same alias at the same time (exactly one succeeds), and the real MCP server process (read, save then read, resolve and add, conflicts, validation, storage failure)

  The new tests failed before the implementation (missing behaviour: "not implemented", unknown tools, missing tool-list entries, missing dm entry; no setup errors). 8 deliberately broken variants (e.g. no alias check against existing favourites or within the input, no normalisation, alias check outside the lock, `save_favorite` marked idempotent) each made the corresponding tests fail.

- [x] Security hardening after a white-box review on 2026-11-18, covered by 25 further tests (319 Vitest tests in total):
  - tool dispatch only accepts the server's own tool names; names such as `constructor` or `toString` used to reach `Object.prototype` methods (`constructor` echoed the client's arguments as a successful result) and are now rejected as unknown tools
  - length limits: `dmUrl` at most 2048 characters (input and stored data), `favoriteId` at most 128 characters
  - storage errors returned to the client contain no file system paths and no OS or JSON-parser text (they may contain the user name or store content), only the action and the error code (`details.cause`); the full detail is logged to stderr
  - an invalid store (when reading, and when a new state is refused before writing) returns a generic `STORAGE_CORRUPT` message without `details`: schema messages can quote store content such as aliases or values; the full schema errors are logged to stderr only. Regression tests put a confidential marker into invalid store content and check that it appears neither in `message` nor in `details` and that the file stays unchanged

  The dispatch flaw was reproduced with a script before the fix. The new tests were written together with the fixes and were not run against the old code.

- [x] Retention of processed requests (SPEC §4.5, A5, AC-A16–AC-A20), covered by 13 further Vitest tests (409 in total; Playwright not re-run):
  - `addToShoppingList` (pure, uses `context.now`): records whose `processedAt` lies more than 30 days before `now` are disregarded before the `requestId` lookup, so an expired `requestId` is processed as a new request (no replay, no `REQUEST_ID_CONFLICT`); records in the future are not expired; timestamps are compared with `Date.parse`, not as strings
  - a successful new request stores the new record plus the 499 newest other unexpired records (by `processedAt`; equal timestamps: later in the array counts as newer) in their previous order; replays and errors return no new state, so the store file is not written. Constants `PROCESSED_REQUEST_MAX_AGE_MS` and `MAX_PROCESSED_REQUESTS` in `src/core/add-to-list.ts`
  - tests: exactly 30 days kept / 30 days + 1 ms dropped, future records, different fractional-second precision (expiry and limit), replay exactly 30 days later, same `requestId` after expiry with the same and with different items, limit with scrambled order, equal timestamps and 500 future records, a `requestId` displaced by the limit processed again, replay and errors leaving `processedRequests` unchanged (core, deep-frozen store and input) and the store file byte-for-byte unchanged (JSON store)
  - the `add_to_shopping_list` description and its `INTERNAL_ERROR` message now state the retention; the two existing tests that check these texts were extended

  The 11 new tests for missing behaviour and the 2 extended description tests failed before the implementation (assertion failures, no setup errors); 2 new core tests (replay exactly 30 days later; replay and errors unchanged) passed before, as regression guards. 8 deliberately broken variants (string comparison for expiry and for the limit, `>=` at the boundary, `Math.abs` for future records, lookup before filtering, earlier record winning a tie, 500 others plus the new one, replay returning the pruned list) each made the corresponding tests fail.

- [x] Shopping UI (phase 3, SPEC §6.7), covered by 77 further Vitest tests (396 in total) and 13 Playwright tests against the production build:
  - one page "Unsere Einkaufsliste": open entries (name, quantity as sales packs, category and dm link where stored) as the main area, favourites (name, category, aliases) as a separate area; calm colours, large buttons (at least 44 px), visible keyboard focus, no component library
  - "Gekauft" sets `status: bought` and `boughtAt`; "Entfernen" deletes only that entry after an inline confirmation (Bestätigen / Abbrechen, Escape cancels, focus returns); accessible names name the product (e.g. "Feuchttücher sensitiv als gekauft markieren"), each entry is a named list item
  - Server Actions in the page's Node.js runtime; each change is one locked `update(fn)` by entry id; favourites, other entries and processed requests are kept. An entry removed or bought in the meantime is reported as such ("nothing was changed"), never as success, and the list is refreshed; a bought entry is never deleted. Success is shown only after the write; progress, errors (at the entry, with retry) and status messages are live regions
  - read on every request (`connection()`; the build lists `/` as dynamic), no data cache; loading state, empty list, "no list saved yet" (missing file) and a load error for an unreadable or invalid store, which never looks like an empty list and shows no paths or details
  - store path: the UI passes its start-up directory (checked against this project's `package.json`) to the shared path function (SPEC A8; the bundled location lookup was found to depend on undocumented Turbopack behaviour) and logs the resolved absolute path to stderr once at server start (`instrumentation.ts`)
  - `npm run dev` and `npm run start` listen on 127.0.0.1 only; `proxy.ts` refuses every request whose `Host` is not 127.0.0.1, localhost or [::1] with 403 (DNS rebinding)
  - Vitest: pure list changes, store operations (one write; no write for bought/removed/missing entries, corrupt or failing storage), outcome mapping, invalid entry ids, UI path resolution (same path as the MCP server for unset, empty, relative and absolute values; another start-up directory is refused)
  - Playwright (`npm run test:e2e`): builds with `next build`, starts `next start` on 127.0.0.1:3100 (never reuses a running server) with an absolute temp store that the tests also pass to the real MCP server process. Flow A: page loaded, item added via MCP `add_to_shopping_list`, visible after reload with "3 Packungen", marked as bought, gone from the page, stored as `bought` with `boughtAt`. Flow B: remove opened with the keyboard and cancelled with Escape, opened and cancelled again, then confirmed; gone after reload; other entries, favourites and processed requests unchanged. AC-U6: an entry removed or bought by another process after the page was loaded is reported as such, not as success, and the store is unchanged. Host check: a page request and a captured Server Action POST with `Host: evil.example` get 403 and change nothing, the same POST from 127.0.0.1 is executed. Further: start page with empty list, missing store, corrupt store as load error without paths, 360 px width without horizontal scrolling, no store content in the build output (a canary product is in the store during the build), and the built UI and the MCP server log the same absolute path for the default and a relative path (no store is read in that test)

  The new tests were written together with the code and were not run against a missing implementation. Deliberately broken variants, each caught: without `connection()` the build prerendered `/` statically (7 of 9 Playwright tests failed at that time, incl. the canary check); "Entfernen" also deletes bought entries (3 Vitest tests, 1 Playwright AC-U6 test); "Gekauft" overwrites an existing `boughtAt` (5 Vitest tests); a failing `update` reported as done (1 Vitest test); entry looked up by name instead of id (1 Vitest test); host check disabled (2 Playwright tests). All variants were reverted; no test was changed for them. Visual check in the desktop app's browser pane at 375 px (simulated phone) and 1280 px with a fictional store: long names, keyboard operation, inline confirmation, empty list, load error and a failing change.

- [x] UI redesign, "Erledigt" and automatic refresh (SPEC §6.7, AC-U11–AC-U15), checked on 2026-12-17; 44 further Vitest tests (453 in total) and 22 Playwright tests in total (9 new, the existing ones adapted to the new controls). This entry replaces the description of the controls above (large buttons, two-column text lists) and "visible after reload":
  - one row per entry: native checkbox with a large label, quantity as "2×" before the name, category and dm link subordinate, remove as an icon button outside the label. While saving, a neutral ring and a text; no tick before the server has confirmed the write
  - `reopenEntry` and `recentlyBought` in `src/core/` (pure), `reopenEntryInStore` as one locked `update(fn)`, incl. a test with two separate OS processes (reopening while the same product is added)
  - the timing rules of the refresh are framework-free in `src/web/auto-refresh.ts` (10 Vitest tests with fake timers); `app/_components/auto-refresh.tsx` connects them to `router.refresh()`
  - Playwright: reopening with the keyboard, refusal if the product is already open, 24-hour limit, an item added through the real MCP server process appearing without a reload and with the focus unchanged, one refresh for a visibility plus a focus event, an open confirmation kept for 25 s of (simulated) time, no success message while the Server Action is held back, 390 × 844 and 360 px without horizontal scrolling, tick area, link and remove button at least 44 px high
  - found while checking the production build and fixed: with a stopped server, `router.refresh()` replaced the open page with the browser's error page; the page now checks `HEAD /` first and stays as it is
  - visual check of screenshots of the production build with fictional data (1280 px, 390 px; confirmation, "Erledigt" and favourites open, focus, after ticking). Text contrast calculated from the palette: at least 5.0:1

  The core, store and web-logic tests failed before the implementation; the two tests for the unreachable server failed before that fix. The Playwright tests were written after the code. 10 deliberately broken variants (open duplicate ignored, `boughtAt` kept, bought entries counted as open, 24 h boundary excluded, future purchases shown, pause ignored, two refreshes at once, unreachable server ignored, no second check after the reachability check, no minimum gap) each made at least one Vitest test fail.

  Not checked: other browsers than Chromium, a real phone (the UI listens on 127.0.0.1 only), a screen reader.

- [x] Outdated actions and late refreshes (SPEC §6.7, AC-U14, AC-U16, AC-U17, AC-L5, A13), checked on 2026-12-17; 53 further Vitest tests (506 in total) and 8 further Playwright tests (30 in total). The defects were found in a code review and reproduced on the committed state before the change:
  - an entry that was ticked off and put back was identical to before. A removal confirmation still open in another tab deleted it; a delayed tick marked it as bought again
  - a refresh that was already running when the user opened the confirmation removed the confirmation without a message, and the focus was lost. Nothing was written
  - on 30 March 2026 between 00:00 and 01:00 (Europe/Berlin) a purchase from the day before was not labelled "gestern", because yesterday was computed as 24 hours ago

  Changed: optional `revision` on the stored entry, raised on every reopening and checked inside the same locked `update(fn)` for bought, remove and reopen (`ENTRY_CHANGED`); the rules for held rows are pure functions in `src/web/held-entries.ts`, connected in `app/_components/list-board.tsx`; "yesterday" is the previous calendar day. `get_shopping_list` does not return the revision.

  Tests: 43 of the 53 Vitest tests failed before the implementation; the other 10 are guards that also held before (e.g. a purchase older than 24 hours can be reopened, a file without a revision is accepted). 6 of the 8 Playwright tests were run against the old code and failed, 5 on the missing behaviour and 1 already in its setup, because the old store refuses the new field; the 2 tests for reopening from an old view were written after the code. The 8 tests passed 5 times in a row. 4 existing exact comparisons in Vitest and 1 in Playwright were extended by the new field, and existing calls pass revision 0; no check was removed.

  13 deliberately broken variants, all caught: revision not checked for bought/remove, or for reopen; revision not raised from 1 to 2; revision checked before the status; a missing revision argument read as 0; the check on a separate read outside the lock; revision returned by `get_shopping_list`; yesterday as 24 hours ago (Vitest); no hold when the confirmation opens; a held entry also shown in the other section; confirmation left open after `ENTRY_CHANGED`; message lost together with the row; cancelling without noticing that the entry is gone (Playwright). All were reverted (checksums compared).

  Compatibility, tried with the code before this change: it reads and updates a store without `revision`; with a reopened entry it answers `STORAGE_CORRUPT` and leaves the file unchanged (A13).

  The phone screenshot in the README showed the loading state and was replaced.

Covered through the MCP tools, automated (the manual Claude Code runs additionally covered resolve, add, technical retry, new request, an ambiguous term and persistence across sessions in phase 1, and dm search, saving a favourite, a duplicate alias, resolving and adding it, and persistence across sessions in phase 2):

- `resolve_items`: AC-R1, AC-R3, AC-R5, AC-R6, AC-R7 via MCP; AC-R2 and AC-R4 on the core functions.
- `add_to_shopping_list`: AC-A1, AC-A2, AC-A8, AC-A9, AC-A10, AC-A12, AC-A15 via MCP; the others on the core functions and the JSON store (AC-A14 storage tests).
- `get_shopping_list`: AC-L1–L4 via MCP; AC-L5 on the tool handler.
- `get_favorites` / `save_favorite`: AC-F1 and AC-S1–S4 via MCP and on the core functions; also used in the phase 2 Claude Code run.
- UI: AC-U1–U17 (SPEC §6.7) by Vitest and Playwright as listed above.

`npm audit` (2026-12-17): 0 findings. Resolved before that:

- `cross-spawn` 7.0.6 → 7.1.2 with `npm audit fix` (lockfile only). One *critical* entry with three advisories on command and argument injection on Windows ([GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh), [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f)). It comes with `@modelcontextprotocol/sdk`, which uses it only in its stdio *client*; here only the tests use that client, with a fixed command.
- `picomatch` (ReDoS, [GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf), dev tooling only), accepted in November 2026, is no longer reported.
- Note: `proper-lockfile` 4.1.2 has had no release since 2022; npm also reports that the `postinstall` script of `esbuild` (used by `tsx`) is not approved – `tsx` works without it.

- [x] Vertical slice, automated: resolve, add and list through the real MCP server process (tests above).
- [x] Manual run in Claude Code on 2026-11-18 (two sessions, demo store): resolve and add, technical retry with `replayed: true`, new request with a new requestId, ambiguous term with a follow-up question and nothing added, list kept across sessions – all passed; deviations from the planned order are documented in [manual-check.md](manual-check.md#phase-1-run).
- [x] Live run in Claude Code with both servers on 2026-11-18 (phase 2; two sessions, demo store): product search via dm's MCP server only; dm returned `dan`, `gtin` and an app link (no plain product page URL), so only the DAN was stored; favourite saved after explicit confirmation; duplicate alias in other case and spacing rejected with `DUPLICATE_ALIAS`, nothing saved; resolved and added with quantity 2; in a new session the favourite had the same id and the entry still quantity 2 – all passed; details and deviations in [manual-check.md](manual-check.md#phase-2-run).

Open:

- [ ] Private local store (local MCP scope, not in `.mcp.json`) with three personal favourites – not set up yet
- [ ] ESLint and CI (deliberately postponed)
- [ ] Open findings from the security review (not fixed):
  - product texts from external sources (e.g. dm's MCP output) are untrusted data and a possible source of prompt injection. Once saved as a name, category or alias, such text is returned to the client on every read. The server stores these fields as given (trimmed); it does not restrict line breaks, control or invisible Unicode characters. That alone is not a demonstrated exploitable vulnerability, but it allows look-alike aliases and hidden text. Removing such characters would reduce this, but would not prevent prompt injection completely: the client has to treat stored and external product texts as data, and saving still needs the user's explicit confirmation
  - UI: there is no authentication, so any program or user on the same computer can read and change the list. Covered: the servers are bound to `127.0.0.1`, non-loopback `Host` headers are refused (DNS rebinding), and Server Actions use Next.js's `Origin`/`Host` check
  - the store file is written with default permissions; on Linux/macOS it should be `0600`

## UI and MCP server on the same store


Both processes resolve the store path with the same function, but each from its own configuration:

- **UI (Next.js):** copy `.env.example` to `.env.local` (git-ignored; keep an existing one) – it sets `EINKAUFSHELFER_DATA_FILE=data/demo-store.json`. Then `npm run build` and `npm run start` (or `npm run dev`) in the project folder. A variable set in the shell overrides `.env.local`.
- **MCP server:** gets its path from its MCP configuration; `.mcp.json` sets `data/demo-store.json`. It does **not** read `.env.local`.

Both log the resolved absolute path to stderr: the UI once at start (`[einkaufshelfer ui] started; store: …`), the MCP server on start (`[einkaufshelfer mcp] started; store: …`). Compare the two lines before relying on shared data; if they differ, fix the configuration first. Note: a registration of `einkaufshelfer` in Claude Code's **local** scope (e.g. with a private store) takes precedence over `.mcp.json`, so a Claude Code session then uses that store, not the demo store.

Checked on 2026-11-18 (production build, `.env.local` as above, MCP server started with the env from `.mcp.json`; read-only): both logged the same absolute path `<project root>/data/demo-store.json`, and all 4 open entries returned by `get_shopping_list` appeared on the page. Not checked: the same with a Claude Code session, because the local-scope registration on this machine points to a private store.

## Tests


```bash
npm run typecheck    # tsc --noEmit
npm test             # Vitest, single run: vitest run --passWithNoTests
npm run test:e2e     # Playwright: next build, then next start on 127.0.0.1:3100 with a temp store
npm run format:check # Prettier check (Markdown is excluded)
npm run format       # Prettier write
```

Vitest only picks up `tests/**/*.test.ts`; Playwright only `e2e/**/*.spec.ts`, so `npm test` never starts a browser. `--passWithNoTests` only covers the case that no test files exist; failing tests still fail the run.

`npm run test:e2e` replaces the production build in `.next/` (`next dev` uses `.next/dev` and is not affected). The test server gets its temp store through the process environment, which takes precedence over `.env.local`; port 3100 must be free – a server already running there makes the run fail instead of being reused. Tests run one after another (one shared server and store); each test prepares its own store state.

Automated tests use fixed, fictional sample data and never call dm's live server. The live integration is checked separately with a documented manual run (see [manual-check.md](manual-check.md)). Test names start with the SPEC acceptance criterion they cover (e.g. `AC-R3: …`); "(… part)" marks criteria that are only partly covered so far.

| Test case | Expected behaviour | Status |
|---|---|---|
| "Two packs of the usual wet wipes" | Resolved favourite, quantity 2 | core and MCP tests (AC-R1, AC-A1); manual Claude Code run |
| "The usual toothpaste" | Resolved favourite | same alias rule as AC-R1, no separate test |
| "Toothpaste" with two matching favourites | `ambiguous` with both candidates | core unit test (AC-R3) |
| Unknown product | `unknown` | core unit test (AC-R5) |
| Item already on the list, new request | Quantity merged | core unit test (AC-A2) |
| Same request retried (same `requestId`) | List unchanged while the request record is retained; processed as new after 30 days or once displaced by the 500-record limit | core unit tests (AC-A8, AC-A16–AC-A20); replay in a new process (AC-ST2) |
| Storage unavailable / write fails | Clear error, no success message | storage tests (AC-A14, AC-ST6, AC-ST7); corrupt store through MCP (AC-A15, AC-L4) |
| UI: add and display | Items appear with correct quantities | Playwright flow A (added through the real MCP server, visible after reload) |
| UI: mark as bought | Item disappears from the open list | Playwright flow A; Vitest (store keeps it as `bought`) |
| UI: remove | Only this entry is deleted after confirmation | Playwright flow B; Vitest |
| UI: entry changed in the meantime | No false success, nothing written | Vitest (`ENTRY_NOT_FOUND`, `ENTRY_NOT_OPEN`) |

## Manual end-to-end check with dm and UI


Done for dm (phase 2): request → dm search → selection → saved favourite → item on the list, in Claude Code with both servers ([manual-check.md](manual-check.md#phase-2-run)). With the UI: not run yet – the same flow ending with the item visible in the UI, with Claude Code and the UI on the same store. The automated flow A covers MCP → UI without Claude and dm.

## Stop hook

- **Stop hook** (`.claude/hooks/check.mjs`, Node, no shell): runs typecheck, Vitest and the Prettier check (`prettier --check .`, as `npm run format:check`) when the agent tries to finish, independent of the working directory. On failure, or if a check cannot be started or times out, it exits with code 2 and a readable report, so Claude Code sends the agent back to fix the problem. A loop guard lets the turn end after 3 blocked stops in one turn and then shows an explicit "LOOP GUARD … NOT green" message. If no Vitest tests exist, it says so instead of reporting a plain pass.
- **Skipping unchanged green states:** after a fully green run the hook stores a fingerprint in `<os tmpdir>/einkaufshelfer-stop-hook/<hash of project root>.green.json` (written atomically via temp file + rename). The fingerprint covers `HEAD`, `git status --porcelain` incl. all untracked files, `git diff HEAD`, the content of untracked, non-ignored files and the Node version. If the next call finds the same fingerprint, it exits 0 without output.
  - Fail-safe: every git call has a 5 s timeout; if git is missing, the folder is not a repository, a git call fails or times out, or the cache cannot be read, the checks run. A fingerprint is stored only if all checks passed and the tree did not change while they ran; after any failed, unstartable or timed-out check, or a "no test files" warning, the stored fingerprint is deleted. If writing the cache fails, nothing is stored.
  - Time budget: checks 60 s (typecheck) + 140 s (Vitest) + 50 s (format) plus at most 8 git calls × 5 s = 290 s, inside the 300 s hook timeout in `.claude/settings.json`.
  - **Limit:** git-ignored files are not part of the fingerprint. Changes only there – e.g. `node_modules` after `npm install` without a lockfile change, `.next/`, local stores in `data/` – do not trigger a new run. Reset the cache after such changes:

    ```bash
    node .claude/hooks/check.mjs --reset-cache
    ```

    Deleting the folder `einkaufshelfer-stop-hook` in the OS temp directory has the same effect.

- **Direct calls of the script** (2026-12-07, Windows, Node v26.13.1, `chore/agent-setup` worktree; hook input as JSON on stdin; each failure case reverted afterwards). These calls check the script's logic only; they are **not** evidence of the automatic integration in Claude Code.

  | Case | Result |
  |---|---|
  | Cache reset, then full run, all green | exit 0, no output, 25.2 s, cache stored |
  | Second call, nothing changed | exit 0, no output, **0.38 s** (skipped); third call 0.37 s |
  | Tracked file changed (`docs/manual-check.md`) | runs again (22.5 s), exit 0; same state again → skipped (0.45 s); change reverted → runs again |
  | New untracked file | runs again (21.5 s); unchanged → skipped (0.37 s) |
  | Content of that untracked file changed (status line unchanged: `??`) | runs again (23.7 s) |
  | Untracked file removed | runs again (22.3 s) |
  | Only a git-ignored file changed (`.next/…`) | skipped (0.42 s) – the documented limit |
  | Temporary failing test `tests/hook-check.test.ts` | exit 2, report "FAIL Vitest … blocked stop 1 of 3", **no cache file**; second call runs again, exit 2; test removed → exit 0, cache stored |
  | Badly formatted `src/verify-format.ts` | exit 2, "FAIL Format (npm run format:check) failed with exit code 1", no cache file; file removed → exit 0 |
  | Prettier executable removed from `node_modules` (start error) | without reset: skipped (ignored change, see limit); after `--reset-cache`: exit 2, "FAIL Format … could not be started", no cache file; restored → exit 0 |
  | Not a repository (`GIT_DIR` set to a missing directory) | checks run (22.3 s), exit 0, no cache file; second call runs again (21.8 s) |
  | git not on `PATH` | checks run (21.4 s), exit 0, no cache file; second call runs again |
  | Cache directory not writable (a file in its place, via `TMP`/`TEMP`) | exit 0, nothing stored; second call runs again (21.7 s) |
  | Corrupt cache file (`{ broken`) | checks run (22.6 s), cache rewritten; next call skipped |
  | Untracked file changed 3 s into a run (after `--reset-cache`) | exit 0, **no cache file** (4 of 4 repetitions) |

  Not checked directly: a check or git call that actually times out (same code path as a failed or missing git; timeout values only changed), a change of the Node version, and the loop guard after this change (its code is unchanged).

- **Automatic integration in Claude Code:** verified only for the earlier version of the hook (typecheck and Vitest, no cache), in a real Claude Code turn (Claude desktop app, Windows): with a temporary failing test in `tests/hook-check.test.ts`, the automatically triggered hook blocked the end of the turn and returned the Vitest failure report to Claude ("blocked stop 1 of 3"). After the test was removed, the next stop was not blocked.
  - Not yet verified in a real turn: the current version (format check, skipping) and the loop guard.

  To re-check the integration:
  1. Create `tests/hook-check.test.ts` containing a failing assertion, e.g. `expect(1 + 1).toBe(3)`.
  2. Ask Claude for something trivial. When it tries to finish, the turn must not end; Claude must receive the Vitest failure report.
  3. Delete the test file, let the turn finish, and confirm the hook passes again.
