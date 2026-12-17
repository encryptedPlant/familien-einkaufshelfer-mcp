// SPEC §6.7 AC-U16: the revision is checked under the store lock, and a
// stale action never writes.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { StoreFile } from "../../src/core/types";
import { createJsonFileStore } from "../../src/store/json-file-store";
import {
  markEntryBoughtInStore,
  removeEntryFromStore,
  reopenEntryInStore,
} from "../../src/store/operations";
import type { Store } from "../../src/store/store";
import { ENTRY_BOUGHT, ENTRY_OPEN, validStore } from "../fixtures/store";
import { makeTempDir, removeTempDir } from "./processes";

const NOW = "2026-03-05T16:20:00.000Z";
let dir: string;
let storePath: string;

beforeEach(async () => {
  dir = await makeTempDir();
  storePath = join(dir, "store.json");
  await writeFile(storePath, JSON.stringify(validStore(), null, 2));
});
afterEach(() => removeTempDir(dir));

const store = () =>
  createJsonFileStore(storePath, { lockRetryIntervalMs: 10, log: () => {} });

/** validStore() with both entries at revision 1. */
function reopenedSince(): StoreFile {
  const base = validStore();
  return { ...base, list: base.list.map((e) => ({ ...e, revision: 1 })) };
}

const ACTIONS = [
  ["bought", (s: Store) => markEntryBoughtInStore(s, ENTRY_OPEN, 0, NOW)],
  ["remove", (s: Store) => removeEntryFromStore(s, ENTRY_OPEN, 0)],
  ["reopen", (s: Store) => reopenEntryInStore(s, ENTRY_BOUGHT, 0)],
] as const;

describe("AC-U16: stale actions", () => {
  test.each(ACTIONS)(
    "%s with an old revision → ENTRY_CHANGED; the file is byte-for-byte unchanged",
    async (_, action) => {
      await writeFile(storePath, JSON.stringify(reopenedSince(), null, 2));
      const before = await readFile(storePath);
      expect(await action(store())).toMatchObject({
        ok: false,
        error: { code: "ENTRY_CHANGED" },
      });
      expect(await readFile(storePath)).toEqual(before);
    },
  );

  test.each(ACTIONS)(
    "%s: the check uses the state read under the lock inside update(fn), not a separate read",
    async (_, action) => {
      let reads = 0;
      const locked: Store = {
        path: storePath,
        read: async () => {
          reads++;
          return { ok: true, value: validStore() };
        },
        // Reopened by another process just before the lock was taken.
        update: async (fn) => {
          const decision = fn(reopenedSince());
          return decision.ok ? { ok: true, value: decision.value } : decision;
        },
      };
      expect(await action(locked)).toMatchObject({
        ok: false,
        error: { code: "ENTRY_CHANGED" },
      });
      expect(reads).toBe(0);
    },
  );

  test("A13: a file without revisions is used as before; only reopening adds the field", async () => {
    const s = store();
    expect((await markEntryBoughtInStore(s, ENTRY_OPEN, 0, NOW)).ok).toBe(true);
    expect(await readFile(storePath, "utf8")).not.toContain("revision");
    expect((await reopenEntryInStore(s, ENTRY_OPEN, 0)).ok).toBe(true);
    const list = JSON.parse(await readFile(storePath, "utf8")).list;
    expect(list[0]).toMatchObject({ id: ENTRY_OPEN, revision: 1 });
    expect(list[1]).not.toHaveProperty("revision");
  });
});
