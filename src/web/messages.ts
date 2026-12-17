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
  | "invalid"
  /** The entry was reopened since the page showed it; nothing changed. */
  | "changed"
  /** Reopen: the entry is already open; nothing changed. */
  | "not-bought"
  /** Reopen: the same product is already open as another entry; nothing changed. */
  | "already-open"
  /** Reopen: an open entry has contradicting identifiers; nothing changed. */
  | "identity-conflict";

export type ChangeKind = "bought" | "remove" | "reopen";

/** Outcomes after which the displayed list is out of date and was refreshed. */
export function refreshesList(outcome: ChangeOutcome): boolean {
  return (
    settles(outcome) ||
    outcome === "changed" ||
    outcome === "already-open" ||
    outcome === "identity-conflict"
  );
}

/**
 * Outcomes after which the entry leaves its section (the change happened, or
 * the entry was already changed elsewhere). Their message is a status for the
 * whole list. All other outcomes are shown at the entry, which stays.
 */
export function settles(outcome: ChangeOutcome | "network"): boolean {
  return (
    outcome === "done" ||
    outcome === "not-found" ||
    outcome === "not-open" ||
    outcome === "not-bought"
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
        : kind === "remove"
          ? `${q} wurde von der Liste entfernt.`
          : `${q} steht wieder auf der Liste.`;
    case "not-found":
      return kind === "reopen"
        ? `${q} gibt es nicht mehr – der Eintrag wurde inzwischen entfernt. Es wurde nichts geändert; die Liste ist jetzt aktuell.`
        : `${q} stand nicht mehr auf der Liste – der Eintrag wurde inzwischen entfernt. Es wurde nichts geändert; die Liste ist jetzt aktuell.`;
    case "changed":
      return kind === "reopen"
        ? `${q} wurde inzwischen wieder auf die Liste gesetzt und erneut abgehakt. Deine Aktion wurde nicht ausgeführt; die Liste ist jetzt aktuell.`
        : `${q} wurde inzwischen abgehakt und wieder auf die Liste gesetzt. Deine Aktion wurde nicht ausgeführt; die Liste ist jetzt aktuell.`;
    case "not-bought":
      return `${q} stand bereits wieder auf der Liste. Es wurde nichts geändert; die Liste ist jetzt aktuell.`;
    case "already-open":
      return `${q} steht bereits als offener Eintrag auf der Liste und wurde deshalb nicht wieder geöffnet. Es wurde nichts geändert.`;
    case "identity-conflict":
      return `${q} passt nicht eindeutig zu einem offenen Eintrag (abweichende dm-Artikelnummer) und wurde nicht wieder geöffnet. Es wurde nichts geändert.`;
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

/**
 * Shown when a removal is cancelled and the entry has left the list while
 * its confirmation was open (SPEC AC-U17).
 */
export function goneMessage(name: string): string {
  return `„${name}“ steht inzwischen nicht mehr auf der Liste. Es wurde nichts geändert.`;
}

/** "2×": the quantity shown before the product name (sales packs). */
export function quantityPrefix(quantity: number): string {
  return `${quantity}×`;
}

/**
 * When a purchase happened, for "Erledigt": "heute, 14:20" or
 * "gestern, 21:05" in the given time zone (default: the server's).
 */
export function boughtTimeLabel(
  boughtAt: string,
  now: string,
  timeZone?: string,
): string {
  const zone = timeZone !== undefined ? { timeZone } : {};
  const day = new Intl.DateTimeFormat("en-CA", {
    ...zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const time = new Intl.DateTimeFormat("de-DE", {
    ...zone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(boughtAt));
  const bought = day.format(new Date(boughtAt));
  if (bought === day.format(new Date(now))) return `heute, ${time}`;
  if (bought === dayBefore(day.format(new Date(now))))
    return `gestern, ${time}`;
  const date = new Intl.DateTimeFormat("de-DE", {
    ...zone,
    day: "numeric",
    month: "numeric",
  }).format(new Date(boughtAt));
  return `${date}, ${time}`;
}

/**
 * The calendar day before a "YYYY-MM-DD" date. Counted on the date, not as 24
 * hours: days with a daylight-saving change have 23 or 25 hours.
 */
function dayBefore(date: string): string {
  const day = new Date(`${date}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}
