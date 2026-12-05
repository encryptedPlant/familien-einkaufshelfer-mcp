"use client";

// Unexpected errors while rendering the page. Shows no technical details;
// the server log has them.

export default function PageError({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <main className="page">
      <header className="page-head">
        <p className="eyebrow">Familien-Einkaufshelfer</p>
        <h1>Unsere Einkaufsliste</h1>
      </header>
      <section
        className="panel panel-error"
        role="alert"
        aria-labelledby="err-heading"
      >
        <h2 id="err-heading">
          Die Einkaufsliste konnte nicht angezeigt werden
        </h2>
        <p>
          Es ist ein unerwarteter Fehler aufgetreten. Das heißt nicht, dass die
          Liste leer ist.
        </p>
        <p>
          <button
            type="button"
            className="button button-primary"
            onClick={() => retry()}
          >
            Erneut versuchen
          </button>
        </p>
      </section>
    </main>
  );
}
