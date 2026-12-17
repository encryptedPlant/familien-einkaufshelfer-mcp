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
  // The one explanation left on the page: quantities are sales packs.
  await expect(page.locator("header.page-head")).toContainText(
    "Verkaufspackungen",
  );
  // Done items and favourites are collapsed and open on demand.
  for (const [name, text] of [
    ["Erledigt", "In den letzten 24 Stunden wurde nichts abgehakt."],
    ["Favoriten", "Noch keine Favoriten gespeichert."],
  ] as const) {
    const section = page.getByRole("region", { name });
    await expect(section.getByText(text)).toBeHidden();
    await section.locator("summary").click();
    await expect(section.getByText(text)).toBeVisible();
  }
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
  await expect(entry).toContainText("12×");
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  // The label around the checkbox is the tick area.
  await expect(
    entry.getByRole("checkbox", { name: `${long}, 12 Packungen, gekauft` }),
  ).toBeVisible();
  for (const target of [
    entry.locator("label"),
    entry.getByRole("button", { name: `${long} entfernen` }),
  ]) {
    const box = await target.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
  }
});
