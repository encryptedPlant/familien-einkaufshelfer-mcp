// Host check against DNS rebinding (SPEC §6.7). Pure, no I/O.
//
// Next.js's Server Action check compares Origin with Host. On a page that
// rebinds its own domain to 127.0.0.1 both carry the attacker's domain, so
// that check passes. The UI therefore only answers requests whose Host
// header names the loopback interface. The port is not checked, so dev,
// start and the E2E server (3100) all work.

const ALLOWED_HOSTNAMES = new Set(["127.0.0.1", "localhost", "[::1]"]);
const PORT = /^\d{1,5}$/;

/**
 * True if the Host header value is 127.0.0.1, localhost or [::1], with or
 * without a port (case-insensitive). Missing, empty or malformed values
 * (e.g. unbracketed IPv6, a trailing dot, whitespace) are refused.
 */
export function isAllowedHost(host: string | null | undefined): boolean {
  if (typeof host !== "string" || host === "") return false;
  const value = host.toLowerCase();

  let hostname: string;
  let rest: string;
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end === -1) return false;
    hostname = value.slice(0, end + 1);
    rest = value.slice(end + 1);
  } else {
    const colon = value.indexOf(":");
    hostname = colon === -1 ? value : value.slice(0, colon);
    rest = colon === -1 ? "" : value.slice(colon);
  }

  if (rest !== "" && !(rest.startsWith(":") && PORT.test(rest.slice(1)))) {
    return false;
  }
  return ALLOWED_HOSTNAMES.has(hostname);
}
