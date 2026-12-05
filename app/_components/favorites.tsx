// Saved favourites, read-only (SPEC AC-U4).

import type { FavoriteView } from "../../src/web/shopping";

export function Favorites({
  favorites,
}: {
  favorites: readonly FavoriteView[];
}) {
  return (
    <section className="panel panel-favorites" aria-labelledby="fav-heading">
      <div className="panel-head">
        <h2 id="fav-heading">Gespeicherte Favoriten</h2>
        <span className="count">{favorites.length}</span>
      </div>
      <p className="hint">
        Produkte, die Claude über ihren Namen oder ein Stichwort wiederfindet.
      </p>
      {favorites.length === 0 ? (
        <div className="empty">
          <p>Noch keine Favoriten gespeichert.</p>
        </div>
      ) : (
        <ul className="favorites">
          {favorites.map((favorite) => (
            <li key={favorite.id} className="favorite">
              <p className="favorite-name">{favorite.name}</p>
              <p className="favorite-meta">
                <span className="visually-hidden">Kategorie: </span>
                {favorite.category}
              </p>
              {favorite.aliases.length > 0 && (
                <p className="favorite-aliases">
                  <span className="label">Stichworte:</span>{" "}
                  {favorite.aliases.join(" · ")}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
