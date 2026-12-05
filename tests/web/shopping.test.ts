import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createJsonFileStore } from "../../src/store/json-file-store";
import { changeMessage, packs } from "../../src/web/messages";
import { loadShoppingData, markBought, remove } from "../../src/web/shopping";
import { wetWipes } from "../fixtures/favorites";
import { ENTRY_BOUGHT, ENTRY_OPEN, validStore } from "../fixtures/store";
import { makeTempDir, removeTempDir } from "../store/processes";

const NOW = "2026-03-05T16:20:00.000Z";
const MISSING = "e0000000-0000-4000-8000-0000000000ff";
const SECRET = "VERTRAULICH-7f3a";

let dir: string;
let storePath: string;

beforeEach(async () => {
  dir = await makeTempDir();
  storePath = join(dir, "store.json");
  await writeFile(storePath, JSON.stringify(validStore(), null, 2));
});
afterEach(async () => {
  await removeTempDir(dir);
});

const store = () =>
  createJsonFileStore(storePath, { lockRetryIntervalMs: 10, log: () => {} });

describe("loadShoppingData (SPEC AC-U1, AC-U4)", () => {
  test("AC-U1/AC-U4: open entries only, with name, quantity, category and link; favourites by name", async () => {
    const data = await loadShoppingData(store());
    expect(data).toMatchObject({ status: "ok", missing: false });
    if (data.status !== "ok") throw new Error("expected data");
    expect(data.entries).toEqual([
      {
        id: ENTRY_OPEN,
        name: wetWipes.name,
        quantity: 2,
        category: wetWipes.category,
        dmUrl: "https://www.dm.de/beispiel-feuchttuecher-sensitiv-p100001.html",
      },
    ]);
    const names = data.favorites.map((f) => f.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "de")));
    expect(data.favorites).toContainEqual({
      id: wetWipes.id,
      name: wetWipes.name,
      category: wetWipes.category,
      aliases: wetWipes.aliases,
    });
  });

  test("reads freshly on every call: a change by another writer is visible", async () => {
    const s = store();
    await loadShoppingData(s);
    await writeFile(
      storePath,
      JSON.stringify({ ...validStore(), list: [] }, null, 2),
    );
    expect(await loadShoppingData(s)).toMatchObject({ entries: [] });
  });

  test("a missing store file is an empty list marked as missing, and is not created", async () => {
    await rm(storePath);
    expect(await loadShoppingData(store())).toEqual({
      status: "ok",
      missing: true,
      entries: [],
      favorites: [],
    });
    await expect(readFile(storePath)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  test("a corrupt store is an error, not an empty list, and carries no content or path", async () => {
    await writeFile(storePath, `{ "version": 1, "favorites": "${SECRET}" }`);
    const data = await loadShoppingData(store());
    expect(data).toEqual({ status: "error", reason: "corrupt" });
    expect(JSON.stringify(data)).not.toContain(SECRET);
  });

  test("an unreadable store is an error, not an empty list", async () => {
    const failing = createJsonFileStore(storePath, {
      log: () => {},
      fs: {
        readFile: () =>
          Promise.reject(
            Object.assign(new Error(`EACCES ${storePath}`), { code: "EACCES" }),
          ),
      },
    });
    const data = await loadShoppingData(failing);
    expect(data).toEqual({ status: "error", reason: "unavailable" });
    expect(JSON.stringify(data)).not.toContain(dir);
  });

  test("an unresolved store path is a setup error", async () => {
    expect(await loadShoppingData(undefined)).toEqual({
      status: "error",
      reason: "setup",
    });
  });
});

describe("markBought / remove outcomes (SPEC §6.7)", () => {
  test("AC-U2: bought is persisted and reported as done", async () => {
    expect(await markBought(store(), ENTRY_OPEN, NOW)).toBe("done");
    const saved = JSON.parse(await readFile(storePath, "utf8"));
    expect(saved.list[0]).toMatchObject({ status: "bought", boughtAt: NOW });
  });

  test("AC-U3: remove is persisted and reported as done", async () => {
    expect(await remove(store(), ENTRY_OPEN)).toBe("done");
    const saved = JSON.parse(await readFile(storePath, "utf8"));
    expect(saved.list.map((e: { id: string }) => e.id)).toEqual([ENTRY_BOUGHT]);
  });

  test("already bought or removed entries are reported as such, never as done", async () => {
    expect(await markBought(store(), ENTRY_BOUGHT, NOW)).toBe("not-open");
    expect(await remove(store(), ENTRY_BOUGHT)).toBe("not-open");
    expect(await markBought(store(), MISSING, NOW)).toBe("not-found");
    expect(await remove(store(), MISSING)).toBe("not-found");
  });

  test.each([undefined, "", "Feuchttücher", 1, { id: ENTRY_OPEN }])(
    "an invalid entry id %j is refused and nothing is written",
    async (input) => {
      const before = await readFile(storePath);
      expect(await markBought(store(), input, NOW)).toBe("invalid");
      expect(await remove(store(), input)).toBe("invalid");
      expect(await readFile(storePath)).toEqual(before);
    },
  );

  test("storage errors map to unavailable / corrupt; the store is unchanged", async () => {
    await writeFile(storePath, "{ not json");
    expect(await remove(store(), ENTRY_OPEN)).toBe("corrupt");
    expect(await readFile(storePath, "utf8")).toBe("{ not json");
    const failing = createJsonFileStore(storePath, {
      log: () => {},
      fs: {
        readFile: () =>
          Promise.reject(Object.assign(new Error("x"), { code: "EIO" })),
      },
    });
    expect(await markBought(failing, ENTRY_OPEN, NOW)).toBe("unavailable");
    expect(await markBought(undefined, ENTRY_OPEN, NOW)).toBe("setup");
  });
});

describe("UI texts", () => {
  test("quantities are sales packs", () => {
    expect(packs(1)).toBe("1 Packung");
    expect(packs(2)).toBe("2 Packungen");
  });

  test("only a confirmed change reads as success; other outcomes say nothing was changed", () => {
    expect(changeMessage("bought", "done", "Seife")).toBe(
      "„Seife“ ist als gekauft markiert.",
    );
    for (const outcome of ["not-found", "not-open"] as const) {
      for (const kind of ["bought", "remove"] as const) {
        const text = changeMessage(kind, outcome, "Seife");
        expect(text).toMatch(/nichts geändert|nicht entfernt/);
      }
    }
    for (const outcome of [
      "unavailable",
      "corrupt",
      "setup",
      "network",
    ] as const) {
      expect(changeMessage("remove", outcome, "Seife")).toMatch(
        /nicht gespeichert|nicht bestätigt/,
      );
    }
  });
});
