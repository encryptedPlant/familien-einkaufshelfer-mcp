// SPEC §6.7 AC-U16: revision in the page data and outcome of stale actions.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createJsonFileStore } from "../../src/store/json-file-store";
import { changeMessage, refreshesList, settles } from "../../src/web/messages";
import {
  loadShoppingData,
  markBought,
  remove,
  reopen,
} from "../../src/web/shopping";
import { ENTRY_BOUGHT, ENTRY_OPEN, validStore } from "../fixtures/store";
import { makeTempDir, removeTempDir } from "../store/processes";

const NOW = "2026-02-04T09:00:00.000Z";
let dir: string;
let storePath: string;

beforeEach(async () => {
  dir = await makeTempDir();
  storePath = join(dir, "store.json");
  const base = validStore();
  await writeFile(
    storePath,
    JSON.stringify({
      ...base,
      list: [{ ...base.list[0], revision: 4 }, base.list[1]],
    }),
  );
});
afterEach(() => removeTempDir(dir));

const store = () =>
  createJsonFileStore(storePath, { lockRetryIntervalMs: 10, log: () => {} });

describe("AC-U16 in the UI", () => {
  test("the page data carries the revision; a missing one is 0", async () => {
    const data = await loadShoppingData(store(), NOW);
    expect(data).toMatchObject({
      entries: [{ id: ENTRY_OPEN, revision: 4 }],
      done: [{ id: ENTRY_BOUGHT, revision: 0 }],
    });
  });

  test("a stale action is reported as changed and writes nothing", async () => {
    const before = await readFile(storePath);
    expect(await markBought(store(), ENTRY_OPEN, 3, NOW)).toBe("changed");
    expect(await remove(store(), ENTRY_OPEN, 3)).toBe("changed");
    expect(await reopen(store(), ENTRY_BOUGHT, 1)).toBe("changed");
    expect(await readFile(storePath)).toEqual(before);
    expect(await markBought(store(), ENTRY_OPEN, 4, NOW)).toBe("done");
  });

  test.each([undefined, null, "4", -1, 4.5, Number.MAX_SAFE_INTEGER + 1])(
    "the revision %j is refused as invalid and nothing is written",
    async (revision) => {
      const before = await readFile(storePath);
      expect(await markBought(store(), ENTRY_OPEN, revision, NOW)).toBe(
        "invalid",
      );
      expect(await remove(store(), ENTRY_OPEN, revision)).toBe("invalid");
      expect(await reopen(store(), ENTRY_BOUGHT, revision)).toBe("invalid");
      expect(await readFile(storePath)).toEqual(before);
    },
  );

  test("the message names the change, says the action was not carried out, and stays at the entry", () => {
    for (const kind of ["bought", "remove"] as const) {
      expect(changeMessage(kind, "changed", "Seife")).toBe(
        "„Seife“ wurde inzwischen abgehakt und wieder auf die Liste gesetzt. Deine Aktion wurde nicht ausgeführt; die Liste ist jetzt aktuell.",
      );
    }
    expect(changeMessage("reopen", "changed", "Seife")).toBe(
      "„Seife“ wurde inzwischen wieder auf die Liste gesetzt und erneut abgehakt. Deine Aktion wurde nicht ausgeführt; die Liste ist jetzt aktuell.",
    );
    expect(settles("changed")).toBe(false);
    expect(refreshesList("changed")).toBe(true);
  });
});
