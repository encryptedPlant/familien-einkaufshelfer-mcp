// Entries held in place while the user works on them (SPEC §6.7, AC-U17).
// Pure, so the rules can be tested without a browser; the React side is in
// app/_components/list-board.tsx.

/** The sections of the page that show list entries. */
export type Section = "open" | "done";

/** Ids of entries with an open confirmation or a running action → section. */
export type HeldEntries = ReadonlyMap<string, Section>;

/**
 * The rows to show in `section` for new page data: the latest data, but an
 * entry held here stays as it was shown (`shown`, next to its previous
 * neighbours if the latest data no longer contains it). An entry held in the other section
 * is left out, so it is never shown twice.
 */
export function withHeldEntries<T extends { readonly id: string }>(
  section: Section,
  shown: readonly T[],
  latest: readonly T[],
  held: HeldEntries,
): readonly T[] {
  const heldHere = new Map(
    shown.filter((row) => held.get(row.id) === section).map((r) => [r.id, r]),
  );
  const rows = latest
    .filter((row) => (held.get(row.id) ?? section) === section)
    .map((row) => heldHere.get(row.id) ?? row);
  shown.forEach((row, index) => {
    if (!heldHere.has(row.id) || rows.some((r) => r.id === row.id)) return;
    // After its nearest predecessor that is still shown, so the row does not
    // move in the page (a moved element loses the focus).
    const before = shown
      .slice(0, index)
      .findLast((p) => rows.some((r) => r.id === p.id));
    rows.splice(
      before === undefined ? 0 : rows.findIndex((r) => r.id === before.id) + 1,
      0,
      row,
    );
  });
  return rows;
}
