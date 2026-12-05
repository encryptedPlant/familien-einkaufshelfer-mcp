// The shopping page. Reads the shared store on every request (no static
// prerendering, no data cache) and runs in the Node.js runtime, which the
// Server Actions in ./actions.ts use as well.

import { connection } from "next/server";
import { loadShoppingData } from "../src/web/shopping";
import { uiStore } from "../src/web/store";
import { Favorites } from "./_components/favorites";
import { LoadError } from "./_components/load-error";
import { ShoppingList } from "./_components/shopping-list";

export const runtime = "nodejs";

export default async function ShoppingPage() {
  // Render at request time only; the build never reads the store.
  await connection();
  const resolved = uiStore();
  const data = await loadShoppingData(resolved.ok ? resolved.store : undefined);

  return (
    <main className="page">
      <header className="page-head">
        <p className="eyebrow">Familien-Einkaufshelfer</p>
        <h1>Unsere Einkaufsliste</h1>
      </header>
      {data.status === "error" ? (
        <LoadError reason={data.reason} />
      ) : (
        <div className="layout">
          <ShoppingList entries={data.entries} missing={data.missing} />
          <Favorites favorites={data.favorites} />
        </div>
      )}
    </main>
  );
}
