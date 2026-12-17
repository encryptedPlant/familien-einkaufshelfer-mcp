// "Erledigt" with reopening, and the automatic refresh (SPEC §6.7,
// AC-U11–U15), against the production build. The browser clock is controlled
// where the 10-second interval matters, so no test waits for it.

import { expect, type Page, test } from "@playwright/test";
import type { StoreFile } from "../src/core/types";
import { e2eStorePath } from "./support/env";
import { baseStore, BOUGHT_ENTRY, SOAP_ENTRY } from "./support/fixtures";
import { connectMcp } from "./support/mcp";
import { prepareStore, readStore } from "./support/store";

const FLOSS = "Zahnseide mint";
const NEW_PRODUCT = "Handseife Lavendel (Testprodukt)";

const openItem = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Noch zu kaufen" })
    .getByRole("listitem", { name });
const done = (page: Page) => page.getByRole("region", { name: "Erledigt" });

/** The base store with the bought entry bought `ms` milliseconds ago. */
function storeWithPurchase(ms: number): StoreFile {
  const base = baseStore();
  const boughtAt = new Date(Date.now() - ms).toISOString();
  return {
    ...base,
    list: base.list.map((e) =>
      e.id === BOUGHT_ENTRY ? { ...e, boughtAt } : e,
    ),
  };
}

async function addViaMcp(name: string, dmArticleNumber: string) {
  const mcp = await connectMcp(e2eStorePath());
  try {
    const added = await mcp.call("add_to_shopping_list", {
      requestId: `req-e2e-${dmArticleNumber}`,
      items: [{ product: { name, dmArticleNumber }, quantity: 2 }],
    });
    expect(added.isError).toBe(false);
  } finally {
    await mcp.close();
  }
}

/** Counts the page's own data requests (router.refresh), not the first load. */
function countRefreshes(page: Page): () => number {
  let count = 0;
  page.on("request", (request) => {
    if (request.method() === "GET" && request.headers()["rsc"] !== undefined)
      count += 1;
  });
  return () => count;
}

test("AC-U11: a recent purchase can be put back on the list with the keyboard", async ({
  page,
}) => {
  const initial = storeWithPurchase(60 * 60 * 1000);
  await prepareStore(initial);
  await page.goto("/");
  await expect(openItem(page, FLOSS)).toHaveCount(0);

  // Collapsed by default.
  const reopen = done(page).getByRole("button", {
    name: `${FLOSS} wieder auf die Liste setzen`,
  });
  await expect(reopen).toBeHidden();
  await done(page).locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(reopen).toBeVisible();
  await reopen.focus();
  await page.keyboard.press("Enter");

  await expect(openItem(page, FLOSS)).toBeVisible();
  // The message and the focus are at the open list, where the entry is now.
  const list = page.getByRole("region", { name: "Noch zu kaufen" });
  await expect(list.getByRole("status")).toHaveText(
    `„${FLOSS}“ steht wieder auf der Liste.`,
  );
  await expect(list.getByRole("heading")).toBeFocused();
  await expect(done(page).getByRole("listitem")).toHaveCount(0);

  // Only status, boughtAt and the revision (SPEC A13) changed.
  expect(await readStore()).toEqual({
    ...initial,
    list: initial.list.map((e) => {
      if (e.id !== BOUGHT_ENTRY) return e;
      const { boughtAt: _boughtAt, ...rest } = e;
      return { ...rest, status: "open", revision: 1 };
    }),
  });
});

test("AC-U14: purchases older than 24 hours are not shown but stay stored", async ({
  page,
}) => {
  const initial = storeWithPurchase(25 * 60 * 60 * 1000);
  await prepareStore(initial);
  await page.goto("/");
  await done(page).locator("summary").click();
  await expect(done(page)).toContainText(
    "In den letzten 24 Stunden wurde nichts abgehakt.",
  );
  await expect(page.getByText(FLOSS)).toHaveCount(0);
  expect(await readStore()).toEqual(initial);
});

test("AC-U13: reopening is refused if the same product is already open; nothing is written", async ({
  page,
}) => {
  const base = storeWithPurchase(60 * 60 * 1000);
  const initial: StoreFile = {
    ...base,
    list: [
      ...base.list,
      {
        id: "e0000000-0000-4000-8000-000000000004",
        product: { name: "Zahnseide (neu)", dmArticleNumber: "800007" },
        quantity: 1,
        status: "open",
        addedAt: "2026-02-01T11:00:00.000Z",
      },
    ],
  };
  await prepareStore(initial);
  await page.goto("/");
  await done(page).locator("summary").click();
  const entry = done(page).getByRole("listitem", { name: FLOSS });
  await entry.getByRole("button", { name: /wieder auf die Liste/ }).click();
  await expect(entry.getByRole("alert")).toContainText(
    "steht bereits als offener Eintrag auf der Liste",
  );
  await expect(entry.getByRole("alert")).toContainText("nichts geändert");
  await expect(entry.getByRole("button")).toBeEnabled();
  expect(await readStore()).toEqual(initial);
});

test("AC-U15: an item added through the MCP server appears without a reload and is highlighted briefly", async ({
  page,
}) => {
  await prepareStore(baseStore());
  await page.clock.install();
  await page.goto("/");
  await expect(openItem(page, "Spülmittel Zitrone")).toBeVisible();
  await expect(page.locator(".entry[data-new]")).toHaveCount(0);
  await page.evaluate(() => {
    (window as { notReloaded?: boolean }).notReloaded = true;
  });
  const summary = done(page).locator("summary");
  await summary.focus();

  await addViaMcp(NEW_PRODUCT, "800010");
  await expect(openItem(page, NEW_PRODUCT)).toHaveCount(0);
  await page.clock.runFor(10_000);

  await expect(openItem(page, NEW_PRODUCT)).toBeVisible();
  await expect(page.locator(".entry[data-new]")).toHaveCount(1);
  await expect(openItem(page, NEW_PRODUCT)).toHaveAttribute("data-new");
  // The focus stays where it was, and the page was not loaded again.
  await expect(summary).toBeFocused();
  expect(
    await page.evaluate(
      () => (window as { notReloaded?: boolean }).notReloaded,
    ),
  ).toBe(true);
  await page.clock.runFor(5_000);
  await expect(page.locator(".entry[data-new]")).toHaveCount(0);
});

test("AC-U15: returning to the window refreshes at once, and only once", async ({
  page,
}) => {
  await prepareStore(baseStore());
  await page.goto("/");
  await expect(openItem(page, "Spülmittel Zitrone")).toBeVisible();
  const refreshes = countRefreshes(page);
  await addViaMcp(NEW_PRODUCT, "800010");
  const before = refreshes();
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  await expect(openItem(page, NEW_PRODUCT)).toBeVisible();
  expect(refreshes() - before).toBe(1);
});

test("AC-U15: an open confirmation pauses the refresh and is kept; afterwards it resumes", async ({
  page,
}) => {
  await prepareStore(baseStore());
  await page.clock.install();
  await page.goto("/");
  const name = "Spülmittel Zitrone";
  const entry = openItem(page, name);
  await entry.getByRole("button", { name: `${name} entfernen` }).click();
  const cancel = entry.getByRole("button", {
    name: `Entfernen von ${name} abbrechen`,
  });
  await expect(cancel).toBeFocused();

  const refreshes = countRefreshes(page);
  await addViaMcp(NEW_PRODUCT, "800010");
  await page.clock.runFor(25_000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(entry.getByRole("group")).toBeVisible();
  await expect(cancel).toBeFocused();
  expect(refreshes()).toBe(0);
  await expect(openItem(page, NEW_PRODUCT)).toHaveCount(0);

  await cancel.click();
  await page.clock.runFor(10_000);
  await expect(openItem(page, NEW_PRODUCT)).toBeVisible();
  const saved = await readStore();
  expect(saved.list.find((e) => e.id === SOAP_ENTRY)?.status).toBe("open");
});

test("no success is shown before the server has confirmed the purchase", async ({
  page,
}) => {
  await prepareStore(baseStore());
  await page.goto("/");
  const name = "Feuchttücher sensitiv";
  const entry = openItem(page, name);
  const checkbox = entry.getByRole("checkbox");

  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  // With the keyboard, like a native checkbox.
  await checkbox.focus();
  await page.keyboard.press("Space");
  await expect(entry).toContainText("Wird als gekauft gespeichert …");
  await expect(checkbox).not.toBeChecked();
  await expect(page.getByRole("status").filter({ hasText: name })).toHaveCount(
    0,
  );
  release();
  await expect(page.getByRole("status").filter({ hasText: name })).toHaveText(
    `„${name}“ ist als gekauft markiert.`,
  );
  await expect(entry).toHaveCount(0);
});

test("phone 390 × 844: the link and the remove button do not tick the entry", async ({
  page,
}) => {
  const initial = baseStore();
  await prepareStore(initial);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const name = "Feuchttücher sensitiv";
  const entry = openItem(page, name);
  const link = entry.getByRole("link", { name: /Produktseite bei dm/ });
  // Never call dm: only check that the click does not tick the entry.
  await link.evaluate((a) =>
    a.addEventListener("click", (event) => event.preventDefault()),
  );
  expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await link.click();
  await entry.getByRole("button", { name: `${name} entfernen` }).click();
  await expect(entry.getByRole("group")).toBeVisible();
  await expect(entry).not.toContainText("Wird als gekauft gespeichert");
  // Open list first, then done, then favourites.
  const tops = await Promise.all(
    ["Noch zu kaufen", "Erledigt", "Favoriten"].map(
      async (region) =>
        (await page.getByRole("region", { name: region }).boundingBox())!.y,
    ),
  );
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await readStore()).toEqual(initial);
});

test("AC-U15: an unreachable server leaves the open page as it is; the refresh resumes later", async ({
  page,
}) => {
  await prepareStore(baseStore());
  await page.clock.install();
  await page.goto("/");
  await expect(openItem(page, "Spülmittel Zitrone")).toBeVisible();

  let refused = 0;
  await page.route("**/*", (route) => {
    refused += 1;
    return route.abort("connectionrefused");
  });
  await addViaMcp(NEW_PRODUCT, "800010");
  await page.clock.runFor(10_000);
  await expect.poll(() => refused).toBeGreaterThan(0);
  await expect(openItem(page, "Spülmittel Zitrone")).toBeVisible();
  await expect(openItem(page, NEW_PRODUCT)).toHaveCount(0);

  await page.unrouteAll();
  await page.clock.runFor(10_000);
  await expect(openItem(page, NEW_PRODUCT)).toBeVisible();
});
