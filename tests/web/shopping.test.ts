import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createJsonFileStore } from "../../src/store/json-file-store";
import {
  boughtTimeLabel,
  changeMessage,
  packs,
  quantityPrefix,
  refreshesList,
  settles,
} from "../../src/web/messages";
import {
  loadShoppingData,
  markBought,
  remove,
  reopen,
} from "../../src/web/shopping";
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
    const data = await loadShoppingData(store(), NOW);
    expect(data).toMatchObject({ status: "ok", missing: false });
    if (data.status !== "ok") throw new Error("expected data");
    expect(data.entries).toEqual([
      {
        id: ENTRY_OPEN,
        revision: 0,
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
    await loadShoppingData(s, NOW);
    await writeFile(
      storePath,
      JSON.stringify({ ...validStore(), list: [] }, null, 2),
    );
    expect(await loadShoppingData(s, NOW)).toMatchObject({ entries: [] });
  });

  test("a missing store file is an empty list marked as missing, and is not created", async () => {
    await rm(storePath);
    expect(await loadShoppingData(store(), NOW)).toEqual({
      status: "ok",
      missing: true,
      entries: [],
      favorites: [],
      done: [],
    });
    await expect(readFile(storePath)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  test("a corrupt store is an error, not an empty list, and carries no content or path", async () => {
    await writeFile(storePath, `{ "version": 1, "favorites": "${SECRET}" }`);
    const data = await loadShoppingData(store(), NOW);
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
    const data = await loadShoppingData(failing, NOW);
    expect(data).toEqual({ status: "error", reason: "unavailable" });
    expect(JSON.stringify(data)).not.toContain(dir);
  });

  test("an unresolved store path is a setup error", async () => {
    expect(await loadShoppingData(undefined, NOW)).toEqual({
      status: "error",
      reason: "setup",
    });
  });
});

describe("markBought / remove outcomes (SPEC §6.7)", () => {
  test("AC-U2: bought is persisted and reported as done", async () => {
    expect(await markBought(store(), ENTRY_OPEN, 0, NOW)).toBe("done");
    const saved = JSON.parse(await readFile(storePath, "utf8"));
    expect(saved.list[0]).toMatchObject({ status: "bought", boughtAt: NOW });
  });

  test("AC-U3: remove is persisted and reported as done", async () => {
    expect(await remove(store(), ENTRY_OPEN, 0)).toBe("done");
    const saved = JSON.parse(await readFile(storePath, "utf8"));
    expect(saved.list.map((e: { id: string }) => e.id)).toEqual([ENTRY_BOUGHT]);
  });

  test("already bought or removed entries are reported as such, never as done", async () => {
    expect(await markBought(store(), ENTRY_BOUGHT, 0, NOW)).toBe("not-open");
    expect(await remove(store(), ENTRY_BOUGHT, 0)).toBe("not-open");
    expect(await markBought(store(), MISSING, 0, NOW)).toBe("not-found");
    expect(await remove(store(), MISSING, 0)).toBe("not-found");
  });

  test.each([undefined, "", "Feuchttücher", 1, { id: ENTRY_OPEN }])(
    "an invalid entry id %j is refused and nothing is written",
    async (input) => {
      const before = await readFile(storePath);
      expect(await markBought(store(), input, 0, NOW)).toBe("invalid");
      expect(await remove(store(), input, 0)).toBe("invalid");
      expect(await readFile(storePath)).toEqual(before);
    },
  );

  test("storage errors map to unavailable / corrupt; the store is unchanged", async () => {
    await writeFile(storePath, "{ not json");
    expect(await remove(store(), ENTRY_OPEN, 0)).toBe("corrupt");
    expect(await readFile(storePath, "utf8")).toBe("{ not json");
    const failing = createJsonFileStore(storePath, {
      log: () => {},
      fs: {
        readFile: () =>
          Promise.reject(Object.assign(new Error("x"), { code: "EIO" })),
      },
    });
    expect(await markBought(failing, ENTRY_OPEN, 0, NOW)).toBe("unavailable");
    expect(await markBought(undefined, ENTRY_OPEN, 0, NOW)).toBe("setup");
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

describe("done section and reopen (SPEC §6.7, AC-U11–AC-U14)", () => {
  const BOUGHT_AT = "2026-02-03T17:45:00.000Z";

  test("AC-U14: purchases of the last 24 hours are listed under done, computed with the given time", async () => {
    const data = await loadShoppingData(store(), "2026-02-04T17:45:00.000Z");
    if (data.status !== "ok") throw new Error("expected data");
    expect(data.done).toEqual([
      {
        id: ENTRY_BOUGHT,
        revision: 0,
        name: "Zahnseide mint",
        quantity: 1,
        boughtAt: BOUGHT_AT,
        boughtLabel: expect.stringMatching(/^(heute|gestern), \d\d:\d\d$/),
      },
    ]);
  });

  test("AC-U14: older purchases are not listed but stay stored unchanged", async () => {
    const before = await readFile(storePath);
    const data = await loadShoppingData(store(), "2026-02-04T17:45:00.001Z");
    if (data.status !== "ok") throw new Error("expected data");
    expect(data.done).toEqual([]);
    expect(await readFile(storePath)).toEqual(before);
  });

  test("AC-U11: reopen is persisted and reported as done", async () => {
    expect(await reopen(store(), ENTRY_BOUGHT, 0)).toBe("done");
    const saved = JSON.parse(await readFile(storePath, "utf8"));
    expect(saved.list[1]).toMatchObject({ id: ENTRY_BOUGHT, status: "open" });
    expect(saved.list[1]).not.toHaveProperty("boughtAt");
  });

  test("AC-U12/AC-U13: open, missing, already-open and conflicting entries are reported as such; nothing is written", async () => {
    const twin = (product: object) => ({
      ...validStore(),
      list: [
        ...validStore().list,
        {
          id: "e0000000-0000-4000-8000-000000000004",
          product,
          quantity: 1,
          status: "open",
          addedAt: "2026-02-04T09:00:00.000Z",
        },
      ],
    });
    expect(await reopen(store(), ENTRY_OPEN, 0)).toBe("not-bought");
    expect(await reopen(store(), MISSING, 0)).toBe("not-found");

    await writeFile(
      storePath,
      JSON.stringify(twin({ name: "Zahnseide", dmArticleNumber: "100007" })),
    );
    let before = await readFile(storePath);
    expect(await reopen(store(), ENTRY_BOUGHT, 0)).toBe("already-open");
    expect(await readFile(storePath)).toEqual(before);

    const url = "https://www.dm.de/beispiel-zahnseide-mint-p100007.html";
    const conflicting = twin({
      name: "Zahnseide",
      dmArticleNumber: "100008",
      dmUrl: url,
    });
    conflicting.list[1] = {
      ...conflicting.list[1]!,
      product: {
        name: "Zahnseide mint",
        dmArticleNumber: "100007",
        dmUrl: url,
      },
    };
    await writeFile(storePath, JSON.stringify(conflicting));
    before = await readFile(storePath);
    expect(await reopen(store(), ENTRY_BOUGHT, 0)).toBe("identity-conflict");
    expect(await readFile(storePath)).toEqual(before);
  });

  test.each([undefined, "", "Zahnseide mint", 1, { id: ENTRY_BOUGHT }])(
    "an invalid entry id %j is refused and nothing is written",
    async (input) => {
      const before = await readFile(storePath);
      expect(await reopen(store(), input, 0)).toBe("invalid");
      expect(await readFile(storePath)).toEqual(before);
    },
  );

  test("storage errors map to unavailable / corrupt / setup", async () => {
    await writeFile(storePath, "{ not json");
    expect(await reopen(store(), ENTRY_BOUGHT, 0)).toBe("corrupt");
    expect(await reopen(undefined, ENTRY_BOUGHT, 0)).toBe("setup");
  });

  test("texts: reopen success, refusals say nothing was changed, and which outcomes settle the entry", () => {
    expect(changeMessage("reopen", "done", "Seife")).toBe(
      "„Seife“ steht wieder auf der Liste.",
    );
    for (const outcome of [
      "not-found",
      "not-bought",
      "already-open",
      "identity-conflict",
    ] as const) {
      expect(changeMessage("reopen", outcome, "Seife")).toMatch(
        /nichts geändert/,
      );
    }
    expect(changeMessage("reopen", "already-open", "Seife")).toMatch(
      /bereits .*offen/,
    );
    // Refusals keep the entry where it is and show the error there.
    expect(settles("already-open")).toBe(false);
    expect(settles("identity-conflict")).toBe(false);
    expect(settles("done")).toBe(true);
    expect(settles("not-bought")).toBe(true);
    // The server refreshes the page data for all of them.
    expect(refreshesList("already-open")).toBe(true);
    expect(refreshesList("unavailable")).toBe(false);
  });

  test("purchase time labels: today, yesterday, in the given time zone", () => {
    const now = "2026-03-10T12:00:00.000Z"; // 13:00 in Berlin
    expect(
      boughtTimeLabel("2026-03-10T08:05:00.000Z", now, "Europe/Berlin"),
    ).toBe("heute, 09:05");
    expect(
      boughtTimeLabel("2026-03-09T20:30:00.000Z", now, "Europe/Berlin"),
    ).toBe("gestern, 21:30");
    // Before midnight in Berlin, already "today" in UTC: the zone decides.
    expect(
      boughtTimeLabel("2026-03-09T23:30:00.000Z", now, "Europe/Berlin"),
    ).toBe("heute, 00:30");
    expect(boughtTimeLabel("2026-03-09T23:30:00.000Z", now, "UTC")).toBe(
      "gestern, 23:30",
    );
  });

  test("AC-U14: yesterday is the previous calendar day, also after the change to daylight-saving time", () => {
    // 30 March 2026, 00:30 in Berlin; 29 March had only 23 hours.
    const now = "2026-03-29T22:30:00.000Z";
    expect(
      boughtTimeLabel("2026-03-29T10:00:00.000Z", now, "Europe/Berlin"),
    ).toBe("gestern, 12:00");
    expect(
      boughtTimeLabel("2026-03-28T22:45:00.000Z", now, "Europe/Berlin"),
    ).toBe("28.3., 23:45");
    // First day of a month and of a year.
    expect(
      boughtTimeLabel(
        "2025-12-31T20:00:00.000Z",
        "2026-01-01T09:00:00.000Z",
        "Europe/Berlin",
      ),
    ).toBe("gestern, 21:00");
  });

  test("quantity prefix: 2× and 12×", () => {
    expect(quantityPrefix(2)).toBe("2×");
    expect(quantityPrefix(12)).toBe("12×");
  });
});
