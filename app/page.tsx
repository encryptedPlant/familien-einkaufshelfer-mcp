// The shopping page. Reads the shared store on every request (no static
// prerendering, no data cache) and runs in the Node.js runtime, which the
// Server Actions in ./actions.ts use as well.

import { connection } from "next/server";
import { loadShoppingData } from "../src/web/shopping";
import { uiStore } from "../src/web/store";
import { AutoRefreshProvider } from "./_components/auto-refresh";
import { DoneList } from "./_components/done-list";
import { Favorites } from "./_components/favorites";
import { ListStatusProvider } from "./_components/list-status";
import { ListBoardProvider } from "./_components/list-board";
import { LoadError } from "./_components/load-error";
import { ShoppingList } from "./_components/shopping-list";

export const runtime = "nodejs";

export default async function ShoppingPage() {
  // Render at request time only; the build never reads the store.
  await connection();
  const resolved = uiStore();
  const data = await loadShoppingData(
    resolved.ok ? resolved.store : undefined,
    new Date().toISOString(),
  );

  return (
    <main className="page">
      <header className="page-head">
        <p className="eyebrow">Familien-Einkaufshelfer</p>
        <h1>Unsere Einkaufsliste</h1>
        <p className="page-hint">
          Mengen sind Verkaufspackungen: 2× heißt zwei Packungen.
        </p>
      </header>
      <AutoRefreshProvider>
        {data.status === "error" ? (
          <LoadError reason={data.reason} />
        ) : (
          <ListStatusProvider>
            <ListBoardProvider entries={data.entries} done={data.done}>
              <div className="layout">
                <ShoppingList missing={data.missing} />
                <div className="aside">
                  <DoneList />
                  <Favorites favorites={data.favorites} />
                </div>
              </div>
            </ListBoardProvider>
          </ListStatusProvider>
        )}
      </AutoRefreshProvider>
    </main>
  );
}
