// Shared settings of the E2E run (see playwright.config.ts).

import { basename, dirname, isAbsolute } from "node:path";
import type { StoreFile } from "../../src/core/types";

/** Own port, so a running dev server on 3000 is never reused. */
export const E2E_PORT = 3100;

/** Environment variable holding the absolute temp store path of the run. */
export const E2E_STORE_ENV = "EINKAUFSHELFER_E2E_STORE";

export function e2eStorePath(): string {
  const path = process.env[E2E_STORE_ENV];
  if (path === undefined || !isAbsolute(path)) {
    throw new Error(`${E2E_STORE_ENV} must hold an absolute path`);
  }
  return path;
}

/** Product name unique to this run, only present in the store before the build. */
export function canaryName(storePath: string = e2eStorePath()): string {
  return `Kanarienprodukt ${basename(dirname(storePath))}`;
}

export function canaryStore(storePath: string = e2eStorePath()): StoreFile {
  const name = canaryName(storePath);
  return {
    version: 1,
    favorites: [
      {
        id: "c0000000-0000-4000-8000-000000000001",
        name,
        category: "Testkategorie",
        aliases: [`${name} Alias`],
        createdAt: "2026-01-01T08:00:00.000Z",
      },
    ],
    list: [
      {
        id: "c0000000-0000-4000-8000-000000000002",
        product: { name, dmArticleNumber: "999999" },
        quantity: 7,
        status: "open",
        addedAt: "2026-01-01T08:00:00.000Z",
      },
    ],
    processedRequests: [],
  };
}
