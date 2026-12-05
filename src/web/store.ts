// Store access for the Next.js UI (server side only).
//
// The UI uses the same path function and the same JSON file store (with the
// cross-process lock) as the MCP server. Only the project root is found
// differently: Next.js bundles this code into `.next/`, which even contains
// its own package.json, so the location-based lookup of the MCP server would
// point into the build output. The UI therefore takes its start-up directory,
// which `next dev`/`next start` require to be the project root, and verifies
// that it is this project (SPEC A8).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createJsonFileStore } from "../store/json-file-store";
import { resolveStorePath } from "../store/path";
import type { Store } from "../store/store";

export const PACKAGE_NAME = "familien-einkaufshelfer-mcp";

function log(message: string): void {
  process.stderr.write(`[einkaufshelfer ui] ${message}\n`);
}

/**
 * The project root as seen by the UI: the working directory, if it holds
 * this project's package.json. Throws otherwise (e.g. `next start <dir>`
 * from another directory), so a wrong root never yields a wrong store path.
 */
export function uiProjectRoot(cwd: string = process.cwd()): string {
  let name: unknown;
  try {
    name = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8")).name;
  } catch {
    name = undefined;
  }
  if (name !== PACKAGE_NAME) {
    throw new Error(
      `the UI must be started from the project root (no package.json of ${PACKAGE_NAME} in the working directory)`,
    );
  }
  return cwd;
}

/** Absolute store path of the UI: `resolveStorePath` with the UI's root. */
export function uiStorePath(
  env: Readonly<Record<string, string | undefined>> = process.env,
  cwd: string = process.cwd(),
): string {
  return resolveStorePath(env, uiProjectRoot(cwd));
}

export type UiStore =
  { readonly ok: true; readonly store: Store } | { readonly ok: false };

let cached: UiStore | undefined;

/**
 * The UI's store, created once per server process. A path that cannot be
 * resolved is logged (with detail) and reported as `{ ok: false }`; the
 * page then shows a generic setup error without paths.
 */
export function uiStore(): UiStore {
  if (cached !== undefined) return cached;
  try {
    cached = { ok: true, store: createJsonFileStore(uiStorePath(), { log }) };
  } catch (error) {
    log(`store path could not be resolved: ${String(error)}`);
    cached = { ok: false };
  }
  return cached;
}

/**
 * Logs the resolved absolute store path once at server start (called from
 * `instrumentation.ts`), so it can be compared with the MCP server's log.
 */
export function logUiStorePath(): void {
  const resolved = uiStore();
  if (resolved.ok) log(`started; store: ${resolved.store.path}`);
}
