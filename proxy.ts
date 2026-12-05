// Runs before every request (pages, Server Action POSTs, static files):
// requests whose Host is not the loopback interface are refused (SPEC §6.7,
// DNS rebinding). No matcher, so no route can bypass it.

import { type NextRequest, NextResponse } from "next/server";
import { isAllowedHost } from "./src/web/host";

export function proxy(request: NextRequest): NextResponse | undefined {
  if (isAllowedHost(request.headers.get("host"))) return undefined;
  return new NextResponse("Zugriff nicht erlaubt.", {
    status: 403,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
