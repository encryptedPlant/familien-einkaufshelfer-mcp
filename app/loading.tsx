export default function Loading() {
  return (
    <main className="page">
      <header className="page-head">
        <p className="eyebrow">Familien-Einkaufshelfer</p>
        <h1>Unsere Einkaufsliste</h1>
      </header>
      <p className="panel loading" role="status">
        Einkaufsliste wird geladen …
      </p>
    </main>
  );
}
