// Server-side data and changes for the shopping page. Combines validation,
// core logic and the shared Store; no business rules of its own.

import { existsSync } from "node:fs";
import type { ErrorCode, Result } from "../core/errors";
import { openEntries } from "../core/shopping-list";
import type { Favorite, ListEntry } from "../core/types";
import { validateEntryId } from "../core/validation";
import {
  markEntryBoughtInStore,
  removeEntryFromStore,
} from "../store/operations";
import type { Store } from "../store/store";
import type { ChangeOutcome } from "./messages";

/** What the page shows of an open entry (only fields the UI renders). */
export type EntryView = {
  readonly id: string;
  readonly name: string;
  readonly quantity: number;
  readonly category?: string;
  readonly dmUrl?: string;
};

export type FavoriteView = {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly aliases: readonly string[];
};

export type ShoppingData =
  | {
      readonly status: "ok";
      /** No store file yet: shown as an empty list with its own hint. */
      readonly missing: boolean;
      readonly entries: readonly EntryView[];
      readonly favorites: readonly FavoriteView[];
    }
  | {
      readonly status: "error";
      readonly reason: "setup" | "unavailable" | "corrupt";
    };

/**
 * Reads the store once for one page request. Errors are reported as a
 * reason only (no paths, no store content); details are in the server log.
 */
export async function loadShoppingData(
  store: Store | undefined,
): Promise<ShoppingData> {
  if (store === undefined) return { status: "error", reason: "setup" };
  const missing = !existsSync(store.path);
  const result = await store.read();
  if (!result.ok) {
    return {
      status: "error",
      reason:
        result.error.code === "STORAGE_CORRUPT" ? "corrupt" : "unavailable",
    };
  }
  return {
    status: "ok",
    missing,
    entries: openEntries(result.value.list).map(entryView),
    favorites: [...result.value.favorites]
      .sort((a, b) => a.name.localeCompare(b.name, "de"))
      .map(favoriteView),
  };
}

/** Validates the entry id, marks the entry bought and reports the outcome. */
export async function markBought(
  store: Store | undefined,
  entryId: unknown,
  now: string,
): Promise<ChangeOutcome> {
  if (store === undefined) return "setup";
  const id = validateEntryId(entryId);
  if (!id.ok) return "invalid";
  return outcomeOf(await markEntryBoughtInStore(store, id.value, now));
}

/** Validates the entry id, removes the entry and reports the outcome. */
export async function remove(
  store: Store | undefined,
  entryId: unknown,
): Promise<ChangeOutcome> {
  if (store === undefined) return "setup";
  const id = validateEntryId(entryId);
  if (!id.ok) return "invalid";
  return outcomeOf(await removeEntryFromStore(store, id.value));
}

const OUTCOME_BY_CODE: Partial<Record<ErrorCode, ChangeOutcome>> = {
  ENTRY_NOT_FOUND: "not-found",
  ENTRY_NOT_OPEN: "not-open",
  STORAGE_CORRUPT: "corrupt",
  VALIDATION_ERROR: "invalid",
};

function outcomeOf(result: Result<unknown>): ChangeOutcome {
  if (result.ok) return "done";
  return OUTCOME_BY_CODE[result.error.code] ?? "unavailable";
}

function entryView(entry: ListEntry): EntryView {
  const { name, category, dmUrl } = entry.product;
  return {
    id: entry.id,
    name,
    quantity: entry.quantity,
    ...(category !== undefined ? { category } : {}),
    ...(dmUrl !== undefined ? { dmUrl } : {}),
  };
}

function favoriteView(favorite: Favorite): FavoriteView {
  return {
    id: favorite.id,
    name: favorite.name,
    category: favorite.category,
    aliases: favorite.aliases,
  };
}
