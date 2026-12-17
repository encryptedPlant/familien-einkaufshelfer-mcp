"use client";

// "Erledigt": purchases of the last 24 hours (SPEC §6.7), collapsed by
// default. Each can be put back on the list; this is refused without a write
// if the same product is already open as another entry.

import { useEffect, useId, useRef, useState, useTransition } from "react";
import {
  type ChangeOutcome,
  changeMessage,
  packs,
  quantityPrefix,
  settles,
} from "../../src/web/messages";
import type { DoneView } from "../../src/web/shopping";
import { reopenEntryAction } from "../actions";
import { usePauseAutoRefresh } from "./auto-refresh";
import { ChevronIcon } from "./icons";
import { useListBoard, useMessageOutlivesRow } from "./list-board";
import { useListStatus } from "./list-status";
import { LIST_HEADING_ID } from "./shopping-list";

export function DoneList() {
  const { done } = useListBoard();
  const { setStatus } = useListStatus();

  function settled(message: string) {
    setStatus(message);
    // The entry moves to the open list; follow it there.
    document.getElementById(LIST_HEADING_ID)?.focus();
  }

  function goneWithMessage(message: string, hadFocus: boolean) {
    setStatus(message);
    if (hadFocus) document.getElementById(LIST_HEADING_ID)?.focus();
  }

  return (
    <section className="fold" aria-labelledby="done-heading">
      <details>
        <summary>
          <h2 id="done-heading">Erledigt</h2>
          <span className="fold-count">
            {done.length === 0
              ? "nichts in 24 Std."
              : `${done.length} in 24 Std.`}
          </span>
          <ChevronIcon />
        </summary>
        <div className="fold-body">
          {done.length === 0 ? (
            <p className="fold-empty">
              In den letzten 24 Stunden wurde nichts abgehakt.
            </p>
          ) : (
            <ul className="done-entries">
              {done.map((entry) => (
                <DoneEntry
                  key={entry.id}
                  entry={entry}
                  onSettled={settled}
                  onGone={goneWithMessage}
                />
              ))}
            </ul>
          )}
        </div>
      </details>
    </section>
  );
}

function DoneEntry({
  entry,
  onSettled,
  onGone,
}: {
  entry: DoneView;
  onSettled: (message: string) => void;
  onGone: (message: string, hadFocus: boolean) => void;
}) {
  const { hold, release } = useListBoard();
  const { row, message: changedMessage } = useMessageOutlivesRow(onGone);
  const nameId = useId();
  const [, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [left, setLeft] = useState(false);
  usePauseAutoRefresh(busy && !left);

  // Normally the entry is gone after a settled change. If newer data still
  // contains it (changed again elsewhere), it must not stay blocked.
  useEffect(() => {
    if (!left) return;
    inFlight.current = false;
    setLeft(false);
    setBusy(false);
    // Only new data from the server counts, not `left` itself.
  }, [entry]);

  function reopen() {
    if (inFlight.current) return;
    inFlight.current = true;
    hold(entry.id, "done");
    setBusy(true);
    setError(null);
    changedMessage.current = null;
    startTransition(async () => {
      let outcome: ChangeOutcome | "network";
      try {
        outcome = await reopenEntryAction(entry.id, entry.revision);
      } catch {
        outcome = "network";
      }
      const message = changeMessage("reopen", outcome, entry.name);
      release(entry.id);
      if (settles(outcome)) {
        setLeft(true);
        onSettled(message);
        return;
      }
      inFlight.current = false;
      setBusy(false);
      setError(message);
      changedMessage.current = outcome === "changed" ? message : null;
    });
  }

  return (
    <li
      ref={row}
      className="done-entry"
      aria-labelledby={nameId}
      aria-busy={busy || undefined}
    >
      <div className="done-row">
        <p className="done-text">
          <span className="done-name">
            <span aria-hidden="true">{quantityPrefix(entry.quantity)} </span>
            <span id={nameId}>{entry.name}</span>
            <span className="visually-hidden">, {packs(entry.quantity)}</span>
          </span>
          <span className="done-time">
            <span className="visually-hidden">gekauft </span>
            {entry.boughtLabel}
          </span>
        </p>
        <button
          type="button"
          className="button button-quiet button-small"
          aria-label={`${entry.name} wieder auf die Liste setzen`}
          aria-disabled={busy || undefined}
          onClick={reopen}
        >
          {busy ? "Wird gespeichert …" : "Wieder auf die Liste"}
        </button>
      </div>
      {error !== null && (
        <p className="entry-error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}
