import { rm, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { e2eStorePath } from "./support/env";
import { prepareStore } from "./support/store";

const EMPTY = {
  version: 1,
  favorites: [],
  list: [],
  processedRequests: [],
} as const;

test("start page shows the shopping list and the favourites as separate areas", async ({
  page,
}) => {
  await prepareStore(EMPTY);
  await page.goto("/");
  await expect(page).toHaveTitle(
    "Unsere Einkaufsliste – Familien-Einkaufshelfer",
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Unsere Einkaufsliste" }),
  ).toBeVisible();
  const list = page.getByRole("region", { name: "Noch zu kaufen" });
  await expect(list).toContainText("Die Einkaufsliste ist leer.");
  await expect(list).toContainText("Verkaufspackungen");
  await expect(
    page.getByRole("region", { name: "Gespeicherte Favoriten" }),
  ).toContainText("Noch keine Favoriten gespeichert.");
});

test("a missing store file reads as 'nothing saved yet', not as an error", async ({
  page,
}) => {
  await rm(e2eStorePath(), { force: true });
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "Noch zu kaufen" }),
  ).toContainText("Es ist noch keine Einkaufsliste gespeichert.");
  await expect(
    page.getByRole("alert", { name: /konnte nicht geladen werden/ }),
  ).toHaveCount(0);
});

test("a corrupt store is shown as a load error, never as an empty list, without paths or content", async ({
  page,
}) => {
  const secret = "VERTRAULICH-e2e";
  // Invalid content cannot be written through the Store (it refuses it), so
  // this test fixture writes the temp file directly.
  await writeFile(e2eStorePath(), `{ "version": 1, "favorites": "${secret}" }`);
  await page.goto("/");
  // (Next.js adds its own empty route announcer with role alert.)
  const alert = page.getByRole("alert", {
    name: "Die Einkaufsliste konnte nicht geladen werden",
  });
  await expect(alert).toContainText(
    "Die Einkaufsliste konnte nicht geladen werden",
  );
  await expect(alert).toContainText("Die gespeicherten Daten sind beschädigt.");
  await expect(alert.getByRole("link", { name: "Erneut laden" })).toBeVisible();
  await expect(page.getByText("Die Einkaufsliste ist leer.")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Noch zu kaufen" }),
  ).toHaveCount(0);
  const text = await page.locator("body").innerText();
  expect(text).not.toContain(secret);
  expect(text).not.toContain("store.json");
  expect(text).not.toMatch(/[A-Za-z]:\|\/tmp\/|\/Users\//);
});

test("narrow phone width: long names wrap, no horizontal scrolling, buttons stay large", async ({
  page,
}) => {
  const long =
    "Extra sanfte Feuchttücher für empfindliche Babyhaut mit Kamille und Aloe Vera, unparfümiert, Vorratspackung";
  await prepareStore({
    ...EMPTY,
    list: [
      {
        id: "e0000000-0000-4000-8000-000000000021",
        product: {
          name: long,
          category: "Feuchttücher",
          dmArticleNumber: "800021",
        },
        quantity: 12,
        status: "open",
        addedAt: "2026-02-01T10:00:00.000Z",
      },
    ],
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  const entry = page.getByRole("listitem", { name: long });
  await expect(entry).toContainText("12 Packungen");
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  for (const name of [`${long} als gekauft markieren`, `${long} entfernen`]) {
    const box = await entry.getByRole("button", { name }).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
  }
});
