import { describe, expect, test } from "vitest";
import type { Result } from "../../src/core/errors";
import {
  markEntryBought,
  removeEntry,
  reopenEntry,
} from "../../src/core/list-entries";
import type { ListEntry, StoreFile } from "../../src/core/types";
import { validateEntryId } from "../../src/core/validation";
import { ENTRY_BOUGHT, ENTRY_OPEN, validStore } from "../fixtures/store";
import { deepFreeze } from "../helpers/deep-freeze";

const NOW = "2026-03-05T16:20:00.000Z";
const MISSING = "e0000000-0000-4000-8000-0000000000ff";
const SECOND_OPEN = "e0000000-0000-4000-8000-000000000003";

/** validStore() plus a second open entry with the same product name. */
function store(): StoreFile {
  const base = validStore();
  return deepFreeze({
    ...base,
    list: [
      ...base.list,
      {
        id: SECOND_OPEN,
        product: {
          name: base.list[0]!.product.name,
          dmArticleNumber: "100099",
        },
        quantity: 1,
        status: "open",
        addedAt: "2026-02-02T08:00:00.000Z",
      },
    ],
  });
}

function expectError(result: Result<unknown>, code: string) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected an error");
  expect(result.error.code).toBe(code);
  expect(result).not.toHaveProperty("value");
  return result.error;
}

describe("markEntryBought (SPEC §6.7, AC-U2)", () => {
  test("AC-U2: sets status bought and boughtAt; everything else is kept", () => {
    const before = store();
    const result = markEntryBought(before, ENTRY_OPEN, 0, NOW);
    if (!result.ok) throw new Error(result.error.message);
    const { store: after, entry } = result.value;

    expect(entry).toEqual({
      ...before.list[0],
      status: "bought",
      boughtAt: NOW,
    });
    expect(after.list).toEqual([entry, before.list[1], before.list[2]]);
    expect(after.favorites).toBe(before.favorites);
    expect(after.processedRequests).toBe(before.processedRequests);
    expect(after.version).toBe(1);
  });

  test("changes only the entry with that id, not another entry with the same name", () => {
    const before = store();
    const result = markEntryBought(before, SECOND_OPEN, 0, NOW);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.store.list[0]).toBe(before.list[0]);
    expect(result.value.store.list[2]).toMatchObject({
      id: SECOND_OPEN,
      status: "bought",
      boughtAt: NOW,
    });
  });

  test("an entry that was bought in the meantime → ENTRY_NOT_OPEN, boughtAt is not overwritten", () => {
    expectError(
      markEntryBought(store(), ENTRY_BOUGHT, 0, NOW),
      "ENTRY_NOT_OPEN",
    );
  });

  test("an entry that was removed in the meantime → ENTRY_NOT_FOUND", () => {
    expectError(markEntryBought(store(), MISSING, 0, NOW), "ENTRY_NOT_FOUND");
  });
});

describe("removeEntry (SPEC §6.7, AC-U3, A7)", () => {
  test("AC-U3: deletes only this entry; favourites, other entries and processed requests are kept", () => {
    const before = store();
    const result = removeEntry(before, ENTRY_OPEN, 0);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.entry).toBe(before.list[0]);
    expect(result.value.store).toEqual({
      ...before,
      list: [before.list[1], before.list[2]],
    });
  });

  test("a bought entry is not removed → ENTRY_NOT_OPEN", () => {
    expectError(removeEntry(store(), ENTRY_BOUGHT, 0), "ENTRY_NOT_OPEN");
  });

  test("an entry that was removed in the meantime → ENTRY_NOT_FOUND", () => {
    expectError(removeEntry(store(), MISSING, 0), "ENTRY_NOT_FOUND");
  });
});

describe("reopenEntry (SPEC §6.7, AC-U11–AC-U13)", () => {
  const OTHER = "e0000000-0000-4000-8000-000000000004";
  const FAVORITE = "0b1f6a52-3c4d-4e8f-9a01-555555555555";
  const URL = "https://www.dm.de/beispiel-zahnseide-mint-p100007.html";

  /** validStore() with its bought entry replaced and extra entries appended. */
  function storeWith(
    bought: Partial<ListEntry> = {},
    extra: readonly ListEntry[] = [],
  ): StoreFile {
    const base = validStore();
    const [open, original] = base.list as [ListEntry, ListEntry];
    return deepFreeze({
      ...base,
      list: [open, { ...original, ...bought }, ...extra],
    });
  }

  function openEntry(
    product: ListEntry["product"],
    fields: Partial<ListEntry> = {},
  ): ListEntry {
    return {
      id: OTHER,
      product,
      quantity: 1,
      status: "open",
      addedAt: "2026-02-04T09:00:00.000Z",
      ...fields,
    };
  }

  /** Runs reopenEntry and checks that the frozen input is unchanged. */
  function run(before: StoreFile, entryId: string) {
    const copy = structuredClone(before);
    const result = reopenEntry(before, entryId, 0);
    expect(before).toEqual(copy);
    return result;
  }

  test("AC-U11: sets a bought entry back to open and drops boughtAt; id, product, quantity and addedAt are kept", () => {
    const before = storeWith({ quantity: 3 });
    const result = run(before, ENTRY_BOUGHT);
    if (!result.ok) throw new Error(result.error.message);
    const { store: after, entry } = result.value;

    const { boughtAt: _dropped, ...rest } = before.list[1]!;
    expect(entry).toEqual({ ...rest, status: "open", revision: 1 });
    expect(entry).not.toHaveProperty("boughtAt");
    expect(entry).toMatchObject({
      id: ENTRY_BOUGHT,
      quantity: 3,
      addedAt: before.list[1]!.addedAt,
      product: before.list[1]!.product,
    });
    // Same position; everything else untouched.
    expect(after.list).toEqual([before.list[0], entry]);
    expect(after.list[0]).toBe(before.list[0]);
    expect(after.favorites).toBe(before.favorites);
    expect(after.processedRequests).toBe(before.processedRequests);
  });

  test("changes only the entry with that id, not another bought entry with the same name", () => {
    const twin = {
      ...validStore().list[1]!,
      id: OTHER,
      product: { name: "Zahnseide mint", dmArticleNumber: "100070" },
    };
    const before = storeWith({}, [twin]);
    const result = run(before, ENTRY_BOUGHT);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.store.list[2]).toBe(before.list[2]);
  });

  test("AC-U12: a missing entry → ENTRY_NOT_FOUND", () => {
    expectError(run(storeWith(), MISSING), "ENTRY_NOT_FOUND");
  });

  test("AC-U12: an entry that is already open → ENTRY_NOT_BOUGHT", () => {
    expectError(run(storeWith(), ENTRY_OPEN), "ENTRY_NOT_BOUGHT");
  });

  test("AC-U13: the same product (same article number) as another open entry → PRODUCT_ALREADY_OPEN, nothing merged", () => {
    const before = storeWith({}, [
      openEntry({
        name: "Zahnseide (andere Packung)",
        dmArticleNumber: "100007",
      }),
    ]);
    const error = expectError(
      run(before, ENTRY_BOUGHT),
      "PRODUCT_ALREADY_OPEN",
    );
    expect(error.details).toMatchObject({
      entryId: ENTRY_BOUGHT,
      openEntryId: OTHER,
    });
  });

  test("AC-U13: the same product by dm URL (no article number on one side) → PRODUCT_ALREADY_OPEN", () => {
    const before = storeWith(
      {
        product: {
          name: "Zahnseide mint",
          dmArticleNumber: "100007",
          dmUrl: URL,
        },
      },
      [openEntry({ name: "Zahnseide", dmUrl: URL })],
    );
    expectError(run(before, ENTRY_BOUGHT), "PRODUCT_ALREADY_OPEN");
  });

  test("AC-U13: without dm identifiers, entries of the same favourite are the same product → PRODUCT_ALREADY_OPEN", () => {
    const before = storeWith(
      { product: { name: "Hausmarke Seife" }, favoriteId: FAVORITE },
      [openEntry({ name: "Hausmarke Seife" }, { favoriteId: FAVORITE })],
    );
    expectError(run(before, ENTRY_BOUGHT), "PRODUCT_ALREADY_OPEN");
  });

  test("AC-U13: two open entries of the same product → PRODUCT_ALREADY_OPEN", () => {
    const before = storeWith(
      {
        product: {
          name: "Zahnseide mint",
          dmArticleNumber: "100007",
          dmUrl: URL,
        },
      },
      [
        openEntry({ name: "Zahnseide", dmArticleNumber: "100007" }),
        openEntry(
          { name: "Zahnseide", dmUrl: URL },
          { id: "e0000000-0000-4000-8000-000000000005" },
        ),
      ],
    );
    expectError(run(before, ENTRY_BOUGHT), "PRODUCT_ALREADY_OPEN");
  });

  test("AC-U13: a different article number for the same dm URL → PRODUCT_IDENTITY_CONFLICT", () => {
    const before = storeWith(
      {
        product: {
          name: "Zahnseide mint",
          dmArticleNumber: "100007",
          dmUrl: URL,
        },
      },
      [openEntry({ name: "Zahnseide", dmArticleNumber: "100008", dmUrl: URL })],
    );
    expectError(run(before, ENTRY_BOUGHT), "PRODUCT_IDENTITY_CONFLICT");
  });

  test("the same name with another article number, or the same product only as bought, does not block", () => {
    const sameName = storeWith({}, [
      openEntry({ name: "Zahnseide mint", dmArticleNumber: "100070" }),
    ]);
    expect(run(sameName, ENTRY_BOUGHT).ok).toBe(true);

    const alsoBought = storeWith({}, [
      openEntry(
        { name: "Zahnseide", dmArticleNumber: "100007" },
        { status: "bought", boughtAt: "2026-02-05T10:00:00.000Z" },
      ),
    ]);
    expect(run(alsoBought, ENTRY_BOUGHT).ok).toBe(true);
  });
});

describe("validateEntryId", () => {
  test("accepts a UUID", () => {
    expect(validateEntryId(ENTRY_OPEN)).toEqual({
      ok: true,
      value: ENTRY_OPEN,
    });
  });

  test.each([undefined, null, 42, "", "Feuchttücher", `${ENTRY_OPEN} `, {}])(
    "rejects %j with VALIDATION_ERROR",
    (input) => {
      expectError(validateEntryId(input), "VALIDATION_ERROR");
    },
  );
});
