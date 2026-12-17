"use server";

// Server Actions of the shopping page. They run in the page segment's
// Node.js runtime (app/page.tsx). Every change goes through the shared
// Store's locked update(fn); success is only reported after the write.
// `revision` is the entry's revision as the page showed it (SPEC AC-U16).

import { refresh } from "next/cache";
import type { ChangeOutcome } from "../src/web/messages";
import { refreshesList } from "../src/web/messages";
import { markBought, remove, reopen } from "../src/web/shopping";
import { uiStore } from "../src/web/store";

function store() {
  const resolved = uiStore();
  return resolved.ok ? resolved.store : undefined;
}

/** Marks one open entry as bought (status bought, boughtAt now). */
export async function markBoughtAction(
  entryId: unknown,
  revision: unknown,
): Promise<ChangeOutcome> {
  const outcome = await markBought(
    store(),
    entryId,
    revision,
    new Date().toISOString(),
  );
  if (refreshesList(outcome)) refresh();
  return outcome;
}

/** Deletes one open entry permanently. */
export async function removeEntryAction(
  entryId: unknown,
  revision: unknown,
): Promise<ChangeOutcome> {
  const outcome = await remove(store(), entryId, revision);
  if (refreshesList(outcome)) refresh();
  return outcome;
}

/** Puts a bought entry back on the open list (refused if already open). */
export async function reopenEntryAction(
  entryId: unknown,
  revision: unknown,
): Promise<ChangeOutcome> {
  const outcome = await reopen(store(), entryId, revision);
  if (refreshesList(outcome)) refresh();
  return outcome;
}
