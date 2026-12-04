import { describe, expect, test } from "vitest";
import type { Result } from "../../src/core/errors";
import { markEntryBought, removeEntry } from "../../src/core/list-entries";
import type { StoreFile } from "../../src/core/types";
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
}

describe("markEntryBought (SPEC §6.7, AC-U2)", () => {
  test("AC-U2: sets status bought and boughtAt; everything else is kept", () => {
    const before = store();
    const result = markEntryBought(before, ENTRY_OPEN, NOW);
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
    const result = markEntryBought(before, SECOND_OPEN, NOW);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.store.list[0]).toBe(before.list[0]);
    expect(result.value.store.list[2]).toMatchObject({
      id: SECOND_OPEN,
      status: "bought",
      boughtAt: NOW,
    });
  });

  test("an entry that was bought in the meantime → ENTRY_NOT_OPEN, boughtAt is not overwritten", () => {
    expectError(markEntryBought(store(), ENTRY_BOUGHT, NOW), "ENTRY_NOT_OPEN");
  });

  test("an entry that was removed in the meantime → ENTRY_NOT_FOUND", () => {
    expectError(markEntryBought(store(), MISSING, NOW), "ENTRY_NOT_FOUND");
  });
});

describe("removeEntry (SPEC §6.7, AC-U3, A7)", () => {
  test("AC-U3: deletes only this entry; favourites, other entries and processed requests are kept", () => {
    const before = store();
    const result = removeEntry(before, ENTRY_OPEN);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.entry).toBe(before.list[0]);
    expect(result.value.store).toEqual({
      ...before,
      list: [before.list[1], before.list[2]],
    });
  });

  test("a bought entry is not removed → ENTRY_NOT_OPEN", () => {
    expectError(removeEntry(store(), ENTRY_BOUGHT), "ENTRY_NOT_OPEN");
  });

  test("an entry that was removed in the meantime → ENTRY_NOT_FOUND", () => {
    expectError(removeEntry(store(), MISSING), "ENTRY_NOT_FOUND");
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
