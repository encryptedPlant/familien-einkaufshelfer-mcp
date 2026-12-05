// German UI texts for list changes (SPEC §6.7, R9). Pure; used by the client
// components. Messages never contain paths or technical error details.

/** What happened to a list change, as reported by a Server Action. */
export type ChangeOutcome =
  /** Persisted. */
  | "done"
  /** The entry no longer exists (removed in the meantime); nothing changed. */
  | "not-found"
  /** The entry was already bought; nothing changed. */
  | "not-open"
  /** Storage locked, unreadable or not writable; nothing changed. */
  | "unavailable"
  /** The store file is invalid; nothing changed. */
  | "corrupt"
  /** The UI cannot resolve its store (wrong start-up directory). */
  | "setup"
  /** The request did not carry a valid entry id. */
  | "invalid";

export type ChangeKind = "bought" | "remove";

/** Outcomes after which the displayed list is out of date and was refreshed. */
export function refreshesList(outcome: ChangeOutcome): boolean {
  return (
    outcome === "done" || outcome === "not-found" || outcome === "not-open"
  );
}

/**
 * Text for an outcome. `done`, `not-found` and `not-open` are status
 * messages for the whole list (the entry disappears); the others are errors
 * shown at the entry, which keeps its buttons for another try.
 */
export function changeMessage(
  kind: ChangeKind,
  outcome: ChangeOutcome | "network",
  name: string,
): string {
  const q = `„${name}“`;
  switch (outcome) {
    case "done":
      return kind === "bought"
        ? `${q} ist als gekauft markiert.`
        : `${q} wurde von der Liste entfernt.`;
    case "not-found":
      return `${q} stand nicht mehr auf der Liste – der Eintrag wurde inzwischen entfernt. Es wurde nichts geändert; die Liste ist jetzt aktuell.`;
    case "not-open":
      return kind === "bought"
        ? `${q} war bereits als gekauft markiert. Es wurde nichts geändert; die Liste ist jetzt aktuell.`
        : `${q} wurde inzwischen als gekauft markiert und deshalb nicht entfernt. Die Liste ist jetzt aktuell.`;
    case "unavailable":
      return "Die Änderung wurde nicht gespeichert: Der Speicher ist gerade nicht erreichbar. Bitte versuche es gleich noch einmal.";
    case "corrupt":
      return "Die Änderung wurde nicht gespeichert: Die gespeicherten Daten sind beschädigt. Bitte prüfe die Speicherdatei, bevor du es erneut versuchst.";
    case "setup":
      return "Die Änderung wurde nicht gespeichert: Der Speicher ist nicht eingerichtet.";
    case "invalid":
      return "Dieser Eintrag konnte nicht zugeordnet werden. Bitte lade die Seite neu.";
    case "network":
      return "Der Server hat nicht geantwortet, die Änderung ist nicht bestätigt. Bitte versuche es erneut – ein doppelter Versuch ändert nichts zweimal.";
  }
}

/** "1 Packung", "2 Packungen": quantities are sales packs (SPEC §3). */
export function packs(quantity: number): string {
  return quantity === 1 ? "1 Packung" : `${quantity} Packungen`;
}
