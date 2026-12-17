// Actions on an outdated view (SPEC §6.7, AC-U16) and a refresh that was
// already running when the user opened a confirmation (AC-U17). Both were
// reproduced before they were fixed.

import {
  type BrowserContext,
  expect,
  type Page,
  type Request,
  test,
} from "@playwright/test";
import type { StoreFile } from "../src/core/types";
import { baseStore, SOAP_ENTRY, WIPES_ENTRY } from "./support/fixtures";
import { e2eStore, prepareStore, readStore } from "./support/store";

const NAME = "Spülmittel Zitrone";
const CHANGED =
  "wurde inzwischen abgehakt und wieder auf die Liste gesetzt. Deine Aktion wurde nicht ausgeführt";

const openList = (page: Page) =>
  page.getByRole("region", { name: "Noch zu kaufen" });
const doneList = (page: Page) => page.getByRole("region", { name: "Erledigt" });
const openItem = (page: Page) =>
  openList(page).getByRole("listitem", { name: NAME });
const doneItem = (page: Page) =>
  doneList(page).getByRole("listitem", { name: NAME });
const tick = (page: Page) => openItem(page).getByRole("checkbox").click();
const confirmation = (page: Page) => openItem(page).getByRole("group");
const confirm = (page: Page) =>
  page.getByRole("button", { name: `Entfernen von ${NAME} bestätigen` });
const cancel = (page: Page) =>
  page.getByRole("button", { name: `Entfernen von ${NAME} abbrechen` });
const askToRemove = async (page: Page) => {
  await openItem(page)
    .getByRole("button", { name: `${NAME} entfernen` })
    .click();
  await expect(cancel(page)).toBeFocused();
};

async function openPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto("/");
  await expect(openItem(page)).toBeVisible();
  return page;
}

/** Ticks the entry off and puts it back in another tab. */
async function tickAndReopen(page: Page): Promise<void> {
  await tick(page);
  await expect(openItem(page)).toHaveCount(0);
  await doneList(page).locator("summary").click();
  await doneItem(page)
    .getByRole("button", { name: `${NAME} wieder auf die Liste setzen` })
    .click();
  await expect(openItem(page)).toBeVisible();
}

const soap = (store: StoreFile) => store.list.find((e) => e.id === SOAP_ENTRY);

/** Changes an entry as another process would; undefined removes it. */
async function changeEntry(
  id: string,
  change: (entry: StoreFile["list"][number]) => object | undefined,
): Promise<void> {
  const result = await e2eStore().update((current) => ({
    ok: true,
    value: undefined,
    next: {
      ...current,
      list: current.list.flatMap((e) => {
        if (e.id !== id) return [e];
        const next = change(e);
        return next === undefined ? [] : [next as typeof e];
      }),
    },
  }));
  expect(result.ok).toBe(true);
}

const changeSoap = (change: Parameters<typeof changeEntry>[1]) =>
  changeEntry(SOAP_ENTRY, change);

/** The held-back answer is on the page: the other entry shows its new data. */
const expectOtherEntryUpdated = (page: Page) =>
  expect(openList(page).getByText("9×")).toBeVisible();

const isRefresh = (request: Request) =>
  request.method() === "GET" && request.headers()["rsc"] !== undefined;

/**
 * Starts a refresh and holds its answer back. The answer is produced by the
 * server after `change` (plus a new quantity of another entry, as a visible
 * sign of its arrival), and delivered to the page by the returned function.
 */
async function holdRefresh(page: Page, change: () => Promise<void>) {
  let deliver = () => {};
  const held = new Promise<void>((resolve) => (deliver = resolve));
  let answered = () => {};
  const ready = new Promise<void>((resolve) => (answered = resolve));
  let delivered = () => {};
  const done = new Promise<void>((resolve) => (delivered = resolve));
  let first = true;
  await page.route("**/*", async (route) => {
    if (!first || !isRefresh(route.request())) return route.fallback();
    first = false;
    await change();
    await changeEntry(WIPES_ENTRY, (e) => ({ ...e, quantity: 9 }));
    const response = await route.fetch();
    answered();
    await held;
    await route.fulfill({ response });
    delivered();
  });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await ready;
  return async () => {
    deliver();
    await done;
  };
}

test.describe("AC-U16: the entry was ticked off and put back in another tab", () => {
  test("a removal confirmed on the old view deletes nothing; the next try works", async ({
    context,
  }) => {
    await prepareStore(baseStore());
    const a = await openPage(context);
    await askToRemove(a);
    const b = await openPage(context);
    await tickAndReopen(b);
    const before = await readStore();

    await confirm(a).click();
    await expect(openItem(a).getByRole("alert")).toContainText(CHANGED);
    expect(await readStore()).toEqual(before);
    await expect(confirmation(a)).toHaveCount(0);
    await expect(
      openItem(a).getByRole("button", { name: `${NAME} entfernen` }),
    ).toBeFocused();

    await askToRemove(a);
    await confirm(a).click();
    await expect(openList(a).getByRole("status")).toContainText(
      "wurde von der Liste entfernt",
    );
    expect(soap(await readStore())).toBeUndefined();
  });

  test("a delayed tick from the old view is not applied", async ({
    context,
  }) => {
    await prepareStore(baseStore());
    const a = await openPage(context);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await a.route("**/*", async (route) => {
      if (route.request().method() === "POST") await held;
      await route.fallback();
    });
    await tick(a);
    await expect(openItem(a)).toContainText("Wird als gekauft gespeichert");
    const b = await openPage(context);
    await tickAndReopen(b);
    const before = await readStore();

    release();
    await expect(openItem(a).getByRole("alert")).toContainText(CHANGED);
    await expect(openItem(a)).not.toContainText("Wird als gekauft gespeichert");
    expect(await readStore()).toEqual(before);

    await tick(a);
    await expect(openItem(a)).toHaveCount(0);
    expect(soap(await readStore())).toMatchObject({ status: "bought" });
  });

  test("if the entry is no longer shown after the update, the message is in the status line", async ({
    context,
  }) => {
    await prepareStore(baseStore());
    const a = await openPage(context);
    // The action is refused as stale; before its answer (with the new list)
    // reaches the page, the entry is gone. The page then gets that list.
    await changeSoap((e) => ({ ...e, revision: 1 }));
    await a.route("**/*", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      const response = await route.fetch();
      await changeSoap(() => undefined);
      await route.fulfill({ response });
    });
    await tick(a);
    await expect(openItem(a).getByRole("alert")).toContainText(CHANGED);
    await a.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(openItem(a)).toHaveCount(0);
    await expect(openList(a).getByRole("status")).toContainText(CHANGED);
  });
});

test.describe("AC-U16: reopening from an old view", () => {
  const hoursAgo = (h: number) =>
    new Date(Date.now() - h * 60 * 60 * 1000).toISOString();

  for (const { title, hours, stays } of [
    {
      title: "still under done: the message is at the entry",
      hours: 1,
      stays: true,
    },
    {
      title:
        "no longer shown after the update: the message is in the status line",
      hours: 30,
      stays: false,
    },
  ]) {
    test(title, async ({ context }) => {
      await prepareStore(baseStore());
      await changeSoap((e) => ({
        ...e,
        status: "bought",
        boughtAt: hoursAgo(2),
      }));
      const page = await context.newPage();
      await page.goto("/");
      await doneList(page).locator("summary").click();
      // Reopened and bought again elsewhere.
      await changeSoap((e) => ({
        ...e,
        revision: 1,
        boughtAt: hoursAgo(hours),
      }));
      const before = await readStore();
      await doneItem(page)
        .getByRole("button", { name: `${NAME} wieder auf die Liste setzen` })
        .click();
      const message =
        "wurde inzwischen wieder auf die Liste gesetzt und erneut abgehakt. Deine Aktion wurde nicht ausgeführt";
      const place = stays
        ? doneItem(page).getByRole("alert")
        : openList(page).getByRole("status");
      await expect(place).toContainText(message);
      await expect(doneItem(page)).toHaveCount(stays ? 1 : 0);
      await expect(openItem(page)).toHaveCount(0);
      if (!stays)
        await expect(openList(page).getByRole("heading")).toBeFocused();
      expect(await readStore()).toEqual(before);
    });
  }
});

test.describe("AC-U17: a refresh was already running when the confirmation was opened", () => {
  const remove = () => changeSoap(() => undefined);
  const buy = () =>
    changeSoap((e) => ({
      ...e,
      status: "bought",
      boughtAt: new Date().toISOString(),
    }));

  test("removed elsewhere: the confirmation stays; cancelling says so and moves the focus", async ({
    context,
  }) => {
    await prepareStore(baseStore());
    const page = await openPage(context);
    const deliver = await holdRefresh(page, remove);
    await askToRemove(page);
    await deliver();
    await expectOtherEntryUpdated(page);
    await expect(confirmation(page)).toBeVisible();
    await expect(cancel(page)).toBeFocused();

    const before = await readStore();
    await cancel(page).click();
    await expect(openItem(page)).toHaveCount(0);
    await expect(openList(page).getByRole("status")).toHaveText(
      `„${NAME}“ steht inzwischen nicht mehr auf der Liste. Es wurde nichts geändert.`,
    );
    await expect(openList(page).getByRole("heading")).toBeFocused();
    expect(await readStore()).toEqual(before);
  });

  test("bought elsewhere: never shown in both sections; confirming is refused by the server", async ({
    context,
  }) => {
    await prepareStore(baseStore());
    const page = await openPage(context);
    await doneList(page).locator("summary").click();
    const deliver = await holdRefresh(page, buy);
    await askToRemove(page);
    await deliver();
    await expectOtherEntryUpdated(page);
    await expect(confirmation(page)).toBeVisible();
    await expect(doneItem(page)).toHaveCount(0);

    await confirm(page).click();
    await expect(openList(page).getByRole("status")).toContainText(
      "inzwischen als gekauft markiert und deshalb nicht entfernt",
    );
    await expect(openItem(page)).toHaveCount(0);
    await expect(doneItem(page)).toBeVisible();
    expect(soap(await readStore())).toMatchObject({ status: "bought" });
  });

  test("still open with new data: cancelling shows it and returns the focus to the remove button", async ({
    context,
  }) => {
    await prepareStore(baseStore());
    const page = await openPage(context);
    const deliver = await holdRefresh(page, () =>
      changeSoap((e) => ({ ...e, quantity: 6 })),
    );
    await askToRemove(page);
    await deliver();
    await expectOtherEntryUpdated(page);
    await expect(openItem(page)).toContainText("1×");
    await cancel(page).click();
    await expect(openItem(page)).toContainText("6×");
    await expect(
      openItem(page).getByRole("button", { name: `${NAME} entfernen` }),
    ).toBeFocused();
  });
});
