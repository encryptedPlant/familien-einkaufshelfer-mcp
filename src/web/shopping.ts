// Server-side data and changes for the shopping page. Combines validation,
// core logic and the shared Store; no business rules of its own.

import { existsSync } from "node:fs";
import type { ErrorCode, Result } from "../core/errors";
import { entryRevision } from "../core/list-entries";
import { openEntries, recentlyBought } from "../core/shopping-list";
import type { Favorite, ListEntry } from "../core/types";
import { validateEntryId, validateEntryRevision } from "../core/validation";
import {
  markEntryBoughtInStore,
  removeEntryFromStore,
  reopenEntryInStore,
} from "../store/operations";
import type { Store } from "../store/store";
import { boughtTimeLabel, type ChangeOutcome } from "./messages";

/** What the page shows of an open entry (only fields the UI renders). */
export type EntryView = {
  readonly id: string;
  /** Sent back with every action on this entry (SPEC AC-U16). */
  readonly revision: number;
  readonly name: string;
  readonly quantity: number;
  readonly category?: string;
  readonly dmUrl?: string;
};

/** A recent purchase under "Erledigt". */
export type DoneView = {
  readonly id: string;
  /** Sent back with every action on this entry (SPEC AC-U16). */
  readonly revision: number;
  readonly name: string;
  readonly quantity: number;
  readonly boughtAt: string;
  /** "heute, 14:20" – formatted on the server, so client and server agree. */
  readonly boughtLabel: string;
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
      /** Bought in the last 24 hours, newest first (SPEC §6.7). */
      readonly done: readonly DoneView[];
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
  now: string,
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
    done: recentlyBought(result.value.list, now).map((e) => doneView(e, now)),
  };
}

/** Validates the entry id, marks the entry bought and reports the outcome. */
export async function markBought(
  store: Store | undefined,
  entryId: unknown,
  revision: unknown,
  now: string,
): Promise<ChangeOutcome> {
  if (store === undefined) return "setup";
  const id = validateEntryId(entryId);
  const seen = validateEntryRevision(revision);
  if (!id.ok || !seen.ok) return "invalid";
  return outcomeOf(
    await markEntryBoughtInStore(store, id.value, seen.value, now),
  );
}

/** Validates entry id and revision, removes the entry and reports the outcome. */
export async function remove(
  store: Store | undefined,
  entryId: unknown,
  revision: unknown,
): Promise<ChangeOutcome> {
  if (store === undefined) return "setup";
  const id = validateEntryId(entryId);
  const seen = validateEntryRevision(revision);
  if (!id.ok || !seen.ok) return "invalid";
  return outcomeOf(await removeEntryFromStore(store, id.value, seen.value));
}

/**
 * Validates entry id and revision, puts a bought entry back on the list and
 * reports the outcome.
 */
export async function reopen(
  store: Store | undefined,
  entryId: unknown,
  revision: unknown,
): Promise<ChangeOutcome> {
  if (store === undefined) return "setup";
  const id = validateEntryId(entryId);
  const seen = validateEntryRevision(revision);
  if (!id.ok || !seen.ok) return "invalid";
  return outcomeOf(await reopenEntryInStore(store, id.value, seen.value));
}

const OUTCOME_BY_CODE: Partial<Record<ErrorCode, ChangeOutcome>> = {
  ENTRY_NOT_FOUND: "not-found",
  ENTRY_NOT_OPEN: "not-open",
  ENTRY_NOT_BOUGHT: "not-bought",
  ENTRY_CHANGED: "changed",
  PRODUCT_ALREADY_OPEN: "already-open",
  PRODUCT_IDENTITY_CONFLICT: "identity-conflict",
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
    revision: entryRevision(entry),
    name,
    quantity: entry.quantity,
    ...(category !== undefined ? { category } : {}),
    ...(dmUrl !== undefined ? { dmUrl } : {}),
  };
}

function doneView(entry: ListEntry, now: string): DoneView {
  const boughtAt = entry.boughtAt as string;
  return {
    id: entry.id,
    revision: entryRevision(entry),
    name: entry.product.name,
    quantity: entry.quantity,
    boughtAt,
    boughtLabel: boughtTimeLabel(boughtAt, now),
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
