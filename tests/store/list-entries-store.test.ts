import * as nodeFs from "node:fs/promises";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  createJsonFileStore,
  type FileSystem,
} from "../../src/store/json-file-store";
import {
  markEntryBoughtInStore,
  removeEntryFromStore,
} from "../../src/store/operations";
import { ENTRY_BOUGHT, ENTRY_OPEN, validStore } from "../fixtures/store";
import { makeTempDir, removeTempDir } from "./processes";

const NOW = "2026-03-05T16:20:00.000Z";
const MISSING = "e0000000-0000-4000-8000-0000000000ff";

let dir: string;
let storePath: string;
let writes: number;
let logged: string[];

beforeEach(async () => {
  dir = await makeTempDir();
  storePath = join(dir, "store.json");
  writes = 0;
  logged = [];
  await writeFile(storePath, JSON.stringify(validStore(), null, 2));
});
afterEach(async () => {
  await removeTempDir(dir);
});

function store(fs: Partial<FileSystem> = {}) {
  return createJsonFileStore(storePath, {
    lockRetryIntervalMs: 10,
    renameTimeoutMs: 100,
    log: (m) => logged.push(m),
    fs: {
      writeFile: (p, d, o) => {
        writes++;
        return nodeFs.writeFile(p, d, o);
      },
      ...fs,
    },
  });
}

async function saved() {
  return JSON.parse(await readFile(storePath, "utf8"));
}

describe("markEntryBoughtInStore (SPEC §6.7)", () => {
  test("AC-U2: persists status bought and boughtAt in one write; the rest of the store is unchanged", async () => {
    const result = await markEntryBoughtInStore(store(), ENTRY_OPEN, NOW);
    expect(result).toMatchObject({
      ok: true,
      value: { id: ENTRY_OPEN, status: "bought", boughtAt: NOW },
    });
    expect(writes).toBe(1);
    const expected = validStore();
    expect(await saved()).toEqual({
      ...expected,
      list: [
        { ...expected.list[0], status: "bought", boughtAt: NOW },
        expected.list[1],
      ],
    });
  });

  test.each([
    ["already bought", ENTRY_BOUGHT, "ENTRY_NOT_OPEN"],
    ["removed in the meantime", MISSING, "ENTRY_NOT_FOUND"],
  ])(
    "an entry %s (id %s) → %s; nothing is written",
    async (_, entryId, code) => {
      const before = await readFile(storePath);
      const result = await markEntryBoughtInStore(store(), entryId, NOW);
      expect(result).toMatchObject({ ok: false, error: { code } });
      expect(writes).toBe(0);
      expect(await readFile(storePath)).toEqual(before);
    },
  );

  test("a failing write → STORAGE_UNAVAILABLE, no success and the file is unchanged", async () => {
    const before = await readFile(storePath);
    const failing = store({
      rename: () =>
        Promise.reject(Object.assign(new Error("denied"), { code: "EACCES" })),
    });
    const result = await markEntryBoughtInStore(failing, ENTRY_OPEN, NOW);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "STORAGE_UNAVAILABLE" },
    });
    expect(await readFile(storePath)).toEqual(before);
  });

  test("a missing store file → ENTRY_NOT_FOUND and no file is created", async () => {
    await nodeFs.rm(storePath);
    const result = await markEntryBoughtInStore(store(), ENTRY_OPEN, NOW);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "ENTRY_NOT_FOUND" },
    });
    await expect(nodeFs.stat(storePath)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});

describe("removeEntryFromStore (SPEC §6.7, A7)", () => {
  test("AC-U3: deletes only this entry in one write; favourites, other entries and processed requests stay", async () => {
    const result = await removeEntryFromStore(store(), ENTRY_OPEN);
    expect(result).toMatchObject({ ok: true, value: { id: ENTRY_OPEN } });
    expect(writes).toBe(1);
    const expected = validStore();
    expect(await saved()).toEqual({ ...expected, list: [expected.list[1]] });
  });

  test.each([
    ["bought in the meantime", ENTRY_BOUGHT, "ENTRY_NOT_OPEN"],
    ["already removed", MISSING, "ENTRY_NOT_FOUND"],
  ])(
    "an entry %s (id %s) → %s; nothing is written",
    async (_, entryId, code) => {
      const before = await readFile(storePath);
      const result = await removeEntryFromStore(store(), entryId);
      expect(result).toMatchObject({ ok: false, error: { code } });
      expect(writes).toBe(0);
      expect(await readFile(storePath)).toEqual(before);
    },
  );

  test("removing twice: the second attempt reports ENTRY_NOT_FOUND, not a second success", async () => {
    expect((await removeEntryFromStore(store(), ENTRY_OPEN)).ok).toBe(true);
    const second = await removeEntryFromStore(store(), ENTRY_OPEN);
    expect(second).toMatchObject({
      ok: false,
      error: { code: "ENTRY_NOT_FOUND" },
    });
    expect(writes).toBe(1);
  });

  test("a corrupt store → STORAGE_CORRUPT and the file is left byte-for-byte unchanged", async () => {
    await writeFile(storePath, "{ not json");
    const before = await readFile(storePath);
    const result = await removeEntryFromStore(store(), ENTRY_OPEN);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "STORAGE_CORRUPT" },
    });
    expect(writes).toBe(0);
    expect(await readFile(storePath)).toEqual(before);
  });
});
