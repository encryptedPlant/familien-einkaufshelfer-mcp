// The open shopping list (SPEC §6.3). Pure, no I/O.

import type { ListEntry } from "./types";

/**
 * Open entries only, ordered by `addedAt` ascending. Timestamps are compared
 * as points in time; equal timestamps keep the store order (stable sort).
 */
export function openEntries(list: readonly ListEntry[]): ListEntry[] {
  return list
    .filter((entry) => entry.status === "open")
    .sort((a, b) => Date.parse(a.addedAt) - Date.parse(b.addedAt));
}

/** How long a purchase is shown under "Erledigt" (SPEC §6.7). */
export const RECENTLY_BOUGHT_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Bought entries with `boughtAt` in [now − 24 h, now], newest first. Exactly
 * 24 hours ago is included; a `boughtAt` after `now` is not a past purchase.
 * Timestamps are compared as points in time; equal timestamps keep the store
 * order. Older purchases stay stored; they are just not returned.
 */
export function recentlyBought(
  list: readonly ListEntry[],
  now: string,
): ListEntry[] {
  const nowMs = Date.parse(now);
  return list
    .filter((entry) => {
      if (entry.status !== "bought" || entry.boughtAt === undefined) {
        return false;
      }
      const age = nowMs - Date.parse(entry.boughtAt);
      return age >= 0 && age <= RECENTLY_BOUGHT_WINDOW_MS;
    })
    .sort(
      (a, b) =>
        Date.parse(b.boughtAt as string) - Date.parse(a.boughtAt as string),
    );
}
