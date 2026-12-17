// Changing single list entries from the UI (SPEC §6.7). Pure, no I/O: the
// caller passes the current state (and the time) and persists the result.
//
// Entries are addressed by id only, never by name. Only open entries can be
// changed: an entry that was bought or removed in the meantime (e.g. in
// another tab) is reported as such and nothing changes, so the UI never
// shows a success it did not cause. Favourites, other entries and processed
// requests are kept as they are.

import type { CoreError, Result } from "./errors";
import { findSameProduct, identityOfEntry } from "./identity";
import type { ListEntry, StoreFile } from "./types";

export type EntryChange = {
  readonly store: StoreFile;
  /** The entry as it is after the change (bought) or was before (removed). */
  readonly entry: ListEntry;
};

/**
 * Sets an open entry to `bought` with `boughtAt = now`. Missing entry →
 * ENTRY_NOT_FOUND; already bought → ENTRY_NOT_OPEN (its `boughtAt` is kept).
 */
export function markEntryBought(
  store: StoreFile,
  entryId: string,
  now: string,
): Result<EntryChange> {
  const found = findOpenEntry(store, entryId);
  if (!found.ok) return found;
  const { entry, index } = found.value;
  const bought: ListEntry = { ...entry, status: "bought", boughtAt: now };
  const list = store.list.slice();
  list[index] = bought;
  return { ok: true, value: { store: { ...store, list }, entry: bought } };
}

/**
 * Deletes an open entry permanently (SPEC A7). Missing entry →
 * ENTRY_NOT_FOUND; bought entry → ENTRY_NOT_OPEN (it stays stored, so
 * purchase history is never deleted from the UI).
 */
export function removeEntry(
  store: StoreFile,
  entryId: string,
): Result<EntryChange> {
  const found = findOpenEntry(store, entryId);
  if (!found.ok) return found;
  const { entry, index } = found.value;
  const list = store.list.filter((_, i) => i !== index);
  return { ok: true, value: { store: { ...store, list }, entry } };
}

/**
 * Sets a bought entry back to `open` and drops `boughtAt` (SPEC §6.7).
 * Id, product snapshot, quantity and `addedAt` are kept, and so is its
 * position in the list. Missing entry → ENTRY_NOT_FOUND; already open →
 * ENTRY_NOT_BOUGHT. If the same product (SPEC §4.2) is already on the list
 * as another open entry, the entry is not reopened and nothing is merged:
 * PRODUCT_ALREADY_OPEN, or PRODUCT_IDENTITY_CONFLICT for contradicting
 * identifiers.
 */
export function reopenEntry(
  store: StoreFile,
  entryId: string,
): Result<EntryChange> {
  const index = store.list.findIndex((e) => e.id === entryId);
  const entry = store.list[index];
  if (entry === undefined) return notFound(entryId);
  if (entry.status !== "bought") {
    return {
      ok: false,
      error: {
        code: "ENTRY_NOT_BOUGHT",
        message: "the list entry is already open",
        details: { entryId, name: entry.product.name },
      },
    };
  }

  const open = store.list.filter((e) => e.status === "open");
  const lookup = findSameProduct(
    identityOfEntry(entry),
    open.map(identityOfEntry),
  );
  if (lookup.kind === "match" || lookup.kind === "conflict") {
    const openEntryIds =
      lookup.kind === "match"
        ? [(open[lookup.index] as ListEntry).id]
        : lookup.indices.map((i) => (open[i] as ListEntry).id);
    const identityConflict =
      lookup.kind === "conflict" && lookup.reason === "article-number-mismatch";
    return {
      ok: false,
      error: {
        code: identityConflict
          ? "PRODUCT_IDENTITY_CONFLICT"
          : "PRODUCT_ALREADY_OPEN",
        message: identityConflict
          ? "an open entry has a different dm article number for the same dm URL"
          : "the same product is already on the open list",
        details: {
          entryId,
          name: entry.product.name,
          openEntryId: openEntryIds[0],
          openEntryIds,
        },
      },
    };
  }

  const { boughtAt: _boughtAt, ...rest } = entry;
  const reopened: ListEntry = { ...rest, status: "open" };
  const list = store.list.slice();
  list[index] = reopened;
  return { ok: true, value: { store: { ...store, list }, entry: reopened } };
}

function notFound(entryId: string): {
  readonly ok: false;
  readonly error: CoreError;
} {
  return {
    ok: false,
    error: {
      code: "ENTRY_NOT_FOUND",
      message: "the list entry does not exist (any more)",
      details: { entryId },
    },
  };
}

function findOpenEntry(
  store: StoreFile,
  entryId: string,
): Result<{ entry: ListEntry; index: number }> {
  const index = store.list.findIndex((e) => e.id === entryId);
  const entry = store.list[index];
  if (entry === undefined) return notFound(entryId);
  if (entry.status !== "open") {
    return {
      ok: false,
      error: {
        code: "ENTRY_NOT_OPEN",
        message: "the list entry is already marked as bought",
        details: { entryId, name: entry.product.name },
      },
    };
  }
  return { ok: true, value: { entry, index } };
}
