// SPEC §6.7 AC-U16, A13: an action on a list entry carries the revision the
// page showed; it is refused if the entry was reopened since then.

import { describe, expect, test } from "vitest";
import { addToShoppingList } from "../../src/core/add-to-list";
import type { Result } from "../../src/core/errors";
import {
  type EntryChange,
  markEntryBought,
  removeEntry,
  reopenEntry,
} from "../../src/core/list-entries";
import { validateStoreFile } from "../../src/core/store-schema";
import type { ListEntry, StoreFile } from "../../src/core/types";
import * as validation from "../../src/core/validation";
import { ENTRY_BOUGHT, ENTRY_OPEN, validStore } from "../fixtures/store";
import { deepFreeze } from "../helpers/deep-freeze";

const NOW = "2026-03-05T16:20:00.000Z";
const MISSING = "e0000000-0000-4000-8000-0000000000ff";

function unwrap(result: Result<EntryChange>): StoreFile {
  if (!result.ok) throw new Error(result.error.message);
  return deepFreeze(result.value.store);
}

function codeOf(result: Result<unknown>): string {
  return result.ok ? "ok" : result.error.code;
}

const entryOf = (store: StoreFile, id: string) =>
  store.list.find((e) => e.id === id) as ListEntry;

/** validStore() after the open entry was ticked off and put back once. */
function tickedAndReopened(): StoreFile {
  const start = deepFreeze(validStore());
  const bought = unwrap(markEntryBought(start, ENTRY_OPEN, 0, NOW));
  return unwrap(reopenEntry(bought, ENTRY_OPEN, 0));
}

/** validStore() with a revision on both entries. */
function withRevision(revision: number): StoreFile {
  const base = validStore();
  return deepFreeze({
    ...base,
    list: base.list.map((e) => ({ ...e, revision })),
  });
}

describe("AC-U16: entry revision", () => {
  test("reopening raises the revision by 1; a missing revision counts as 0", () => {
    const once = tickedAndReopened();
    expect(entryOf(once, ENTRY_OPEN)).toMatchObject({
      status: "open",
      revision: 1,
    });
    const bought = unwrap(markEntryBought(once, ENTRY_OPEN, 1, NOW));
    const twice = unwrap(reopenEntry(bought, ENTRY_OPEN, 1));
    expect(entryOf(twice, ENTRY_OPEN)).toMatchObject({ revision: 2 });
  });

  test("marking as bought keeps the revision and adds none", () => {
    const first = unwrap(
      markEntryBought(deepFreeze(validStore()), ENTRY_OPEN, 0, NOW),
    );
    expect(entryOf(first, ENTRY_OPEN)).not.toHaveProperty("revision");
    const later = unwrap(markEntryBought(withRevision(3), ENTRY_OPEN, 3, NOW));
    expect(entryOf(later, ENTRY_OPEN).revision).toBe(3);
  });

  test("a stale tick or removal after tick and reopen → ENTRY_CHANGED", () => {
    const store = tickedAndReopened();
    const copy = structuredClone(store);
    const tick = markEntryBought(store, ENTRY_OPEN, 0, NOW);
    const removal = removeEntry(store, ENTRY_OPEN, 0);
    expect([codeOf(tick), codeOf(removal)]).toEqual([
      "ENTRY_CHANGED",
      "ENTRY_CHANGED",
    ]);
    expect(tick).not.toHaveProperty("value");
    expect(store).toEqual(copy);
    // With the current revision both are possible.
    expect(codeOf(markEntryBought(store, ENTRY_OPEN, 1, NOW))).toBe("ok");
    expect(codeOf(removeEntry(store, ENTRY_OPEN, 1))).toBe("ok");
  });

  test("a stale reopen after reopen and another purchase → ENTRY_CHANGED", () => {
    const store = unwrap(
      markEntryBought(tickedAndReopened(), ENTRY_OPEN, 1, NOW),
    );
    expect(codeOf(reopenEntry(store, ENTRY_OPEN, 0))).toBe("ENTRY_CHANGED");
    expect(codeOf(reopenEntry(store, ENTRY_OPEN, 1))).toBe("ok");
  });

  test("a higher revision than the stored one is refused as well", () => {
    const store = deepFreeze(validStore());
    expect(codeOf(removeEntry(store, ENTRY_OPEN, 1))).toBe("ENTRY_CHANGED");
    expect(codeOf(reopenEntry(store, ENTRY_BOUGHT, 1))).toBe("ENTRY_CHANGED");
  });

  test("order of the checks: missing, then status, then revision, then same product", () => {
    const store = withRevision(2);
    expect(codeOf(removeEntry(store, MISSING, 0))).toBe("ENTRY_NOT_FOUND");
    expect(codeOf(removeEntry(store, ENTRY_BOUGHT, 0))).toBe("ENTRY_NOT_OPEN");
    expect(codeOf(reopenEntry(store, ENTRY_OPEN, 0))).toBe("ENTRY_NOT_BOUGHT");
    const twin: ListEntry = {
      id: "e0000000-0000-4000-8000-000000000004",
      product: { name: "Zahnseide", dmArticleNumber: "100007" },
      quantity: 1,
      status: "open",
      addedAt: "2026-02-04T09:00:00.000Z",
    };
    const withTwin = deepFreeze({ ...store, list: [...store.list, twin] });
    expect(codeOf(reopenEntry(withTwin, ENTRY_BOUGHT, 0))).toBe(
      "ENTRY_CHANGED",
    );
    expect(codeOf(reopenEntry(withTwin, ENTRY_BOUGHT, 2))).toBe(
      "PRODUCT_ALREADY_OPEN",
    );
  });

  test("a changed quantity keeps the revision and does not make an action stale", () => {
    const added = addToShoppingList(
      withRevision(2),
      {
        requestId: "req-more",
        items: [
          {
            product: { name: "Feuchttücher", dmArticleNumber: "100001" },
            quantity: 3,
          },
        ],
      },
      { now: NOW, newId: () => "unused" },
    );
    if (!added.ok) throw new Error(added.error.message);
    const store = deepFreeze(added.value.store);
    expect(entryOf(store, ENTRY_OPEN)).toMatchObject({
      quantity: 5,
      revision: 2,
    });
    expect(codeOf(removeEntry(store, ENTRY_OPEN, 2))).toBe("ok");
  });

  test("AC-U14: the 24 hours are no limit for reopening", () => {
    const store = deepFreeze(validStore());
    expect(entryOf(store, ENTRY_BOUGHT).boughtAt).toBe(
      "2026-02-03T17:45:00.000Z",
    );
    expect(codeOf(reopenEntry(store, ENTRY_BOUGHT, 0))).toBe("ok");
  });
});

describe("AC-U16: the revision argument is required", () => {
  test.each([0, 1, Number.MAX_SAFE_INTEGER])("%s is accepted", (value) => {
    expect(validation.validateEntryRevision(value)).toEqual({
      ok: true,
      value,
    });
  });

  test.each([
    undefined,
    null,
    "0",
    "",
    -1,
    0.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
    [0],
    {},
  ])("%j is refused with VALIDATION_ERROR", (value) => {
    expect(codeOf(validation.validateEntryRevision(value))).toBe(
      "VALIDATION_ERROR",
    );
  });
});

describe("A13: stored revision", () => {
  test("files with and without a revision are valid and are read unchanged", () => {
    for (const file of [validStore(), withRevision(1), withRevision(7)]) {
      expect(validateStoreFile(file)).toEqual({ ok: true, value: file });
    }
  });

  test.each([0, -1, 1.5, "1", null, Number.MAX_SAFE_INTEGER + 1])(
    "a stored revision of %j is STORAGE_CORRUPT",
    (revision) => {
      const base = validStore();
      const file = {
        ...base,
        list: [{ ...base.list[0], revision }, base.list[1]],
      };
      expect(codeOf(validateStoreFile(file))).toBe("STORAGE_CORRUPT");
    },
  );
});
