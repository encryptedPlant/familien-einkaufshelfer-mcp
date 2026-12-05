// Shown instead of the list when the store cannot be read. It must never look
// like an empty list, and it names no paths or technical details (those are
// in the server log).

import type { ShoppingData } from "../../src/web/shopping";

type Reason = Extract<ShoppingData, { status: "error" }>["reason"];

const TEXT: Record<Reason, { title: string; body: string }> = {
  unavailable: {
    title: "Der Speicher ist gerade nicht erreichbar.",
    body: "Ob etwas auf der Liste steht, lässt sich deshalb gerade nicht sagen. Bitte lade die Seite in einem Moment neu.",
  },
  corrupt: {
    title: "Die gespeicherten Daten sind beschädigt.",
    body: "Die Speicherdatei hat einen ungültigen Inhalt. Sie wird deshalb weder angezeigt noch verändert. Hinweise stehen im Protokoll des Servers.",
  },
  setup: {
    title: "Der Speicher ist nicht eingerichtet.",
    body: "Die Oberfläche muss im Projektordner gestartet werden (npm run start). Hinweise stehen im Protokoll des Servers.",
  },
};

export function LoadError({ reason }: { reason: Reason }) {
  const text = TEXT[reason];
  return (
    <section
      className="panel panel-error"
      role="alert"
      aria-labelledby="err-heading"
    >
      <h2 id="err-heading">Die Einkaufsliste konnte nicht geladen werden</h2>
      <p className="error-title">{text.title}</p>
      <p>{text.body}</p>
      <p>
        <a className="button button-primary" href="/">
          Erneut laden
        </a>
      </p>
    </section>
  );
}
