import * as nodeFs from "node:fs/promises";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  createJsonFileStore,
  type FileSystem,
} from "../../src/store/json-file-store";
import type { StoreFile } from "../../src/core/types";
import {
  markEntryBoughtInStore,
  removeEntryFromStore,
  reopenEntryInStore,
} from "../../src/store/operations";
import type { Store } from "../../src/store/store";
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
    const result = await markEntryBoughtInStore(store(), ENTRY_OPEN, 0, NOW);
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
      const result = await markEntryBoughtInStore(store(), entryId, 0, NOW);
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
    const result = await markEntryBoughtInStore(failing, ENTRY_OPEN, 0, NOW);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "STORAGE_UNAVAILABLE" },
    });
    expect(await readFile(storePath)).toEqual(before);
  });

  test("a missing store file → ENTRY_NOT_FOUND and no file is created", async () => {
    await nodeFs.rm(storePath);
    const result = await markEntryBoughtInStore(store(), ENTRY_OPEN, 0, NOW);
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
    const result = await removeEntryFromStore(store(), ENTRY_OPEN, 0);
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
      const result = await removeEntryFromStore(store(), entryId, 0);
      expect(result).toMatchObject({ ok: false, error: { code } });
      expect(writes).toBe(0);
      expect(await readFile(storePath)).toEqual(before);
    },
  );

  test("removing twice: the second attempt reports ENTRY_NOT_FOUND, not a second success", async () => {
    expect((await removeEntryFromStore(store(), ENTRY_OPEN, 0)).ok).toBe(true);
    const second = await removeEntryFromStore(store(), ENTRY_OPEN, 0);
    expect(second).toMatchObject({
      ok: false,
      error: { code: "ENTRY_NOT_FOUND" },
    });
    expect(writes).toBe(1);
  });

  test("a corrupt store → STORAGE_CORRUPT and the file is left byte-for-byte unchanged", async () => {
    await writeFile(storePath, "{ not json");
    const before = await readFile(storePath);
    const result = await removeEntryFromStore(store(), ENTRY_OPEN, 0);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "STORAGE_CORRUPT" },
    });
    expect(writes).toBe(0);
    expect(await readFile(storePath)).toEqual(before);
  });
});

describe("reopenEntryInStore (SPEC §6.7, AC-U11–AC-U13)", () => {
  const OTHER = "e0000000-0000-4000-8000-000000000004";

  /** validStore() plus an open entry of the bought product (DAN 100007). */
  function withOpenTwin(): StoreFile {
    const base = validStore();
    return {
      ...base,
      list: [
        ...base.list,
        {
          id: OTHER,
          product: { name: "Zahnseide", dmArticleNumber: "100007" },
          quantity: 1,
          status: "open",
          addedAt: "2026-02-04T09:00:00.000Z",
        },
      ],
    };
  }

  test("AC-U11: persists the reopened entry in one write; the rest of the store is unchanged", async () => {
    const result = await reopenEntryInStore(store(), ENTRY_BOUGHT, 0);
    const expected = validStore();
    const { boughtAt: _dropped, ...reopened } = expected.list[1]!;
    expect(result).toEqual({
      ok: true,
      value: { ...reopened, status: "open", revision: 1 },
    });
    expect(writes).toBe(1);
    expect(await saved()).toEqual({
      ...expected,
      list: [expected.list[0], { ...reopened, status: "open", revision: 1 }],
    });
  });

  test.each([
    ["already open", ENTRY_OPEN, "ENTRY_NOT_BOUGHT"],
    ["removed in the meantime", MISSING, "ENTRY_NOT_FOUND"],
  ])(
    "an entry %s (id %s) → %s; nothing is written",
    async (_, entryId, code) => {
      const before = await readFile(storePath);
      const result = await reopenEntryInStore(store(), entryId, 0);
      expect(result).toMatchObject({ ok: false, error: { code } });
      expect(writes).toBe(0);
      expect(await readFile(storePath)).toEqual(before);
    },
  );

  test("AC-U13: the same product open as another entry → PRODUCT_ALREADY_OPEN; the file is byte-for-byte unchanged", async () => {
    await writeFile(storePath, JSON.stringify(withOpenTwin(), null, 2));
    const before = await readFile(storePath);
    const result = await reopenEntryInStore(store(), ENTRY_BOUGHT, 0);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "PRODUCT_ALREADY_OPEN" },
    });
    expect(writes).toBe(0);
    expect(await readFile(storePath)).toEqual(before);
  });

  test("AC-U13: the conflict check uses the state read under the lock inside update(fn), not a separate read", async () => {
    let reads = 0;
    const locked: Store = {
      path: storePath,
      read: async () => {
        reads++;
        return { ok: true, value: validStore() };
      },
      // The state inside the locked update already contains the open twin,
      // e.g. because another process added it just before.
      update: async (fn) => {
        const decision = fn(withOpenTwin());
        if (!decision.ok) return decision;
        return { ok: true, value: decision.value };
      },
    };
    const result = await reopenEntryInStore(locked, ENTRY_BOUGHT, 0);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "PRODUCT_ALREADY_OPEN" },
    });
    expect(reads).toBe(0);
  });

  test("a failing write → STORAGE_UNAVAILABLE, no success and the file is unchanged", async () => {
    const before = await readFile(storePath);
    const failing = store({
      rename: () =>
        Promise.reject(Object.assign(new Error("denied"), { code: "EACCES" })),
    });
    const result = await reopenEntryInStore(failing, ENTRY_BOUGHT, 0);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "STORAGE_UNAVAILABLE" },
    });
    expect(await readFile(storePath)).toEqual(before);
  });
});
