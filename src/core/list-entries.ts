// Changing single list entries from the UI (SPEC §6.7). Pure, no I/O: the
// caller passes the current state (and the time) and persists the result.
//
// Entries are addressed by id only, never by name. Only open entries can be
// changed: an entry that was bought or removed in the meantime (e.g. in
// another tab) is reported as such and nothing changes, so the UI never
// shows a success it did not cause. Favourites, other entries and processed
// requests are kept as they are.
//
// Every change also carries the entry's revision as the caller saw it. After
// "bought" and "reopened" an entry looks as before; only the revision tells
// an action on the old view from a current one (AC-U16).

import type { CoreError, Result } from "./errors";
import { findSameProduct, identityOfEntry } from "./identity";
import type { ListEntry, StoreFile } from "./types";

export type EntryChange = {
  readonly store: StoreFile;
  /** The entry as it is after the change (bought) or was before (removed). */
  readonly entry: ListEntry;
};

/** The entry's revision; entries that were never reopened have none (0). */
export function entryRevision(entry: ListEntry): number {
  return entry.revision ?? 0;
}

/**
 * Sets an open entry to `bought` with `boughtAt = now`. Missing entry →
 * ENTRY_NOT_FOUND; already bought → ENTRY_NOT_OPEN (its `boughtAt` is kept);
 * reopened since the caller saw it → ENTRY_CHANGED.
 */
export function markEntryBought(
  store: StoreFile,
  entryId: string,
  revision: number,
  now: string,
): Result<EntryChange> {
  const found = findOpenEntry(store, entryId, revision);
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
 * purchase history is never deleted from the UI); reopened since the caller
 * saw it → ENTRY_CHANGED.
 */
export function removeEntry(
  store: StoreFile,
  entryId: string,
  revision: number,
): Result<EntryChange> {
  const found = findOpenEntry(store, entryId, revision);
  if (!found.ok) return found;
  const { entry, index } = found.value;
  const list = store.list.filter((_, i) => i !== index);
  return { ok: true, value: { store: { ...store, list }, entry } };
}

/**
 * Sets a bought entry back to `open`, drops `boughtAt` and raises the
 * revision by 1 (SPEC §6.7). The age of the purchase does not matter here.
 * Id, product snapshot, quantity and `addedAt` are kept, and so is its
 * position in the list. Missing entry → ENTRY_NOT_FOUND; already open →
 * ENTRY_NOT_BOUGHT; reopened and bought again since the caller saw it →
 * ENTRY_CHANGED. If the same product (SPEC §4.2) is already on the list
 * as another open entry, the entry is not reopened and nothing is merged:
 * PRODUCT_ALREADY_OPEN, or PRODUCT_IDENTITY_CONFLICT for contradicting
 * identifiers.
 */
export function reopenEntry(
  store: StoreFile,
  entryId: string,
  revision: number,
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
  if (entryRevision(entry) !== revision) return changed(entry, revision);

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
  const reopened: ListEntry = {
    ...rest,
    status: "open",
    revision: entryRevision(entry) + 1,
  };
  const list = store.list.slice();
  list[index] = reopened;
  return { ok: true, value: { store: { ...store, list }, entry: reopened } };
}

type Refusal = { readonly ok: false; readonly error: CoreError };

function changed(entry: ListEntry, expected: number): Refusal {
  return {
    ok: false,
    error: {
      code: "ENTRY_CHANGED",
      message: "the list entry was reopened since it was shown",
      details: {
        entryId: entry.id,
        name: entry.product.name,
        expectedRevision: expected,
        revision: entryRevision(entry),
      },
    },
  };
}

function notFound(entryId: string): Refusal {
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
  revision: number,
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
  if (entryRevision(entry) !== revision) return changed(entry, revision);
  return { ok: true, value: { entry, index } };
}
