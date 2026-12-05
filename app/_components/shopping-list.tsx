"use client";

// The open shopping list with "Gekauft" and "Entfernen" per entry.
// A change is shown as successful only after the Server Action has confirmed
// the write; the refreshed page data then no longer contains the entry.

import {
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  type ChangeKind,
  type ChangeOutcome,
  changeMessage,
  packs,
  refreshesList,
} from "../../src/web/messages";
import type { EntryView } from "../../src/web/shopping";
import { markBoughtAction, removeEntryAction } from "../actions";

export function ShoppingList({
  entries,
  missing,
}: {
  entries: readonly EntryView[];
  missing: boolean;
}) {
  const [status, setStatus] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);

  function settled(message: string) {
    setStatus(message);
    // The entry (and the focused button) disappears; keep keyboard users
    // in the list instead of losing focus to the page start.
    headingRef.current?.focus();
  }

  return (
    <section className="panel panel-list" aria-labelledby="list-heading">
      <div className="panel-head">
        <h2 id="list-heading" ref={headingRef} tabIndex={-1}>
          Noch zu kaufen
        </h2>
        <span className="count">{entries.length} offen</span>
      </div>
      <p className="hint">
        Mengen sind Verkaufspackungen – „2 Packungen“ heißt zwei Packungen
        kaufen.
      </p>
      <p role="status" className={status ? "notice" : "notice notice-empty"}>
        {status}
      </p>
      {entries.length === 0 ? (
        <div className="empty">
          {missing ? (
            <>
              <p className="empty-title">
                Es ist noch keine Einkaufsliste gespeichert.
              </p>
              <p>Sobald etwas hinzugefügt wird, erscheint es hier.</p>
            </>
          ) : (
            <>
              <p className="empty-title">Die Einkaufsliste ist leer.</p>
              <p>Alles erledigt – es ist nichts mehr offen.</p>
            </>
          )}
        </div>
      ) : (
        <ul className="entries">
          {entries.map((entry) => (
            <Entry key={entry.id} entry={entry} onSettled={settled} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Entry({
  entry,
  onSettled,
}: {
  entry: EntryView;
  onSettled: (message: string) => void;
}) {
  const nameId = useId();
  const confirmId = useId();
  const [, startTransition] = useTransition();
  const [busy, setBusy] = useState<ChangeKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const inFlight = useRef(false);
  const removeRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      removeRef.current?.focus();
    }
  }, [confirming]);

  function run(kind: ChangeKind) {
    // Guard against double activation before the next render.
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    setError(null);
    startTransition(async () => {
      let outcome: ChangeOutcome | "network";
      try {
        outcome =
          kind === "bought"
            ? await markBoughtAction(entry.id)
            : await removeEntryAction(entry.id);
      } catch {
        outcome = "network";
      }
      const message = changeMessage(kind, outcome, entry.name);
      if (outcome !== "network" && refreshesList(outcome)) {
        // Confirmed by the server; the refreshed list drops this entry.
        onSettled(message);
        return;
      }
      inFlight.current = false;
      setBusy(null);
      setError(message);
    });
  }

  function cancel() {
    restoreFocus.current = true;
    setConfirming(false);
    setError(null);
  }

  function onConfirmKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && busy === null) {
      event.preventDefault();
      cancel();
    }
  }

  const isBusy = busy !== null;

  return (
    <li
      className="entry"
      aria-labelledby={nameId}
      aria-busy={isBusy || undefined}
    >
      <div className="entry-main">
        <p className="entry-name" id={nameId}>
          {entry.name}
        </p>
        <p className="entry-qty">
          <span className="visually-hidden">Menge: </span>
          {packs(entry.quantity)}
        </p>
      </div>
      {(entry.category !== undefined || entry.dmUrl !== undefined) && (
        <p className="entry-meta">
          {entry.category !== undefined && (
            <span>
              <span className="visually-hidden">Kategorie: </span>
              {entry.category}
            </span>
          )}
          {entry.dmUrl !== undefined && (
            <a href={entry.dmUrl} target="_blank" rel="noopener noreferrer">
              Produktseite bei dm
              <span className="visually-hidden">
                {" "}
                für {entry.name} (öffnet in neuem Tab)
              </span>
            </a>
          )}
        </p>
      )}

      {confirming ? (
        <div
          className="confirm"
          role="group"
          aria-labelledby={confirmId}
          onKeyDown={onConfirmKeyDown}
        >
          <p id={confirmId} className="confirm-text">
            {entry.name} wirklich entfernen?
          </p>
          <div className="actions">
            <button
              type="button"
              className="button button-danger"
              aria-label={`Entfernen von ${entry.name} bestätigen`}
              aria-disabled={isBusy || undefined}
              onClick={() => run("remove")}
            >
              Bestätigen
            </button>
            <button
              ref={cancelRef}
              type="button"
              className="button button-quiet"
              aria-label={`Entfernen von ${entry.name} abbrechen`}
              aria-disabled={isBusy || undefined}
              onClick={() => !isBusy && cancel()}
            >
              Abbrechen
            </button>
          </div>
        </div>
      ) : (
        <div className="actions">
          <button
            type="button"
            className="button button-primary"
            aria-label={`${entry.name} als gekauft markieren`}
            aria-disabled={isBusy || undefined}
            onClick={() => run("bought")}
          >
            Gekauft
          </button>
          <button
            ref={removeRef}
            type="button"
            className="button button-quiet"
            aria-label={`${entry.name} entfernen`}
            aria-disabled={isBusy || undefined}
            onClick={() => {
              if (isBusy) return;
              setError(null);
              setConfirming(true);
            }}
          >
            Entfernen
          </button>
        </div>
      )}

      <p className="entry-progress" aria-live="polite">
        {busy === "bought" && "Wird als gekauft gespeichert …"}
        {busy === "remove" && "Wird entfernt …"}
      </p>
      {error !== null && (
        <p className="entry-error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}
