"use client";

// The one status line of the open list. "Erledigt" uses it as well: a
// reopened entry appears in the open list, so its message belongs there.

import { createContext, type ReactNode, useContext, useState } from "react";

type ListStatus = {
  readonly status: string;
  readonly setStatus: (message: string) => void;
};

const ListStatusContext = createContext<ListStatus>({
  status: "",
  setStatus: () => {},
});

export function ListStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState("");
  return (
    <ListStatusContext value={{ status, setStatus }}>
      {children}
    </ListStatusContext>
  );
}

export function useListStatus(): ListStatus {
  return useContext(ListStatusContext);
}
