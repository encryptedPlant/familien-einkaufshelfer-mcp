// Saved favourites, read-only (SPEC AC-U4): compact and collapsed by default,
// so the open list stays the main content. Aliases appear as quiet chips.

import type { FavoriteView } from "../../src/web/shopping";
import { ChevronIcon } from "./icons";

export function Favorites({
  favorites,
}: {
  favorites: readonly FavoriteView[];
}) {
  return (
    <section className="fold" aria-labelledby="fav-heading">
      <details>
        <summary>
          <h2 id="fav-heading">Favoriten</h2>
          <span className="fold-count">{favorites.length}</span>
          <ChevronIcon />
        </summary>
        <div className="fold-body">
          {favorites.length === 0 ? (
            <p className="fold-empty">Noch keine Favoriten gespeichert.</p>
          ) : (
            <>
              <p className="fold-hint">
                Claude findet sie über Namen oder Stichwort.
              </p>
              <ul className="favorites">
                {favorites.map((favorite) => (
                  <li key={favorite.id} className="favorite">
                    <p className="favorite-line">
                      <span className="favorite-name">{favorite.name}</span>
                      <span className="favorite-category">
                        <span className="visually-hidden">Kategorie: </span>
                        {favorite.category}
                      </span>
                    </p>
                    {favorite.aliases.length > 0 && (
                      <p className="chips">
                        <span className="visually-hidden">Stichworte: </span>
                        {favorite.aliases.map((alias) => (
                          <span key={alias} className="chip">
                            {alias}
                          </span>
                        ))}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </details>
    </section>
  );
}
