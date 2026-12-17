// Store-backed use of the core logic (SPEC §4.5, R5).

import { addToShoppingList, type AddContext } from "../core/add-to-list";
import type { Result } from "../core/errors";
import { saveFavorite, type SaveFavoriteContext } from "../core/favorites";
import {
  markEntryBought,
  removeEntry,
  reopenEntry,
} from "../core/list-entries";
import type {
  AddResult,
  AddToShoppingListInput,
  Favorite,
  ListEntry,
  SaveFavoriteInput,
} from "../core/types";
import type { Store } from "./store";

/**
 * Applies a validated request inside one `update`: the requestId lookup, the
 * list change and the processed-request record are written together. A
 * business error or a replay writes nothing. A new request is only reported
 * as successful after the write has completed.
 */
export function addToShoppingListInStore(
  store: Store,
  input: AddToShoppingListInput,
  context: AddContext,
): Promise<Result<AddResult>> {
  return store.update((current) => {
    const outcome = addToShoppingList(current, input, context);
    if (!outcome.ok) return outcome;
    const { result, store: next } = outcome.value;
    return result.replayed
      ? { ok: true, value: result }
      : { ok: true, value: result, next };
  });
}

/**
 * Marks one open entry as bought inside one `update` (SPEC §6.7). The entry
 * is looked up under the lock, so a concurrent change (bought or removed in
 * the meantime) is reported instead of overwritten; then nothing is written.
 * Success is only reported after the write has completed.
 */
export function markEntryBoughtInStore(
  store: Store,
  entryId: string,
  revision: number,
  now: string,
): Promise<Result<ListEntry>> {
  return store.update((current) => {
    const outcome = markEntryBought(current, entryId, revision, now);
    if (!outcome.ok) return outcome;
    return { ok: true, value: outcome.value.entry, next: outcome.value.store };
  });
}

/**
 * Deletes one open entry permanently inside one `update` (SPEC §6.7, A7).
 * Same rules as `markEntryBoughtInStore`; returns the removed entry.
 */
export function removeEntryFromStore(
  store: Store,
  entryId: string,
  revision: number,
): Promise<Result<ListEntry>> {
  return store.update((current) => {
    const outcome = removeEntry(current, entryId, revision);
    if (!outcome.ok) return outcome;
    return { ok: true, value: outcome.value.entry, next: outcome.value.store };
  });
}

/**
 * Sets a bought entry back to open inside one `update` (SPEC §6.7). The
 * entry and the open list are read under the lock, so the check for the same
 * revision and for the same product among the open entries sees changes by other processes; a refusal
 * writes nothing. Success is only reported after the write has completed.
 */
export function reopenEntryInStore(
  store: Store,
  entryId: string,
  revision: number,
): Promise<Result<ListEntry>> {
  return store.update((current) => {
    const outcome = reopenEntry(current, entryId, revision);
    if (!outcome.ok) return outcome;
    return { ok: true, value: outcome.value.entry, next: outcome.value.store };
  });
}

/**
 * Saves a validated favourite inside one `update`, so the alias check runs
 * under the same lock as the write. A conflict writes nothing; success is
 * only reported after the write has completed.
 */
export function saveFavoriteInStore(
  store: Store,
  input: SaveFavoriteInput,
  context: SaveFavoriteContext,
): Promise<Result<Favorite>> {
  return store.update((current) => {
    const outcome = saveFavorite(current, input, context);
    if (!outcome.ok) return outcome;
    return {
      ok: true,
      value: outcome.value.favorite,
      next: outcome.value.store,
    };
  });
}
