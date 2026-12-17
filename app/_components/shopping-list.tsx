"use client";

// The open shopping list: one row per entry with a large tick area (native
// checkbox) and a small remove button. A change is shown as successful only
// after the Server Action has confirmed the write; until then the row shows
// a neutral saving state, never a ticked box or a struck-through name. The
// refreshed page data then no longer contains the entry.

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
  goneMessage,
  packs,
  quantityPrefix,
  settles,
} from "../../src/web/messages";
import type { EntryView } from "../../src/web/shopping";
import { markBoughtAction, removeEntryAction } from "../actions";
import { usePauseAutoRefresh } from "./auto-refresh";
import { TrashIcon } from "./icons";
import { useListBoard, useMessageOutlivesRow } from "./list-board";
import { useListStatus } from "./list-status";

export const LIST_HEADING_ID = "list-heading";

/** How long an entry that appeared while the page was open is highlighted. */
const HIGHLIGHT_MS = 4_000;

/**
 * Ids of entries that appeared since the last data, for a short highlight.
 * Entries of the first load are never new.
 */
function useNewEntryIds(entries: readonly EntryView[]): ReadonlySet<string> {
  const known = useRef<ReadonlySet<string> | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const before = known.current;
    known.current = new Set(entries.map((entry) => entry.id));
    if (before === null) return;
    const added = entries.filter((entry) => !before.has(entry.id));
    if (added.length > 0) setFresh(new Set(added.map((entry) => entry.id)));
  }, [entries]);

  useEffect(() => {
    if (fresh.size === 0) return;
    const timer = setTimeout(() => setFresh(new Set()), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [fresh]);

  return fresh;
}

export function ShoppingList({ missing }: { missing: boolean }) {
  const { open: entries } = useListBoard();
  const { status, setStatus } = useListStatus();
  const fresh = useNewEntryIds(entries);
  const headingRef = useRef<HTMLHeadingElement>(null);

  function settled(message: string) {
    setStatus(message);
    // The entry (and the focused control) disappears; keep keyboard users
    // in the list instead of losing focus to the page start.
    headingRef.current?.focus();
  }

  function goneWithMessage(message: string, hadFocus: boolean) {
    setStatus(message);
    if (hadFocus) headingRef.current?.focus();
  }

  return (
    <section className="list-section" aria-labelledby={LIST_HEADING_ID}>
      <div className="section-head">
        <h2 id={LIST_HEADING_ID} ref={headingRef} tabIndex={-1}>
          Noch zu kaufen
        </h2>
        <span className="section-count">{entries.length} offen</span>
      </div>
      <p role="status" className={status ? "notice" : "notice notice-empty"}>
        {status}
      </p>
      {entries.length === 0 ? (
        <div className="sheet empty">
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
              <p>Alles erledigt – neue Einkäufe erscheinen hier.</p>
            </>
          )}
        </div>
      ) : (
        <ul className="sheet entries">
          {entries.map((entry) => (
            <Entry
              key={entry.id}
              entry={entry}
              isNew={fresh.has(entry.id)}
              onSettled={settled}
              onGone={goneWithMessage}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function Entry({
  entry,
  isNew,
  onSettled,
  onGone,
}: {
  entry: EntryView;
  isNew: boolean;
  onSettled: (message: string) => void;
  onGone: (message: string, hadFocus: boolean) => void;
}) {
  const { hold, release, isCurrent } = useListBoard();
  const { row, message: changedMessage } = useMessageOutlivesRow(onGone);
  const nameId = useId();
  const confirmId = useId();
  const progressId = useId();
  const [, startTransition] = useTransition();
  const [busy, setBusy] = useState<ChangeKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const inFlight = useRef(false);
  const [left, setLeft] = useState(false);
  const removeRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  usePauseAutoRefresh((busy !== null || confirming) && !left);

  // Normally the entry is gone after a settled change. If newer data still
  // contains it (changed again elsewhere), it must not stay blocked.
  useEffect(() => {
    if (!left) return;
    inFlight.current = false;
    setLeft(false);
    setBusy(null);
    setConfirming(false);
    // Only new data from the server counts, not `left` itself.
  }, [entry]);

  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      removeRef.current?.focus();
    }
  }, [confirming]);

  function showError(message: string | null, outlivesRow = false) {
    setError(message);
    changedMessage.current = outlivesRow ? message : null;
  }

  function run(kind: ChangeKind) {
    // Guard against double activation before the next render.
    if (inFlight.current) return;
    inFlight.current = true;
    hold(entry.id, "open");
    setBusy(kind);
    showError(null);
    startTransition(async () => {
      let outcome: ChangeOutcome | "network";
      try {
        outcome =
          kind === "bought"
            ? await markBoughtAction(entry.id, entry.revision)
            : await removeEntryAction(entry.id, entry.revision);
      } catch {
        outcome = "network";
      }
      const message = changeMessage(kind, outcome, entry.name);
      if (settles(outcome)) {
        // Confirmed by the server; the refreshed list drops this entry.
        setLeft(true);
        release(entry.id);
        onSettled(message);
        return;
      }
      inFlight.current = false;
      setBusy(null);
      showError(message, outcome === "changed");
      if (outcome === "changed" && kind === "remove") {
        // The question was about the old state; ask again for the new one.
        restoreFocus.current = true;
        setConfirming(false);
      }
      // After any other failed removal the question stays open.
      if (outcome === "changed" || kind === "bought") release(entry.id);
    });
  }

  function cancel() {
    showError(null);
    setConfirming(false);
    release(entry.id);
    if (isCurrent(entry.id, "open")) restoreFocus.current = true;
    else onSettled(goneMessage(entry.name));
  }

  function onConfirmKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && busy === null) {
      event.preventDefault();
      cancel();
    }
  }

  const isBusy = busy !== null;
  const hasMeta = entry.category !== undefined || entry.dmUrl !== undefined;

  return (
    <li
      ref={row}
      className="entry"
      aria-labelledby={nameId}
      aria-busy={isBusy || undefined}
      data-busy={busy ?? undefined}
      data-confirming={confirming || undefined}
      data-new={isNew || undefined}
    >
      <div className="entry-row">
        <label className="entry-check">
          <input
            type="checkbox"
            className="check"
            aria-label={`${entry.name}, ${packs(entry.quantity)}, gekauft`}
            // Never shown as ticked: a confirmed purchase removes the row.
            checked={false}
            aria-disabled={isBusy || confirming || undefined}
            aria-describedby={progressId}
            onChange={() => {
              if (isBusy || confirming) return;
              run("bought");
            }}
          />
          <span className="entry-text">
            <span className="entry-qty">{quantityPrefix(entry.quantity)}</span>{" "}
            <span className="entry-name" id={nameId}>
              {entry.name}
            </span>
          </span>
        </label>
        <button
          ref={removeRef}
          type="button"
          className="icon-button entry-remove"
          aria-label={`${entry.name} entfernen`}
          aria-disabled={isBusy || confirming || undefined}
          onClick={() => {
            if (isBusy || confirming) return;
            showError(null);
            hold(entry.id, "open");
            setConfirming(true);
          }}
        >
          <TrashIcon />
        </button>
      </div>

      {hasMeta && (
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

      <p className="entry-progress" id={progressId} aria-live="polite">
        {busy === "bought" && "Wird als gekauft gespeichert …"}
        {busy === "remove" && "Wird entfernt …"}
      </p>

      {confirming && (
        <div
          className="confirm"
          role="group"
          aria-labelledby={confirmId}
          onKeyDown={onConfirmKeyDown}
        >
          <p id={confirmId} className="confirm-text">
            {entry.name} wirklich entfernen?
          </p>
          <div className="confirm-actions">
            <button
              type="button"
              className="button button-danger"
              aria-label={`Entfernen von ${entry.name} bestätigen`}
              aria-disabled={isBusy || undefined}
              onClick={() => run("remove")}
            >
              Entfernen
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
      )}

      {error !== null && (
        <p className="entry-error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}
