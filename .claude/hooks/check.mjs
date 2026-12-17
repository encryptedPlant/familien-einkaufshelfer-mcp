// Claude Code Stop hook: runs the typecheck, Vitest and the Prettier check
// before a turn may end.
//
// Exit 0  -> all checks passed, nothing changed since the last fully green run
//            (skipped silently), or the loop guard released a failing state,
//            which is reported to the user via `systemMessage`.
// Exit 2  -> a check failed or could not be started; stderr is fed back to
//            Claude so it keeps working on the cause.
//
// `node .claude/hooks/check.mjs --reset-cache` deletes the stored green
// fingerprint, e.g. after `npm install` (git-ignored files such as
// node_modules are not part of the fingerprint).
//
// Only local tools are run (no network, no AI calls). The checks mirror the
// npm scripts `typecheck`, `test` and `format:check` in package.json; keep
// them in sync.

import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Consecutive blocked stops within one turn before the loop guard gives up. */
const MAX_BLOCKS = 3;
// Worst case: 2 fingerprints x 4 git calls x 5 s + 60 + 140 + 50 s of checks
// = 290 s, inside the 300 s timeout in .claude/settings.json.
const GIT_TIMEOUT_MS = 5_000;
const OUTPUT_TAIL_LINES = 40;
const FINGERPRINT_VERSION = "1";

// The project root is derived from this file's location, never from the cwd.
const projectRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);

const checks = [
  {
    name: "Typecheck",
    script: "npm run typecheck",
    pkg: "typescript",
    bin: "tsc",
    args: ["--noEmit"],
    timeoutMs: 60_000,
  },
  {
    name: "Vitest",
    script: "npm test",
    pkg: "vitest",
    bin: "vitest",
    args: ["run", "--passWithNoTests"],
    timeoutMs: 140_000,
  },
  {
    name: "Format",
    script: "npm run format:check",
    pkg: "prettier",
    bin: "prettier",
    args: ["--check", "."],
    timeoutMs: 50_000,
  },
];

function readHookInput() {
  if (process.stdin.isTTY) return {};
  try {
    const raw = readFileSync(0, "utf8").trim();
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function stateFile(sessionId) {
  const key = createHash("sha256")
    .update(`${projectRoot}\0${sessionId}`)
    .digest("hex");
  return join(tmpdir(), "einkaufshelfer-stop-hook", `${key.slice(0, 32)}.json`);
}

function readBlocks(file) {
  try {
    const blocks = JSON.parse(readFileSync(file, "utf8")).blocks;
    return Number.isInteger(blocks) && blocks > 0 ? blocks : 0;
  } catch {
    return 0;
  }
}

function writeBlocks(file, blocks) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ blocks }));
    return true;
  } catch {
    return false;
  }
}

function clearBlocks(file) {
  try {
    rmSync(file, { force: true });
  } catch {
    // Best effort: a stale counter only shortens the next retry budget.
  }
}

// --- Green cache -----------------------------------------------------------
// One file per project root holds the fingerprint of the last fully green
// run. Any error while computing, reading or writing it means "no cache":
// the checks run, and nothing is stored.

function greenCacheFile() {
  const key = createHash("sha256").update(projectRoot).digest("hex");
  return join(
    tmpdir(),
    "einkaufshelfer-stop-hook",
    `${key.slice(0, 32)}.green.json`,
  );
}

/** Runs git in the project root; returns stdout or null on any failure. */
function git(args) {
  const result = spawnSync("git", args, {
    cwd: projectRoot,
    encoding: "buffer",
    windowsHide: true,
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
    // Read-only status: never take the index lock (parallel sessions).
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
  if (result.error || result.signal || result.status !== 0) return null;
  return result.stdout;
}

/**
 * Fingerprint of everything the checks read that git can see: HEAD, the
 * status incl. untracked files, the diff against HEAD and the content of
 * untracked, non-ignored files, plus the Node version. Null if git is
 * missing, this is not a repository, or anything fails.
 */
function fingerprint() {
  try {
    const head = git(["rev-parse", "--verify", "HEAD"]);
    if (head === null) return null;
    const status = git([
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
    ]);
    if (status === null) return null;
    const diff = git(["diff", "HEAD", "--binary", "--no-ext-diff"]);
    if (diff === null) return null;
    const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"]);
    if (untracked === null) return null;

    const hash = createHash("sha256");
    const part = (label, value) => {
      hash.update(`${label}\0${value.length}\0`);
      hash.update(value);
    };
    part("version", FINGERPRINT_VERSION);
    part("node", process.version);
    part("head", head);
    part("status", status);
    part("diff", diff);
    const paths = untracked.toString("utf8").split("\0").filter(Boolean).sort();
    for (const path of paths) {
      part("untracked", path);
      part("content", readFileSync(join(projectRoot, path)));
    }
    return hash.digest("hex");
  } catch {
    return null;
  }
}

function readGreen(file) {
  try {
    const value = JSON.parse(readFileSync(file, "utf8")).fingerprint;
    return typeof value === "string" && /^[0-9a-f]{64}$/.test(value)
      ? value
      : null;
  } catch {
    return null;
  }
}

/** Atomic write: temp file in the same directory, then rename. */
function writeGreen(file, value) {
  const temp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(temp, JSON.stringify({ fingerprint: value }));
    renameSync(temp, file);
    return true;
  } catch {
    try {
      rmSync(temp, { force: true });
    } catch {
      // Best effort: a stray temp file is never read as a cache.
    }
    return false;
  }
}

function clearGreen(file) {
  try {
    rmSync(file, { force: true });
    return true;
  } catch {
    return false;
  }
}

/** Resolves a package's bin entry to an absolute JS file inside node_modules. */
function resolveBin(pkg, bin) {
  const pkgDir = join(projectRoot, "node_modules", pkg);
  const manifest = JSON.parse(
    readFileSync(join(pkgDir, "package.json"), "utf8"),
  );
  const rel =
    typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.[bin];
  if (!rel) throw new Error(`package "${pkg}" declares no "${bin}" executable`);
  const file = join(pkgDir, rel);
  if (!existsSync(file)) throw new Error(`executable not found: ${file}`);
  return file;
}

function tail(text, lines = OUTPUT_TAIL_LINES) {
  const all = text.replace(/\r\n/g, "\n").trimEnd().split("\n");
  const kept = all.slice(-lines).join("\n");
  return all.length > lines
    ? `[... ${all.length - lines} earlier lines omitted]\n${kept}`
    : kept;
}

function runCheck(check) {
  let binFile;
  try {
    binFile = resolveBin(check.pkg, check.bin);
  } catch (error) {
    return {
      ok: false,
      summary: `could not be started: ${error.message}. Run "npm install" in ${projectRoot}.`,
    };
  }

  // No shell: the node binary is spawned directly with an argument array.
  const result = spawnSync(process.execPath, [binFile, ...check.args], {
    cwd: projectRoot,
    encoding: "utf8",
    windowsHide: true,
    timeout: check.timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
  });
  const output = tail(`${result.stdout ?? ""}${result.stderr ?? ""}`);

  if (result.error) {
    const reason =
      result.error.code === "ETIMEDOUT"
        ? `timed out after ${check.timeoutMs / 1000} s`
        : `could not be started: ${result.error.message}`;
    return { ok: false, summary: reason, output };
  }
  if (result.signal) {
    return {
      ok: false,
      summary: `was terminated by signal ${result.signal}`,
      output,
    };
  }
  if (result.status !== 0) {
    return {
      ok: false,
      summary: `failed with exit code ${result.status}`,
      output,
    };
  }
  const noTests = check.pkg === "vitest" && /No test files found/i.test(output);
  return {
    ok: true,
    summary: noTests ? "passed: no test files found" : "passed",
    noTests,
  };
}

function report(results) {
  return results
    .map(({ check, result }) => {
      const head = `${result.ok ? "OK  " : "FAIL"} ${check.name} (${check.script}) ${result.summary}`;
      return !result.ok && result.output ? `${head}\n${result.output}` : head;
    })
    .join("\n\n");
}

function main() {
  const greenFile = greenCacheFile();
  if (process.argv.includes("--reset-cache")) {
    if (!clearGreen(greenFile)) {
      process.stderr.write(`Stop hook: could not delete ${greenFile}.\n`);
      return 1;
    }
    process.stdout.write("Stop hook: green cache cleared.\n");
    return 0;
  }

  const input = readHookInput();
  const file = stateFile(String(input.session_id ?? "manual"));
  // stop_hook_active is true when Claude is already continuing because this
  // hook blocked an earlier stop in the same turn; otherwise start counting anew.
  const continuing = input.stop_hook_active === true;
  const previousBlocks = continuing ? readBlocks(file) : 0;

  if (!existsSync(join(projectRoot, "package.json"))) {
    process.stderr.write(
      `Stop hook: no package.json found in ${projectRoot}; cannot run checks.\n`,
    );
    return 2;
  }

  // Unchanged since the last fully green run: skip silently.
  const before = fingerprint();
  if (before !== null && readGreen(greenFile) === before) {
    clearBlocks(file);
    return 0;
  }

  const results = checks.map((check) => {
    try {
      return { check, result: runCheck(check) };
    } catch (error) {
      return {
        check,
        result: { ok: false, summary: `crashed: ${error?.message ?? error}` },
      };
    }
  });

  if (results.every(({ result }) => result.ok)) {
    clearBlocks(file);
    if (results.some(({ result }) => result.noTests)) {
      // Not cached: the warning should show again on the next stop.
      clearGreen(greenFile);
      process.stdout.write(
        JSON.stringify({
          systemMessage:
            "Stop hook: typecheck and format check passed; Vitest found no test files, so nothing was tested.",
        }),
      );
      return 0;
    }
    // Store only if the tree did not change while the checks ran.
    if (before !== null && fingerprint() === before) {
      writeGreen(greenFile, before);
    } else {
      clearGreen(greenFile);
    }
    return 0;
  }

  // Never keep a green state once a check failed.
  clearGreen(greenFile);

  const blocks = previousBlocks + 1;
  const failed = results
    .filter(({ result }) => !result.ok)
    .map(({ check }) => check.name);
  const persisted = blocks <= MAX_BLOCKS && writeBlocks(file, blocks);

  if (!persisted && (blocks > MAX_BLOCKS || continuing)) {
    // Loop guard: allow the turn to end, but say clearly that it is NOT green.
    clearBlocks(file);
    const why =
      blocks > MAX_BLOCKS
        ? `after ${MAX_BLOCKS} automatic fix attempts`
        : "and the retry counter could not be stored";
    const message =
      `Stop hook LOOP GUARD: checks are still failing ${why} (${failed.join(", ")}). ` +
      `Claude was allowed to finish anyway - the project is NOT green. ` +
      `Run "npm run typecheck", "npm test" and "npm run format:check" to see the errors.`;
    process.stdout.write(JSON.stringify({ systemMessage: message }));
    process.stderr.write(`${message}\n\n${report(results)}\n`);
    return 0;
  }

  process.stderr.write(
    `Stop hook: checks failed (blocked stop ${blocks} of ${MAX_BLOCKS}). ` +
      `Fix the cause before finishing; do not weaken or delete tests to get green.\n\n` +
      `${report(results)}\n`,
  );
  return 2;
}

let exitCode;
try {
  exitCode = main();
} catch (error) {
  process.stderr.write(
    `Stop hook crashed unexpectedly: ${error?.stack ?? error}\n`,
  );
  exitCode = 2;
}
process.exitCode = exitCode;
