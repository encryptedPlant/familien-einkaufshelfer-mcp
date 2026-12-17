# Familien-Einkaufshelfer (MCP)

An MCP server and a small local web UI that turn everyday shopping requests in a chat with Claude into a clean family shopping list: requested items are matched to saved favourites, ambiguities are reported instead of guessed, and technical retries are recognised while their request records are retained.

<p>
  <img src="docs/assets/ui.png" alt="Shopping list UI on the desktop: open list on the left, recent purchases and favourites on the right (fictional sample data)" width="72%">
  <img src="docs/assets/ui-mobile.png" alt="The same list on a phone-sized screen" width="22%">
</p>

## What it does

- **In the chat:** "Two packs of the usual wet wipes and a different toothpaste this time" – Claude interprets the sentence and calls this server's tools with structured input.
- **Favourites & dm search:** known items are resolved to the family's saved favourites; for new products Claude searches [dm's public MCP server](https://mcp.dm.de/mcp) and, after confirmation, saves the choice as a favourite.
- **Shopping list UI:** a German web page on `127.0.0.1` shows the open list; items can be ticked off or removed, and purchases of the last 24 hours can be put back. Items added in the chat appear in the open page within about 10 seconds, without a reload.

## Example

```text
You:    We need two packs of the usual wet wipes – and toothpaste.
Claude: → resolve_items([{ term: "usual wet wipes", quantity: 2 }, { term: "toothpaste", quantity: 1 }])
        ← wet wipes: resolved · toothpaste: ambiguous (2 favourites)
Claude: I added the wet wipes (2×). Which toothpaste – the mint one or the herbal one?
You:    Herbal.
Claude: → add_to_shopping_list({ requestId, items: [...] })
        ← added; wet wipes already on the list → quantity increased instead of a second entry
```

*(Fictional example; all data in this repository is fictional.)*

## Architecture

```mermaid
flowchart LR
  U[You - text or voice] --> C["AI client (Claude)<br/>interprets language,<br/>orchestrates both servers"]
  C <-->|MCP over HTTP| DM["dm public MCP server<br/>product search (read-only)"]
  C <-->|MCP over stdio| S["einkaufshelfer MCP server<br/>5 deterministic tools"]
  S --> ST[("Local JSON store<br/>cross-process lock")]
  UI["Next.js UI on 127.0.0.1<br/>Server Actions"] --> ST
```

The two MCP servers are combined **by the client**: Claude searches at dm and passes the selected product to this server. This server never calls dm itself.

| Tool | Purpose |
|---|---|
| `resolve_items` | Maps terms to favourites: `resolved`, `ambiguous` (with candidates) or `unknown`. Read-only. |
| `add_to_shopping_list` | Adds favourites or dm products; merges quantities; idempotent per `requestId` while the request record is retained. |
| `get_shopping_list` | Open entries, oldest first. Read-only. |
| `get_favorites` | Saved favourites with aliases and dm identifiers. Read-only. |
| `save_favorite` | Saves a new favourite; aliases must be unique. |

## Design decisions

1. **Language in the client, rules in the server.** The LLM handles free-form language; everything that must be correct (matching, merging, duplicates) is deterministic, pure TypeScript and covered by unit tests.
2. **Ask instead of guess.** `resolve_items` never picks at random. An ambiguous term returns all candidates, and the tool descriptions tell the client to ask back.
3. **Idempotent writes.** Every `add_to_shopping_list` call carries a `requestId`. A retry with the same payload returns the stored result (`replayed: true`); the same ID with a different payload is rejected (SHA-256 hash over the canonical payload). Retries do not add items again while the request record is retained: up to 30 days, subject to the 500-record limit. A later retry with the same `requestId` is processed as a new request and can increase the quantity again. Technical retries happen within seconds, so older records are removed with the next new request. This bounds the processed-request history; shopping entries and purchase history are unaffected.
4. **One JSON file, two processes.** The MCP server and the UI are separate processes sharing one store. Every change runs read → modify → write under an exclusive cross-process lock and replaces the file via temp file + rename, so concurrent writes cannot overwrite each other. Deliberate trade-off: no database, single machine only – one family on one computer needs no extra service, and a JSON file is easy to inspect and back up. With several devices or users, a SQLite adapter behind the same `Store` interface (`read`, `update(fn)`) would be a possible alternative.
5. **No action on an outdated view.** An entry that was ticked off and put back looks exactly as before, so a click in a second, older tab could delete or tick off something the family still needs. Each reopening therefore raises a small revision number on the entry. Every action in the UI carries the revision the page showed; under the store lock an outdated one is refused and nothing is written.
6. **No API layer for the UI.** The UI is rendered on the server and changes data through Next.js Server Actions using the same store logic as the MCP server. It only listens on `127.0.0.1`. The open page polls (every 10 seconds while visible, and on focus) instead of using WebSockets: one file on one machine does not need a push channel.

## Security

- **Local only, by design:** the UI binds to `127.0.0.1` and has no login. Server Actions require a matching `Origin`, and the `Host` header is restricted to `127.0.0.1`, `localhost` and `[::1]` to block DNS-rebinding attacks from a local browser.
- **Strict input handling:** all tool input is validated with Zod and size limits; errors are returned as structured tool results without file paths, OS messages or store content (details go to stderr only).
- **Honest tool annotations:** `readOnlyHint`, `idempotentHint`, `destructiveHint` and `openWorldHint` are set per tool.
- **Untrusted product text:** names and descriptions coming from dm's server are treated as data, not instructions. Saving a favourite requires the user's explicit confirmation in the chat. Known limitation: stored text is not sanitised for invisible Unicode characters, so the client must still treat it as untrusted (prompt-injection risk).
- **No secrets, no real data:** no API keys are needed; `data/` contains fictional sample data only, and the store files are git-ignored.

## Quickstart

Requirements: Node.js 22.12+, 24 or 26+, npm.

```bash
npm ci
cp .env.example .env.local                                 # UI uses data/demo-store.json
EINKAUFSHELFER_DATA_FILE=data/demo-store.json npm run seed # fictional favourites
npm run build && npm run start                             # UI on http://127.0.0.1:3000
```

**With Claude Code:** open a new Claude Code session in the project folder and approve the two project servers from `.mcp.json` (`einkaufshelfer` with the demo store, and `dm-drogeriemarkt`). Then ask Claude to add something to the shopping list; the open UI shows it within about 10 seconds.

**After an update of this project:** restart the UI server and all Claude Code sessions that use this MCP server. A server still running an older version checks the store file strictly and reports `STORAGE_CORRUPT` as soon as the list contains an entry that was put back with the new version. It does not change the file, and the error is gone after the restart.

## Tests

```bash
npm run typecheck
npm test            # Vitest: core, store, MCP and UI logic
npm run test:e2e    # Playwright against the production build with a temp store
```

- **506 Vitest tests** and **30 Playwright tests**. In phases 1–2, for the retention of processed requests and for the logic behind reopening, automatic refresh and outdated actions, the tests were written before the implementation and seen failing first; most UI and Playwright tests were written together with the code and checked with deliberately broken variants.
- The Playwright tests run against the **production build** with a temp store that the **real MCP server process** also uses: an item added through MCP shows up in the open page without a reload and is marked as bought there.
- Concurrency and crash cases run in **real separate OS processes** (two writers, a killed lock holder, a replay after restart).
- The MCP tests start the **real server process** through the official SDK client.
- **Deliberately broken variants** of the code (e.g. merging into bought entries, hash ignoring order) were used to check that the tests actually catch bugs.

Details, test protocols and manual runs with Claude Code: [docs/verification.md](docs/verification.md) and [docs/manual-check.md](docs/manual-check.md).

## Built with Claude Code

This project is also an experiment in agentic development:

- **Spec first:** requirements and acceptance criteria in [`SPEC.md`](SPEC.md); tests are named after them (e.g. `AC-R3: …`).
- **`AGENTS.md`:** architecture rules, commands and conventions for every coding agent, including the checks to run before handing work over. `CLAUDE.md` imports it and adds only the Claude Code stop hook.
- **Skill `spec-driven-change`:** the order of work for behaviour changes (SPEC first, failing tests, mutation check, docs, commit proposal) in `.agents/skills/`; `.claude/skills/` only points to it.
- **Stop hook (Claude Code):** typecheck, Vitest and the Prettier check run automatically when the agent tries to finish; a failing check sends it back to fix the problem. If nothing changed since the last fully green run, the hook skips.
- **Human review:** every change is reviewed against the spec before it is committed.

## Status & next steps

Phases 1–3 are done: core logic, JSON store, MCP server with five tools, dm integration via the client, and the shopping UI, redesigned for phones first, with reopening of recent purchases and automatic refresh. Processed request records are limited to 30 days and at most 500 (SPEC §4.5). This bounds the processed-request history; shopping entries and purchase history are unaffected. Not yet done: a manual run with Claude Code and the UI on the same store. Next: CI with ESLint, suggestions for items that run out soon, and an MCP tool for marking items as bought, e.g. from a receipt photo or PDF invoice.

## Disclaimer

Private learning and portfolio project. Not affiliated with or endorsed by dm-drogerie markt.
