// Changing single list entries from the UI (SPEC §6.7). Pure, no I/O: the
// caller passes the current state (and the time) and persists the result.
//
// Entries are addressed by id only, never by name. Only open entries can be
// changed: an entry that was bought or removed in the meantime (e.g. in
// another tab) is reported as such and nothing changes, so the UI never
// shows a success it did not cause. Favourites, other entries and processed
// requests are kept as they are.

import type { Result } from "./errors";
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

function findOpenEntry(
  store: StoreFile,
  entryId: string,
): Result<{ entry: ListEntry; index: number }> {
  const index = store.list.findIndex((e) => e.id === entryId);
  const entry = store.list[index];
  if (entry === undefined) {
    return {
      ok: false,
      error: {
        code: "ENTRY_NOT_FOUND",
        message: "the list entry does not exist (any more)",
        details: { entryId },
      },
    };
  }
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
