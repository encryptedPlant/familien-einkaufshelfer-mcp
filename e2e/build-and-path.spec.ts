// The built Next.js project: no store data in the build output, and the
// UI resolves the same absolute store path as the MCP server (SPEC A8),
// including the default path. Only the logged paths are compared; neither
// process reads or writes a store here (no page request, no tool call).

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { canaryName, E2E_PORT } from "./support/env";
import { MCP_ENTRY, ROOT } from "./support/mcp";

const NEXT_BIN = join(ROOT, "node_modules", "next", "dist", "bin", "next");
const running = new Set<ChildProcess>();

test.afterEach(() => {
  for (const child of running) child.kill();
  running.clear();
});

/** Starts a process and resolves with the first stderr/stdout match. */
function startAndMatch(
  args: string[],
  cwd: string,
  env: Record<string, string>,
  pattern: RegExp,
): Promise<string> {
  const child = spawn(process.execPath, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  running.add(child);
  return new Promise((resolve, reject) => {
    let output = "";
    const onData = (chunk: Buffer) => {
      output += String(chunk);
      const match = pattern.exec(output);
      if (match?.[1] !== undefined) resolve(match[1].trim());
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.once("exit", (code) =>
      reject(new Error(`exited with ${code} before logging:\n${output}`)),
    );
  });
}

const uiPath = (env: Record<string, string>, port: number) =>
  startAndMatch(
    [NEXT_BIN, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    ROOT,
    env,
    /\[einkaufshelfer ui\] started; store: (.+)\r?\n/,
  );

const mcpPath = (env: Record<string, string>) =>
  startAndMatch(
    [MCP_ENTRY],
    tmpdir(),
    env,
    /\[einkaufshelfer mcp\] started; store: (.+)\r?\n/,
  );

test("the build output contains no store content", async () => {
  // The store held this run's canary product while `next build` ran.
  const canary = canaryName();
  const hits: string[] = [];
  async function scan(dir: string): Promise<void> {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, item.name);
      if (item.isDirectory()) {
        // dev: `next dev` output; cache: compiler caches, not build output.
        if (dir === join(ROOT, ".next") && ["dev", "cache"].includes(item.name))
          continue;
        await scan(path);
      } else if ((await readFile(path, "utf8")).includes(canary)) {
        hits.push(path);
      }
    }
  }
  expect(existsSync(join(ROOT, ".next", "BUILD_ID"))).toBe(true);
  await scan(join(ROOT, ".next"));
  expect(hits).toEqual([]);
});

test.describe("same store path for the built UI and the MCP server", () => {
  test.describe.configure({ timeout: 60_000 });

  test("default path (variable empty, so no .env file can set it)", async () => {
    const env = { EINKAUFSHELFER_DATA_FILE: "" };
    const [ui, mcp] = await Promise.all([
      uiPath(env, E2E_PORT + 1),
      mcpPath(env),
    ]);
    expect(ui).toBe(join(ROOT, "data", "store.json"));
    expect(mcp).toBe(ui);
  });

  test("relative path is resolved against the project root by both", async () => {
    const env = { EINKAUFSHELFER_DATA_FILE: "data/e2e-path-check.json" };
    const [ui, mcp] = await Promise.all([
      uiPath(env, E2E_PORT + 2),
      mcpPath(env),
    ]);
    expect(ui).toBe(join(ROOT, "data", "e2e-path-check.json"));
    expect(mcp).toBe(ui);
    expect(existsSync(ui)).toBe(false);
  });
});
