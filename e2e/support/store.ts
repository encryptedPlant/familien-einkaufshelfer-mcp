// Preparing and reading the E2E temp store through the shared Store
// interface (locked update), never by editing the file directly.

import { rm } from "node:fs/promises";
import type { StoreFile } from "../../src/core/types";
import { createJsonFileStore } from "../../src/store/json-file-store";
import { e2eStorePath } from "./env";

/** The E2E temp store, as the UI and the MCP server use it. */
export const e2eStore = () =>
  createJsonFileStore(e2eStorePath(), { log: () => {} });
const store = e2eStore;

/**
 * Replaces the whole store. A file left invalid by a previous test is removed
 * first (the Store refuses to update invalid content).
 */
export async function prepareStore(state: StoreFile): Promise<void> {
  if (!(await store().read()).ok) await rm(e2eStorePath(), { force: true });
  const result = await store().update(() => ({
    ok: true,
    value: undefined,
    next: state,
  }));
  if (!result.ok) throw new Error(result.error.message);
}

export async function readStore(): Promise<StoreFile> {
  const result = await store().read();
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
