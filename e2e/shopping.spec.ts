import { expect, type Page, test } from "@playwright/test";
import {
  markEntryBoughtInStore,
  removeEntryFromStore,
} from "../src/store/operations";
import { e2eStorePath } from "./support/env";
import {
  baseStore,
  FAVORITES,
  SOAP_ENTRY,
  WIPES_ENTRY,
} from "./support/fixtures";
import { connectMcp } from "./support/mcp";
import { e2eStore, prepareStore, readStore } from "./support/store";

const openList = (page: Page) =>
  page.getByRole("region", { name: "Noch zu kaufen" }).getByRole("list");

const section = (page: Page, name: "Erledigt" | "Favoriten") =>
  page.getByRole("region", { name });

/** Opens a collapsed section ("Erledigt", "Favoriten"). */
const unfold = (page: Page, name: "Erledigt" | "Favoriten") =>
  section(page, name).locator("summary").click();

test("A: an item added through the MCP server appears after reload and can be marked as bought", async ({
  page,
}) => {
  await prepareStore(baseStore());
  const storePath = e2eStorePath();
  const product = "Handseife Lavendel (Testprodukt)";

  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Unsere Einkaufsliste" }),
  ).toBeVisible();
  await expect(openList(page).getByRole("listitem")).toHaveCount(2);
  await expect(page.getByText(product)).toHaveCount(0);

  // External change through the real MCP server process, same store path.
  const mcp = await connectMcp(storePath);
  try {
    const added = await mcp.call("add_to_shopping_list", {
      requestId: "req-e2e-handseife",
      items: [
        {
          product: {
            name: product,
            category: "Körperpflege",
            dmArticleNumber: "800010",
          },
          quantity: 3,
        },
      ],
    });
    expect(added.isError).toBe(false);
    expect(added.body.entries[0]).toMatchObject({
      name: product,
      quantity: 3,
      action: "created",
    });
    await expect.poll(() => mcp.stderr()).toContain(`store: ${storePath}`);
  } finally {
    await mcp.close();
  }

  await page.reload();
  const entry = openList(page).getByRole("listitem", { name: product });
  await expect(entry).toBeVisible();
  await expect(entry).toContainText("3×");
  await expect(entry).toContainText("Körperpflege");
  await expect(openList(page).getByRole("listitem")).toHaveCount(3);

  await entry
    .getByRole("checkbox", { name: `${product}, 3 Packungen, gekauft` })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: product }),
  ).toHaveText(`„${product}“ ist als gekauft markiert.`);
  await expect(entry).toHaveCount(0);
  await expect(openList(page).getByRole("listitem")).toHaveCount(2);

  // Kept in the store as bought, with boughtAt; nothing else changed.
  const saved = await readStore();
  const stored = saved.list.filter((e) => e.product.name === product);
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ status: "bought", quantity: 3 });
  expect(Date.parse(stored[0]!.boughtAt ?? "")).not.toBeNaN();
  expect(saved.list.filter((e) => e.status === "open")).toHaveLength(2);
  expect(saved.favorites).toEqual(FAVORITES);

  // Not on the open list any more, also after a reload; listed as done.
  await page.reload();
  await expect(openList(page).getByText(product)).toHaveCount(0);
  await unfold(page, "Erledigt");
  await expect(
    section(page, "Erledigt").getByRole("listitem", { name: product }),
  ).toContainText("gekauft heute");
});

test("B: removing needs an inline confirmation; cancel keeps the entry, confirm deletes only it", async ({
  page,
}) => {
  const initial = baseStore();
  await prepareStore(initial);
  const name = "Feuchttücher sensitiv";

  await page.goto("/");
  const entry = openList(page).getByRole("listitem", { name });
  await expect(entry).toContainText("2×");
  await expect(
    entry.getByRole("checkbox", { name: `${name}, 2 Packungen, gekauft` }),
  ).toBeVisible();
  await expect(
    entry.getByRole("link", { name: /Produktseite bei dm/ }),
  ).toHaveAttribute(
    "href",
    "https://www.dm.de/beispiel-feuchttuecher-sensitiv-p800001.html",
  );

  // Open with the keyboard and cancel with Escape: the entry stays.
  const removeButton = entry.getByRole("button", { name: `${name} entfernen` });
  await removeButton.focus();
  await page.keyboard.press("Enter");
  const cancel = entry.getByRole("button", {
    name: `Entfernen von ${name} abbrechen`,
  });
  await expect(cancel).toBeFocused();
  await expect(entry.getByRole("group")).toContainText("wirklich entfernen?");
  await page.keyboard.press("Escape");
  await expect(entry.getByRole("group")).toHaveCount(0);
  await expect(removeButton).toBeFocused();

  // Open again and cancel with the button.
  await removeButton.click();
  await cancel.click();
  await expect(entry).toBeVisible();
  expect(await readStore()).toEqual(initial);

  // Open again and confirm.
  await removeButton.click();
  await entry
    .getByRole("button", { name: `Entfernen von ${name} bestätigen` })
    .click();
  await expect(page.getByRole("status").filter({ hasText: name })).toHaveText(
    `„${name}“ wurde von der Liste entfernt.`,
  );
  await expect(entry).toHaveCount(0);

  await page.reload();
  await expect(openList(page).getByRole("listitem", { name })).toHaveCount(0);
  await expect(
    openList(page).getByRole("listitem", { name: "Spülmittel Zitrone" }),
  ).toBeVisible();
  // The favourite of the same name is still listed.
  await unfold(page, "Favoriten");
  await expect(
    section(page, "Favoriten").getByText(name, { exact: true }),
  ).toBeVisible();

  // Only this entry is gone; other entries, favourites and processed
  // requests are unchanged.
  expect(await readStore()).toEqual({
    ...initial,
    list: initial.list.filter((e) => e.id !== WIPES_ENTRY),
  });
});

test("AC-U6: an entry removed in the meantime is not reported as bought; nothing changes", async ({
  page,
}) => {
  await prepareStore(baseStore());
  const name = "Feuchttücher sensitiv";
  await page.goto("/");
  const entry = openList(page).getByRole("listitem", { name });
  await expect(entry).toBeVisible();

  // Another process removes the entry after the page was loaded.
  expect((await removeEntryFromStore(e2eStore(), WIPES_ENTRY, 0)).ok).toBe(
    true,
  );
  const afterBackground = await readStore();

  await entry
    .getByRole("checkbox", { name: `${name}, 2 Packungen, gekauft` })
    .click();
  const status = page.getByRole("status").filter({ hasText: name });
  await expect(status).toContainText("stand nicht mehr auf der Liste");
  await expect(status).toContainText("nichts geändert");
  await expect(status).not.toContainText("ist als gekauft markiert");
  await expect(entry).toHaveCount(0);
  await expect(openList(page).getByRole("listitem")).toHaveCount(1);
  expect(await readStore()).toEqual(afterBackground);
});

test("AC-U6: an entry bought in the meantime is not removed and stays stored as bought", async ({
  page,
}) => {
  await prepareStore(baseStore());
  const name = "Spülmittel Zitrone";
  await page.goto("/");
  const entry = openList(page).getByRole("listitem", { name });
  await entry.getByRole("button", { name: `${name} entfernen` }).click();

  // Another process marks it as bought while the confirmation is open.
  const boughtAt = "2026-02-02T09:30:00.000Z";
  expect(
    (await markEntryBoughtInStore(e2eStore(), SOAP_ENTRY, 0, boughtAt)).ok,
  ).toBe(true);
  const afterBackground = await readStore();

  await entry
    .getByRole("button", { name: `Entfernen von ${name} bestätigen` })
    .click();
  const status = page.getByRole("status").filter({ hasText: name });
  await expect(status).toContainText(
    "inzwischen als gekauft markiert und deshalb nicht entfernt",
  );
  await expect(status).not.toContainText("wurde von der Liste entfernt");
  await expect(entry).toHaveCount(0);

  const saved = await readStore();
  expect(saved).toEqual(afterBackground);
  expect(saved.list.find((e) => e.id === SOAP_ENTRY)).toMatchObject({
    status: "bought",
    boughtAt,
  });
  expect(saved.favorites).toEqual(FAVORITES);
});
