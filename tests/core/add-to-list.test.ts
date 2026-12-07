import { describe, expect, test } from "vitest";
import {
  addToShoppingList,
  type AddContext,
  type AddOutcome,
} from "../../src/core/add-to-list";
import type { ErrorCode, Result } from "../../src/core/errors";
import { payloadHash } from "../../src/core/hash";
import type {
  AddToShoppingListInput,
  Favorite,
  ListEntry,
  ProcessedRequest,
  StoreFile,
} from "../../src/core/types";
import { validateAddToShoppingListInput } from "../../src/core/validation";
import {
  dishSoap,
  favorites,
  toothpasteMint,
  wetWipes,
} from "../fixtures/favorites";
import { deepFreeze } from "../helpers/deep-freeze";

const T1 = "2026-02-01T10:00:00.000Z";
const T2 = "2026-02-02T11:30:00.000Z";
const WET_WIPES_URL = wetWipes.dmUrl ?? "";
const DISH_SOAP_URL = dishSoap.dmUrl ?? "";

/** Deterministic context: fixed time and sequential IDs. */
function context(now = T1, prefix = "entry"): AddContext {
  let n = 0;
  return { now, newId: () => `${prefix}-${++n}` };
}

/** A frozen store; every test checks it is unchanged after the call. */
function makeStore(partial: Partial<StoreFile> = {}): StoreFile {
  return deepFreeze(
    structuredClone({
      version: 1 as const,
      favorites,
      list: [],
      processedRequests: [],
      ...partial,
    }),
  );
}

/** Validated, frozen request built from raw tool input. */
function request(requestId: string, items: unknown): AddToShoppingListInput {
  const result = validateAddToShoppingListInput({ requestId, items });
  if (!result.ok) throw new Error(result.error.message);
  return deepFreeze(result.value);
}

function entry(
  fields: Pick<ListEntry, "id" | "product" | "quantity"> & Partial<ListEntry>,
): ListEntry {
  return { status: "open", addedAt: "2026-01-20T09:00:00.000Z", ...fields };
}

function ok(result: Result<AddOutcome>): AddOutcome {
  if (!result.ok) {
    throw new Error(
      `expected ok, got ${result.error.code}: ${result.error.message}`,
    );
  }
  return result.value;
}

function expectError(result: Result<AddOutcome>, code: ErrorCode) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected an error");
  expect(result.error.code).toBe(code);
  // An error never carries a (partially) updated state.
  expect(result).not.toHaveProperty("value");
  return result.error;
}

/** Runs `addToShoppingList` and asserts the inputs are unchanged afterwards. */
function run(
  store: StoreFile,
  input: AddToShoppingListInput,
  ctx: AddContext = context(),
): Result<AddOutcome> {
  const storeBefore = structuredClone(store);
  const inputBefore = structuredClone(input);
  const result = addToShoppingList(store, input, ctx);
  expect(store).toEqual(storeBefore);
  expect(input).toEqual(inputBefore);
  return result;
}

const wetWipesSnapshot = {
  name: wetWipes.name,
  category: wetWipes.category,
  dmArticleNumber: "100001",
  dmUrl: WET_WIPES_URL,
};

describe("addToShoppingList – merging (SPEC §4.4)", () => {
  test("AC-A1: a favourite not on the open list creates one open entry with the given quantity", () => {
    const input = request("req-1", [{ favoriteId: wetWipes.id, quantity: 2 }]);
    const { store, result } = ok(run(makeStore(), input));

    expect(store.list).toEqual([
      {
        id: "entry-1",
        product: wetWipesSnapshot,
        favoriteId: wetWipes.id,
        quantity: 2,
        status: "open",
        addedAt: T1,
      },
    ]);
    expect(result).toEqual({
      requestId: "req-1",
      replayed: false,
      entries: [
        {
          entryId: "entry-1",
          name: wetWipes.name,
          quantity: 2,
          action: "created",
        },
      ],
    });
    expect(store.processedRequests).toEqual([
      {
        requestId: "req-1",
        payloadHash: payloadHash(input.items),
        result,
        processedAt: T1,
      },
    ]);
    expect(store.favorites).toEqual(favorites);
  });

  test("AC-A2: a new request for a product already on the open list increases its quantity", () => {
    const first = ok(
      run(
        makeStore(),
        request("req-1", [{ favoriteId: wetWipes.id, quantity: 2 }]),
      ),
    );
    const second = ok(
      run(
        deepFreeze(first.store),
        request("req-2", [{ favoriteId: wetWipes.id, quantity: 3 }]),
        context(T2, "later"),
      ),
    );

    expect(second.store.list).toHaveLength(1);
    expect(second.store.list[0]).toMatchObject({
      id: "entry-1",
      quantity: 5,
      addedAt: T1,
    });
    expect(second.result.entries).toEqual([
      {
        entryId: "entry-1",
        name: wetWipes.name,
        quantity: 5,
        action: "merged",
      },
    ]);
    expect(second.store.processedRequests.map((r) => r.requestId)).toEqual([
      "req-1",
      "req-2",
    ]);
  });

  test("applies items in input order; the same product twice in one request adds up", () => {
    const { store, result } = ok(
      run(
        makeStore(),
        request("req-1", [
          { favoriteId: wetWipes.id, quantity: 2 },
          { favoriteId: toothpasteMint.id, quantity: 1 },
          {
            product: {
              name: "Feuchttücher (direkt)",
              dmArticleNumber: "100001",
            },
            quantity: 3,
          },
        ]),
      ),
    );

    expect(result.entries).toEqual([
      {
        entryId: "entry-1",
        name: wetWipes.name,
        quantity: 2,
        action: "created",
      },
      {
        entryId: "entry-2",
        name: toothpasteMint.name,
        quantity: 1,
        action: "created",
      },
      {
        entryId: "entry-1",
        name: wetWipes.name,
        quantity: 5,
        action: "merged",
      },
    ]);
    expect(store.list.map((e) => [e.id, e.quantity])).toEqual([
      ["entry-1", 5],
      ["entry-2", 1],
    ]);
  });

  test("AC-A3: a direct product with article number X merges into an entry created via a favourite with X", () => {
    const base = makeStore({
      list: [
        entry({
          id: "e-fav",
          product: wetWipesSnapshot,
          favoriteId: wetWipes.id,
          quantity: 1,
        }),
      ],
    });
    const { store, result } = ok(
      run(
        base,
        request("req-1", [
          {
            product: { name: "Feuchttücher", dmArticleNumber: "100001" },
            quantity: 2,
          },
        ]),
      ),
    );
    expect(store.list).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({
      entryId: "e-fav",
      quantity: 3,
      action: "merged",
    });
  });

  test("AC-A3: a favourite with article number X merges into a directly added entry with X", () => {
    const base = makeStore({
      list: [
        entry({
          id: "e-direct",
          product: { name: "Feuchttücher", dmArticleNumber: "100001" },
          quantity: 1,
        }),
      ],
    });
    const { store } = ok(
      run(base, request("req-1", [{ favoriteId: wetWipes.id, quantity: 1 }])),
    );
    expect(store.list).toHaveLength(1);
    expect(store.list[0]).toMatchObject({ id: "e-direct", quantity: 2 });
  });

  test("AC-A4: article number + URL X on the list; a direct product with only URL X merges", () => {
    const base = makeStore({
      list: [
        entry({
          id: "e-fav",
          product: wetWipesSnapshot,
          favoriteId: wetWipes.id,
          quantity: 1,
        }),
      ],
    });
    const { store } = ok(
      run(
        base,
        request("req-1", [
          {
            product: { name: "Feuchttücher", dmUrl: WET_WIPES_URL },
            quantity: 1,
          },
        ]),
      ),
    );
    expect(store.list).toEqual([
      { ...base.list[0], quantity: 2, product: wetWipesSnapshot },
    ]);
  });

  test("AC-A4: reverse order merges too, and the entry then carries both article number and URL", () => {
    const base = makeStore({
      list: [
        entry({
          id: "e-direct",
          product: { name: "Feuchttücher Vorrat", dmUrl: WET_WIPES_URL },
          quantity: 1,
        }),
      ],
    });
    const { store, result } = ok(
      run(base, request("req-1", [{ favoriteId: wetWipes.id, quantity: 2 }])),
    );
    expect(store.list).toEqual([
      {
        id: "e-direct",
        // Snapshot name stays; only the missing identifier is filled in.
        product: {
          name: "Feuchttücher Vorrat",
          dmUrl: WET_WIPES_URL,
          dmArticleNumber: "100001",
        },
        quantity: 3,
        status: "open",
        addedAt: "2026-01-20T09:00:00.000Z",
      },
    ]);
    expect(result.entries[0]?.name).toBe("Feuchttücher Vorrat");
  });

  test("never overwrites an identifier the entry already has", () => {
    const otherUrl =
      "https://www.dm.de/beispiel-feuchttuecher-alt-p100001.html";
    const base = makeStore({
      list: [
        entry({
          id: "e-direct",
          product: {
            name: "Feuchttücher",
            dmArticleNumber: "100001",
            dmUrl: otherUrl,
          },
          quantity: 1,
        }),
      ],
    });
    const { store } = ok(
      run(base, request("req-1", [{ favoriteId: wetWipes.id, quantity: 1 }])),
    );
    expect(store.list[0]?.product).toEqual({
      name: "Feuchttücher",
      dmArticleNumber: "100001",
      dmUrl: otherUrl,
    });
  });

  test("AC-A5: without article numbers, URLs differing in query, fragment, trailing slash or host case merge", () => {
    const base = makeStore({
      list: [
        entry({
          id: "e-direct",
          product: { name: "Spülmittel", dmUrl: DISH_SOAP_URL },
          quantity: 1,
        }),
      ],
    });
    const respelled =
      "https://WWW.DM.DE/beispiel-spuelmittel-zitrone-p100006.html/?utm_source=x#top";
    const { store } = ok(
      run(
        base,
        request("req-1", [
          { product: { name: "Spülmittel", dmUrl: respelled }, quantity: 4 },
        ]),
      ),
    );
    expect(store.list).toHaveLength(1);
    expect(store.list[0]).toMatchObject({ id: "e-direct", quantity: 5 });
  });

  test("AC-A6: two favourites without dm identifiers but with the same name produce two entries", () => {
    const candles = (id: string): Favorite => ({
      id,
      name: "Teelichter",
      category: "Haushalt",
      aliases: [],
      createdAt: "2026-01-05T08:00:00.000Z",
    });
    const a = candles("0b1f6a52-3c4d-4e8f-9a01-aaaaaaaaaaaa");
    const b = candles("0b1f6a52-3c4d-4e8f-9a01-bbbbbbbbbbbb");
    const { store, result } = ok(
      run(
        makeStore({ favorites: [a, b] }),
        request("req-1", [
          { favoriteId: a.id, quantity: 1 },
          { favoriteId: b.id, quantity: 1 },
          { favoriteId: a.id, quantity: 1 },
        ]),
      ),
    );
    expect(store.list.map((e) => [e.favoriteId, e.quantity])).toEqual([
      [a.id, 2],
      [b.id, 1],
    ]);
    expect(result.entries.map((e) => e.action)).toEqual([
      "created",
      "created",
      "merged",
    ]);
  });

  test("AC-A7: if the only entry for a product is bought, a new open entry is created and the bought one is unchanged", () => {
    const bought = entry({
      id: "e-bought",
      product: wetWipesSnapshot,
      favoriteId: wetWipes.id,
      quantity: 2,
      status: "bought",
      boughtAt: "2026-01-25T16:00:00.000Z",
    });
    const { store, result } = ok(
      run(
        makeStore({ list: [bought] }),
        request("req-1", [{ favoriteId: wetWipes.id, quantity: 1 }]),
      ),
    );
    expect(store.list).toEqual([
      bought,
      {
        id: "entry-1",
        product: wetWipesSnapshot,
        favoriteId: wetWipes.id,
        quantity: 1,
        status: "open",
        addedAt: T1,
      },
    ]);
    expect(result.entries[0]?.action).toBe("created");
  });

  test("merges into the open entry and leaves a bought entry of the same product untouched", () => {
    const bought = entry({
      id: "e-bought",
      product: wetWipesSnapshot,
      quantity: 2,
      status: "bought",
      boughtAt: "2026-01-25T16:00:00.000Z",
    });
    const open = entry({
      id: "e-open",
      product: wetWipesSnapshot,
      quantity: 1,
    });
    const { store } = ok(
      run(
        makeStore({ list: [bought, open] }),
        request("req-1", [{ favoriteId: wetWipes.id, quantity: 1 }]),
      ),
    );
    expect(store.list).toEqual([bought, { ...open, quantity: 2 }]);
  });

  test("a contradicting article number on a bought entry is not a conflict (only open entries are compared)", () => {
    const bought = entry({
      id: "e-bought",
      product: {
        name: "Feuchttücher",
        dmArticleNumber: "999",
        dmUrl: WET_WIPES_URL,
      },
      quantity: 1,
      status: "bought",
      boughtAt: "2026-01-25T16:00:00.000Z",
    });
    const { store } = ok(
      run(
        makeStore({ list: [bought] }),
        request("req-1", [{ favoriteId: wetWipes.id, quantity: 1 }]),
      ),
    );
    expect(store.list).toHaveLength(2);
  });

  test("accepts a resulting quantity of exactly 99", () => {
    const base = makeStore({
      list: [entry({ id: "e-1", product: wetWipesSnapshot, quantity: 98 })],
    });
    const { store } = ok(
      run(base, request("req-1", [{ favoriteId: wetWipes.id, quantity: 1 }])),
    );
    expect(store.list[0]?.quantity).toBe(99);
  });
});

describe("addToShoppingList – rejecting a faulty request as a whole (SPEC §4.4, §4.7)", () => {
  const openWetWipes = entry({
    id: "e-1",
    product: wetWipesSnapshot,
    favoriteId: wetWipes.id,
    quantity: 98,
  });

  test("AC-A10: one unknown favoriteId after valid items fails with FAVORITE_NOT_FOUND and records nothing", () => {
    const base = makeStore({ list: [openWetWipes] });
    const error = expectError(
      run(
        base,
        request("req-1", [
          { favoriteId: toothpasteMint.id, quantity: 1 },
          { favoriteId: "0b1f6a52-3c4d-4e8f-9a01-ffffffffffff", quantity: 1 },
        ]),
      ),
      "FAVORITE_NOT_FOUND",
    );
    expect(error.details).toMatchObject({
      itemIndex: 1,
      favoriteId: "0b1f6a52-3c4d-4e8f-9a01-ffffffffffff",
    });
  });

  test("AC-A11: a resulting quantity of 100 fails with QUANTITY_LIMIT, even after valid items", () => {
    const error = expectError(
      run(
        makeStore({ list: [openWetWipes] }),
        request("req-1", [
          { favoriteId: toothpasteMint.id, quantity: 5 },
          { favoriteId: wetWipes.id, quantity: 2 },
        ]),
      ),
      "QUANTITY_LIMIT",
    );
    expect(error.details).toMatchObject({
      itemIndex: 1,
      entryId: "e-1",
      quantity: 100,
    });
  });

  test("AC-A11: duplicates within one request count towards the limit", () => {
    expectError(
      run(
        makeStore(),
        request("req-1", [
          { favoriteId: wetWipes.id, quantity: 60 },
          { favoriteId: wetWipes.id, quantity: 40 },
        ]),
      ),
      "QUANTITY_LIMIT",
    );
  });

  test("AC-A13: article number 456 + URL X against an open entry with 123 + URL X fails, even after valid items", () => {
    const base = makeStore({
      list: [
        entry({
          id: "e-123",
          product: {
            name: "Handcreme",
            dmArticleNumber: "123",
            dmUrl: "https://www.dm.de/beispiel-handcreme-p100123.html",
          },
          quantity: 1,
        }),
      ],
    });
    const error = expectError(
      run(
        base,
        request("req-1", [
          { favoriteId: toothpasteMint.id, quantity: 1 },
          {
            product: {
              name: "Handcreme",
              dmArticleNumber: "456",
              dmUrl: "https://www.dm.de/beispiel-handcreme-p100123.html",
            },
            quantity: 1,
          },
        ]),
      ),
      "PRODUCT_IDENTITY_CONFLICT",
    );
    expect(error.details).toMatchObject({ itemIndex: 1, entryIds: ["e-123"] });
  });

  test("AC-A13: an item that is the same product as two open entries fails", () => {
    const base = makeStore({
      list: [
        entry({
          id: "e-dan",
          product: { name: "Feuchttücher", dmArticleNumber: "100001" },
          quantity: 1,
        }),
        entry({
          id: "e-url",
          product: { name: "Feuchttücher", dmUrl: WET_WIPES_URL },
          quantity: 1,
        }),
      ],
    });
    const error = expectError(
      run(base, request("req-1", [{ favoriteId: wetWipes.id, quantity: 1 }])),
      "PRODUCT_IDENTITY_CONFLICT",
    );
    expect(error.details).toMatchObject({ entryIds: ["e-dan", "e-url"] });
  });

  test("AC-A10: a failed request is not recorded; a corrected retry with the same requestId is processed normally", () => {
    const base = makeStore({ list: [openWetWipes] });
    expectError(
      run(
        base,
        request("req-1", [
          { favoriteId: "0b1f6a52-3c4d-4e8f-9a01-ffffffffffff", quantity: 1 },
        ]),
      ),
      "FAVORITE_NOT_FOUND",
    );
    expect(base.processedRequests).toEqual([]);

    const corrected = ok(
      run(
        base,
        request("req-1", [{ favoriteId: toothpasteMint.id, quantity: 1 }]),
      ),
    );
    expect(corrected.result.replayed).toBe(false);
    expect(corrected.store.list).toHaveLength(2);
    expect(corrected.store.processedRequests).toHaveLength(1);
  });

  test("a failed request with a new item consumes no state: retrying after QUANTITY_LIMIT with a lower quantity works", () => {
    const base = makeStore({ list: [openWetWipes] });
    expectError(
      run(base, request("req-9", [{ favoriteId: wetWipes.id, quantity: 5 }])),
      "QUANTITY_LIMIT",
    );
    const retried = ok(
      run(base, request("req-9", [{ favoriteId: wetWipes.id, quantity: 1 }])),
    );
    expect(retried.store.list[0]?.quantity).toBe(99);
  });
});

describe("addToShoppingList – idempotency (SPEC §4.5)", () => {
  function firstRequest() {
    const input = request("req-1", [
      { favoriteId: wetWipes.id, quantity: 2 },
      {
        product: {
          name: "Zahnseide mint",
          dmUrl: "https://www.dm.de/beispiel-zahnseide-mint-p100007.html",
        },
        quantity: 1,
      },
    ]);
    const outcome = ok(run(makeStore(), input));
    return { input, outcome, store: deepFreeze(outcome.store) };
  }

  test("AC-A8: retrying the same requestId and items returns the original result with replayed: true", () => {
    const { input, outcome, store } = firstRequest();
    const replay = ok(run(store, input, context(T2, "unused")));

    expect(replay.result).toEqual({ ...outcome.result, replayed: true });
    expect(replay.store).toEqual(store);
  });

  test("AC-A8: a retry with a respelled dm URL and extra whitespace is still a replay", () => {
    const { outcome, store } = firstRequest();
    const respelled = request("req-1", [
      { favoriteId: wetWipes.id, quantity: 2 },
      {
        product: {
          name: "   Zahnseide mint ",
          dmUrl:
            "https://WWW.dm.de/beispiel-zahnseide-mint-p100007.html/?utm_source=newsletter#top",
        },
        quantity: 1,
      },
    ]);
    const replay = ok(run(store, respelled));
    expect(replay.result).toEqual({ ...outcome.result, replayed: true });
    expect(replay.store.list).toEqual(store.list);
  });

  test("AC-A9: the same requestId with different items fails with REQUEST_ID_CONFLICT", () => {
    const { store } = firstRequest();
    expectError(
      run(store, request("req-1", [{ favoriteId: wetWipes.id, quantity: 3 }])),
      "REQUEST_ID_CONFLICT",
    );
  });

  test("AC-A9: the same requestId with the same items in a different order fails with REQUEST_ID_CONFLICT", () => {
    const { input, store } = firstRequest();
    const reordered = deepFreeze({
      ...input,
      items: [...input.items].reverse(),
    });
    expectError(run(store, reordered), "REQUEST_ID_CONFLICT");
  });

  test("AC-A9a: a favourite changed after a successful request does not affect the replay", () => {
    const { input, outcome, store } = firstRequest();
    const changed = deepFreeze({
      ...store,
      favorites: store.favorites.map((f) =>
        f.id === wetWipes.id
          ? { ...f, name: "Feuchttücher NEU", dmArticleNumber: "200001" }
          : f,
      ),
    });
    const replay = ok(run(changed, input));
    expect(replay.result).toEqual({ ...outcome.result, replayed: true });
  });

  test("AC-A9a: a favourite deleted after a successful request does not affect the replay", () => {
    const { input, outcome, store } = firstRequest();
    const deleted = deepFreeze({
      ...store,
      favorites: store.favorites.filter((f) => f.id !== wetWipes.id),
    });
    const replay = ok(run(deleted, input));
    expect(replay.result).toEqual({ ...outcome.result, replayed: true });
    expect(replay.store).toEqual(deleted);
  });

  test("a replay returns the stored result even if the list changed in the meantime", () => {
    const { input, outcome, store } = firstRequest();
    const afterShopping = deepFreeze({
      ...store,
      list: store.list.map((e) => ({
        ...e,
        status: "bought" as const,
        boughtAt: T2,
      })),
    });
    const replay = ok(run(afterShopping, input));
    expect(replay.result).toEqual({ ...outcome.result, replayed: true });
    expect(replay.store).toEqual(afterShopping);
  });

  test("the stored result itself keeps replayed: false", () => {
    const { outcome, store } = firstRequest();
    expect(store.processedRequests[0]?.result).toEqual(outcome.result);
    expect(outcome.result.replayed).toBe(false);
  });
});

describe("addToShoppingList – retention of processed requests (SPEC §4.5)", () => {
  // The rule's values are spelled out here on purpose instead of importing the
  // constants, so a changed limit makes these tests fail.
  const DAY_MS = 24 * 60 * 60 * 1000;
  const MAX_AGE_MS = 30 * DAY_MS;
  const LIMIT = 500;
  const NOW = "2026-03-10T12:00:00.000Z";
  const UNKNOWN_FAVORITE = "0b1f6a52-3c4d-4e8f-9a01-ffffffffffff";

  /** ISO timestamp `ms` milliseconds after `from` (negative: before). */
  function shifted(ms: number, from = NOW): string {
    return new Date(Date.parse(from) + ms).toISOString();
  }

  /** Stored record of an unrelated earlier request. */
  function record(requestId: string, processedAt: string): ProcessedRequest {
    return {
      requestId,
      payloadHash: "a".repeat(64),
      result: {
        requestId,
        replayed: false,
        entries: [
          {
            entryId: `entry-of-${requestId}`,
            name: dishSoap.name,
            quantity: 1,
            action: "created",
          },
        ],
      },
      processedAt,
    };
  }

  function ids(store: StoreFile): string[] {
    return store.processedRequests.map((r) => r.requestId);
  }

  function newRequest(): AddToShoppingListInput {
    return request("req-new", [{ favoriteId: toothpasteMint.id, quantity: 1 }]);
  }

  /** A successful request "req-1" (2 × wet wipes) processed at `at`. */
  function firstRequestAt(at: string) {
    const input = request("req-1", [{ favoriteId: wetWipes.id, quantity: 2 }]);
    const outcome = ok(run(makeStore(), input, context(at, "first")));
    return { input, outcome, store: deepFreeze(outcome.store) };
  }

  test("AC-A16: on a new request, a record exactly 30 days old is kept and an older one is dropped", () => {
    const store = makeStore({
      processedRequests: [
        record("req-older", shifted(-MAX_AGE_MS - 1)),
        record("req-exactly-30-days", shifted(-MAX_AGE_MS)),
        record("req-recent", shifted(-DAY_MS)),
      ],
    });
    const { store: next, result } = ok(run(store, newRequest(), context(NOW)));

    expect(result.replayed).toBe(false);
    expect(ids(next)).toEqual(["req-exactly-30-days", "req-recent", "req-new"]);
    expect(next.processedRequests.at(-1)?.processedAt).toBe(NOW);
  });

  test("AC-A16: a record with processedAt in the future relative to now is not expired", () => {
    const store = makeStore({
      processedRequests: [
        record("req-future", shifted(MAX_AGE_MS + DAY_MS)),
        record("req-older", shifted(-MAX_AGE_MS - 1)),
      ],
    });
    const { store: next } = ok(run(store, newRequest(), context(NOW)));
    expect(ids(next)).toEqual(["req-future", "req-new"]);
  });

  test("AC-A16: processedAt is compared as a point in time, not as a string", () => {
    // Same second, different precision: "…:00Z" is 500 ms before "…:00.500Z",
    // although it sorts after it as a string.
    const now = "2026-03-10T12:00:00.500Z";
    const cutoff = shifted(-MAX_AGE_MS, now); // 2026-02-08T12:00:00.500Z
    const store = makeStore({
      processedRequests: [
        record("req-just-expired", "2026-02-08T12:00:00Z"),
        record("req-at-cutoff", cutoff),
      ],
    });
    const { store: next } = ok(run(store, newRequest(), context(now)));
    expect(ids(next)).toEqual(["req-at-cutoff", "req-new"]);
  });

  test("AC-A17: a retry exactly 30 days after the request is still a replay and changes nothing", () => {
    const { input, outcome, store } = firstRequestAt(T1);
    const replay = ok(
      run(store, input, context(shifted(MAX_AGE_MS, T1), "unused")),
    );
    expect(replay.result).toEqual({ ...outcome.result, replayed: true });
    expect(replay.store).toEqual(store);
  });

  test("AC-A18: the same requestId and items more than 30 days later are processed as a new request", () => {
    const { input, store } = firstRequestAt(T1);
    const later = shifted(MAX_AGE_MS + 1, T1);
    const { store: next, result } = ok(
      run(store, input, context(later, "second")),
    );

    expect(result).toEqual({
      requestId: "req-1",
      replayed: false,
      entries: [
        {
          entryId: "first-1",
          name: wetWipes.name,
          quantity: 4,
          action: "merged",
        },
      ],
    });
    expect(next.list).toHaveLength(1);
    // The expired record is replaced, not duplicated.
    expect(next.processedRequests).toEqual([
      {
        requestId: "req-1",
        payloadHash: payloadHash(input.items),
        result,
        processedAt: later,
      },
    ]);
  });

  test("AC-A18: after expiry, the same requestId with different items is no REQUEST_ID_CONFLICT", () => {
    const { store } = firstRequestAt(T1);
    const other = request("req-1", [{ favoriteId: dishSoap.id, quantity: 1 }]);
    const { store: next, result } = ok(
      run(store, other, context(shifted(MAX_AGE_MS + 1, T1), "second")),
    );

    expect(result).toEqual({
      requestId: "req-1",
      replayed: false,
      entries: [
        {
          entryId: "second-1",
          name: dishSoap.name,
          quantity: 1,
          action: "created",
        },
      ],
    });
    expect(ids(next)).toEqual(["req-1"]);
  });

  test("AC-A19: at the limit, the new record and the 499 newest others are kept in their previous order", () => {
    // Scrambled time order: record i is ((i * 7) % 500 + 1) minutes old.
    const existing = Array.from({ length: LIMIT }, (_, i) =>
      record(`req-${i}`, shifted(-(((i * 7) % LIMIT) + 1) * 60_000)),
    );
    const oldest = existing.find(
      (r) => r.processedAt === shifted(-LIMIT * 60_000),
    );
    expect(oldest).toBeDefined();

    const { store: next } = ok(
      run(
        makeStore({ processedRequests: existing }),
        newRequest(),
        context(NOW),
      ),
    );

    expect(next.processedRequests).toHaveLength(LIMIT);
    expect(ids(next)).toEqual([
      ...existing.filter((r) => r !== oldest).map((r) => r.requestId),
      "req-new",
    ]);
  });

  test("AC-A19: equal timestamps at the limit keep the new record and drop the earliest record in the array", () => {
    const existing = Array.from({ length: LIMIT }, (_, i) =>
      record(`req-${i}`, NOW),
    );
    const { store: next } = ok(
      run(
        makeStore({ processedRequests: existing }),
        newRequest(),
        context(NOW),
      ),
    );
    expect(ids(next)).toEqual([
      ...existing.slice(1).map((r) => r.requestId),
      "req-new",
    ]);
  });

  test("AC-A19: the new record is kept even if all 500 others have processedAt in the future", () => {
    const existing = Array.from({ length: LIMIT }, (_, i) =>
      record(`req-${i}`, shifted((i + 1) * 60_000)),
    );
    const { store: next } = ok(
      run(
        makeStore({ processedRequests: existing }),
        newRequest(),
        context(NOW),
      ),
    );
    expect(next.processedRequests).toHaveLength(LIMIT);
    expect(ids(next)).toEqual([
      ...existing.slice(1).map((r) => r.requestId),
      "req-new",
    ]);
  });

  test("AC-A19: the limit compares processedAt as points in time, not as strings", () => {
    // "…T11:00:00Z" is older than "…T11:00:00.500Z" but sorts after it as a string.
    const newer = Array.from({ length: LIMIT - 2 }, (_, i) =>
      record(`req-${i}`, shifted(-(i + 1) * 60_000)),
    );
    const existing = [
      record("req-older", "2026-03-10T03:00:00Z"),
      record("req-younger", "2026-03-10T03:00:00.500Z"),
      ...newer,
    ];
    const { store: next } = ok(
      run(
        makeStore({ processedRequests: existing }),
        newRequest(),
        context(NOW),
      ),
    );
    expect(ids(next)).not.toContain("req-older");
    expect(ids(next)).toContain("req-younger");
  });

  test("AC-A19: a requestId displaced by the limit is processed again, although it is younger than 30 days", () => {
    const { input, store } = firstRequestAt(shifted(-DAY_MS));
    const others = Array.from({ length: LIMIT - 1 }, (_, i) =>
      record(`req-other-${i}`, shifted(-(i + 1) * 60_000)),
    );
    const full = makeStore({
      ...store,
      processedRequests: [...store.processedRequests, ...others],
    });
    const afterNew = deepFreeze(
      ok(run(full, newRequest(), context(NOW, "new"))).store,
    );
    expect(ids(afterNew)).not.toContain("req-1");

    const retry = ok(run(afterNew, input, context(shifted(1), "retry")));
    expect(retry.result).toEqual({
      requestId: "req-1",
      replayed: false,
      entries: [
        {
          entryId: "first-1",
          name: wetWipes.name,
          quantity: 4,
          action: "merged",
        },
      ],
    });
  });

  test("AC-A20: a replay, REQUEST_ID_CONFLICT and FAVORITE_NOT_FOUND leave processedRequests unchanged, expired records included", () => {
    const {
      input,
      outcome,
      store: afterFirst,
    } = firstRequestAt(shifted(-DAY_MS));
    const store = makeStore({
      ...afterFirst,
      processedRequests: [
        record("req-expired", shifted(-MAX_AGE_MS - DAY_MS)),
        ...afterFirst.processedRequests,
      ],
    });

    const replay = ok(run(store, input, context(NOW, "unused")));
    expect(replay.result).toEqual({ ...outcome.result, replayed: true });
    expect(replay.store).toEqual(store);
    expect(ids(replay.store)).toEqual(["req-expired", "req-1"]);

    // Errors return no state at all (checked by expectError), and `run`
    // checks that the frozen input store is unchanged.
    expectError(
      run(
        store,
        request("req-1", [{ favoriteId: dishSoap.id, quantity: 1 }]),
        context(NOW),
      ),
      "REQUEST_ID_CONFLICT",
    );
    expectError(
      run(
        store,
        request("req-new", [{ favoriteId: UNKNOWN_FAVORITE, quantity: 1 }]),
        context(NOW),
      ),
      "FAVORITE_NOT_FOUND",
    );
  });
});
