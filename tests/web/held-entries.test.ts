import { describe, expect, test } from "vitest";
import { type HeldEntries, withHeldEntries } from "../../src/web/held-entries";

type Row = { readonly id: string; readonly note: string };
const row = (id: string, note = "old"): Row => ({ id, note });
const held = (entries: Record<string, "open" | "done">): HeldEntries =>
  new Map(Object.entries(entries));

describe("AC-U17: entries held in place", () => {
  const shown = [row("a"), row("b"), row("c")];

  test("without held entries the latest data is shown as it is", () => {
    const latest = [row("c", "new"), row("d", "new")];
    expect(withHeldEntries("open", shown, latest, held({}))).toEqual(latest);
  });

  test("a held entry missing from the latest data stays at its place; others are updated", () => {
    const latest = [row("a", "new"), row("c", "new"), row("d", "new")];
    expect(withHeldEntries("open", shown, latest, held({ b: "open" }))).toEqual(
      [row("a", "new"), row("b"), row("c", "new"), row("d", "new")],
    );
  });

  test("a held entry keeps the data the page showed (the same object)", () => {
    const latest = [row("a", "new"), row("b", "new"), row("c", "new")];
    const result = withHeldEntries("open", shown, latest, held({ b: "open" }));
    expect(result).toEqual([row("a", "new"), row("b"), row("c", "new")]);
    expect(result[1]).toBe(shown[1]);
  });

  test("all held entries stay, also when the latest data is empty", () => {
    expect(
      withHeldEntries("open", shown, [], held({ a: "open", c: "open" })),
    ).toEqual([row("a"), row("c")]);
  });

  test("a held entry keeps its order next to its neighbours when entries before it are gone", () => {
    // Moving the row in the page would take the focus out of its confirmation.
    expect(
      withHeldEntries(
        "open",
        shown,
        [row("c", "new"), row("d", "new")],
        held({ b: "open" }),
      ),
    ).toEqual([row("b"), row("c", "new"), row("d", "new")]);
  });

  test("an entry held in one section is never shown in the other", () => {
    const latestDone = [row("b", "bought"), row("x")];
    expect(
      withHeldEntries("done", [row("x")], latestDone, held({ b: "open" })),
    ).toEqual([row("x")]);
    expect(withHeldEntries("open", shown, shown, held({ b: "done" }))).toEqual([
      row("a"),
      row("c"),
    ]);
  });
});
