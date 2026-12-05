import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { canaryStore, E2E_PORT, E2E_STORE_ENV } from "./e2e/support/env";

// The E2E run tests the production build: `next build`, then `next start` on
// 127.0.0.1 with a port of its own, never reusing a running (dev) server.
//
// Store: one absolute temp file for the whole run, passed explicitly to the
// test server and to the MCP processes started by the tests. It is created
// once in the main process (worker processes inherit the variable). Before the
// build it holds a canary product, so a test can check that no store content
// ends up in the build output. Variables in process.env take precedence over
// .env files, so a local .env.local cannot redirect the test server (and the
// app reads no other variable).
if (process.env[E2E_STORE_ENV] === undefined) {
  const dir = mkdtempSync(join(tmpdir(), "einkaufshelfer-e2e-"));
  const store = join(dir, "store.json");
  writeFileSync(store, `${JSON.stringify(canaryStore(store), null, 2)}\n`);
  process.env[E2E_STORE_ENV] = store;
}
const storePath = process.env[E2E_STORE_ENV]!;
const baseURL = `http://127.0.0.1:${E2E_PORT}`;

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  // All tests share one server and one store: run them one after another;
  // every test prepares the store state it needs.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npm run start -- --port ${E2E_PORT}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 240_000,
    stdout: "pipe",
    stderr: "pipe",
    env: { EINKAUFSHELFER_DATA_FILE: storePath },
  },
});
