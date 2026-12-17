"use client";

// The rows of the open list and of "Erledigt" (SPEC §6.7, AC-U17). A refresh
// that was already running can deliver new data while the user works on an
// entry. Entries on hold stay as they were shown until they are released;
// all others are updated. Both sections share this state, so an entry held
// in one of them is never shown in the other at the same time.

import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type HeldEntries,
  type Section,
  withHeldEntries,
} from "../../src/web/held-entries";
import type { DoneView, EntryView } from "../../src/web/shopping";

type Board = {
  readonly open: readonly EntryView[];
  readonly done: readonly DoneView[];
  /** Keeps the entry in place, from the click on, before any new data. */
  readonly hold: (id: string, section: Section) => void;
  readonly release: (id: string) => void;
  /** Whether the latest data still lists the entry in this section. */
  readonly isCurrent: (id: string, section: Section) => boolean;
};

const BoardContext = createContext<Board | null>(null);

export function ListBoardProvider({
  entries,
  done,
  children,
}: {
  entries: readonly EntryView[];
  done: readonly DoneView[];
  children: ReactNode;
}) {
  const [held, setHeld] = useState<HeldEntries>(new Map());
  const [shown, setShown] = useState({
    from: { entries, done, held },
    open: entries,
    done,
  });

  // Derived from the rows shown before, so it is adjusted while rendering
  // whenever the page data or the held entries change.
  let current = shown;
  if (
    shown.from.entries !== entries ||
    shown.from.done !== done ||
    shown.from.held !== held
  ) {
    current = {
      from: { entries, done, held },
      open: withHeldEntries("open", shown.open, entries, held),
      done: withHeldEntries("done", shown.done, done, held),
    };
    setShown(current);
  }

  const board: Board = {
    open: current.open,
    done: current.done,
    hold: (id, section) =>
      setHeld((before) => new Map(before).set(id, section)),
    release: (id) =>
      setHeld((before) => {
        const next = new Map(before);
        next.delete(id);
        return next;
      }),
    isCurrent: (id, section) =>
      (section === "open" ? entries : done).some((entry) => entry.id === id),
  };
  return <BoardContext value={board}>{children}</BoardContext>;
}

export function useListBoard(): Board {
  const board = useContext(BoardContext);
  if (board === null) throw new Error("ListBoardProvider is missing");
  return board;
}

/**
 * For a message that must not get lost with its row (SPEC AC-U16): while
 * `message.current` is set and the row leaves its section, `onGone` gets the
 * message and whether the focus was in the row.
 */
export function useMessageOutlivesRow(
  onGone: (message: string, hadFocus: boolean) => void,
) {
  const row = useRef<HTMLLIElement>(null);
  const message = useRef<string | null>(null);
  const latest = useRef(onGone);
  useLayoutEffect(() => {
    latest.current = onGone;
  });
  useLayoutEffect(() => {
    const element = row.current;
    return () => {
      if (message.current === null) return;
      const hadFocus = element?.contains(document.activeElement) ?? false;
      latest.current(message.current, hadFocus);
    };
  }, []);
  return { row, message };
}
