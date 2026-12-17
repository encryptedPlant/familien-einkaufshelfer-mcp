// Host check against DNS rebinding (SPEC §6.7): requests are sent with Node's
// http client so the Host header can be set freely.

import { request as httpRequest } from "node:http";
import { expect, test } from "@playwright/test";
import { E2E_PORT } from "./support/env";
import { baseStore, WIPES_ENTRY } from "./support/fixtures";
import { prepareStore, readStore } from "./support/store";

type Reply = { status: number; body: string };

function send(options: {
  method?: string;
  path?: string;
  headers: Record<string, string>;
  body?: string;
}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: E2E_PORT,
        method: options.method ?? "GET",
        path: options.path ?? "/",
        headers: options.headers,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    req.end(options.body);
  });
}

const LOCAL = `127.0.0.1:${E2E_PORT}`;

test("a page request with a foreign Host is refused with 403 and no details", async () => {
  await prepareStore(baseStore());
  const refused = await send({ headers: { host: "evil.example" } });
  expect(refused.status).toBe(403);
  expect(refused.body).toBe("Zugriff nicht erlaubt.");

  const withPort = await send({
    headers: { host: `evil.example:${E2E_PORT}` },
  });
  expect(withPort.status).toBe(403);

  const local = await send({ headers: { host: LOCAL } });
  expect(local.status).toBe(200);
  expect(local.body).toContain("Feuchttücher sensitiv");
  const localhost = await send({ headers: { host: `localhost:${E2E_PORT}` } });
  expect(localhost.status).toBe(200);
});

test("a Server Action POST with a foreign Host is not executed; the same request from 127.0.0.1 is", async ({
  page,
}) => {
  await prepareStore(baseStore());
  const before = await readStore();

  // Capture a real "Gekauft" Server Action request without sending it.
  let captured: { headers: Record<string, string>; body: string } | undefined;
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.method() === "POST" && req.headers()["next-action"]) {
      captured = { headers: req.headers(), body: req.postData() ?? "" };
      await route.abort();
    } else {
      await route.continue();
    }
  });
  await page.goto("/");
  await page
    .getByRole("checkbox", {
      name: "Feuchttücher sensitiv, 2 Packungen, gekauft",
    })
    .click();
  await expect.poll(() => captured !== undefined).toBe(true);
  expect(await readStore()).toEqual(before);

  const replay = (host: string) =>
    send({
      method: "POST",
      headers: {
        "content-type": captured!.headers["content-type"] ?? "text/plain",
        "next-action": captured!.headers["next-action"]!,
        accept: "text/x-component",
        host,
        origin: `http://${host}`,
      },
      body: captured!.body,
    });

  // DNS rebinding: Origin and Host both name the attacker's domain, so
  // Next.js's own Origin/Host comparison would pass.
  const refused = await replay("evil.example");
  expect(refused.status).toBe(403);
  expect(await readStore()).toEqual(before);

  // Control: the identical request from the loopback host is executed.
  const accepted = await replay(LOCAL);
  expect(accepted.status).toBe(200);
  const after = await readStore();
  expect(after.list.find((e) => e.id === WIPES_ENTRY)).toMatchObject({
    status: "bought",
  });
});
