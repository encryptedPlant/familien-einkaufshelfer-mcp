import { describe, expect, test } from "vitest";
import { openEntries, recentlyBought } from "../../src/core/shopping-list";
import type { ListEntry } from "../../src/core/types";
import { deepFreeze } from "../helpers/deep-freeze";

const entry = (
  id: string,
  addedAt: string,
  status: ListEntry["status"] = "open",
): ListEntry => ({
  id,
  product: {
    name: `Produkt ${id}`,
    dmArticleNumber: id.replace(/\D/g, "") || "1",
  },
  quantity: 1,
  status,
  addedAt,
  ...(status === "bought" ? { boughtAt: "2026-03-01T00:00:00.000Z" } : {}),
});

describe("openEntries (SPEC §6.3)", () => {
  test("AC-L1/AC-L2 (core part): only open entries, ordered by addedAt ascending", () => {
    const list = deepFreeze([
      entry("e3", "2026-02-03T08:00:00.000Z"),
      entry("e1", "2026-02-01T08:00:00.000Z"),
      entry("e9", "2026-01-15T08:00:00.000Z", "bought"),
      entry("e2", "2026-02-02T08:00:00.000Z"),
    ]);
    expect(openEntries(list).map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
  });

  test("compares timestamps as times, not as text", () => {
    const list = [
      entry("e2", "2026-02-01T08:00:00.5Z"),
      entry("e1", "2026-02-01T08:00:00Z"),
    ];
    expect(openEntries(list).map((e) => e.id)).toEqual(["e1", "e2"]);
  });

  test("keeps the store order for equal timestamps and does not modify the list", () => {
    const list = deepFreeze([
      entry("e1", "2026-02-01T08:00:00.000Z"),
      entry("e2", "2026-02-01T08:00:00.000Z"),
    ]);
    const before = structuredClone(list);
    expect(openEntries(list).map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(list).toEqual(before);
  });

  test("returns an empty list when nothing is open", () => {
    expect(
      openEntries([entry("e1", "2026-02-01T08:00:00.000Z", "bought")]),
    ).toEqual([]);
  });
});

describe("recentlyBought (SPEC §6.7, AC-U14)", () => {
  const NOW = "2026-03-10T12:00:00.000Z";
  const DAY_MS = 24 * 60 * 60 * 1000;
  const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();

  const bought = (id: string, boughtAt: string): ListEntry => ({
    ...entry(id, "2026-03-01T08:00:00.000Z"),
    status: "bought",
    boughtAt,
  });

  test("AC-U14: bought entries of the last 24 hours, newest first; exactly 24 hours is included", () => {
    const list = deepFreeze([
      bought("e1", at(-DAY_MS)),
      bought("e2", at(-DAY_MS - 1)),
      bought("e3", at(-60_000)),
      entry("e4", at(-1000)),
      bought("e5", NOW),
      bought("e6", at(-3 * 60 * 60 * 1000)),
    ]);
    expect(recentlyBought(list, NOW).map((e) => e.id)).toEqual([
      "e5",
      "e3",
      "e6",
      "e1",
    ]);
  });

  test("AC-U14: a boughtAt after now is not shown as a past purchase", () => {
    const list = [bought("e1", at(1)), bought("e2", at(DAY_MS))];
    expect(recentlyBought(list, NOW)).toEqual([]);
  });

  test("compares timestamps as times, not as text", () => {
    // "…:00Z" lies 500 ms before "…:00.500Z", but sorts after it as text.
    const now = "2026-03-10T12:00:00.500Z";
    const list = [
      bought("e-older", "2026-03-10T11:00:00Z"),
      bought("e-newer", "2026-03-10T11:00:00.500Z"),
      bought("e-just-outside", "2026-03-09T12:00:00Z"),
      bought("e-at-limit", "2026-03-09T12:00:00.500Z"),
    ];
    expect(recentlyBought(list, now).map((e) => e.id)).toEqual([
      "e-newer",
      "e-older",
      "e-at-limit",
    ]);
  });

  test("keeps the store order for equal timestamps and does not modify the list", () => {
    const list = deepFreeze([bought("e1", at(-5)), bought("e2", at(-5))]);
    const copy = structuredClone(list);
    expect(recentlyBought(list, NOW).map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(list).toEqual(copy);
  });
});
