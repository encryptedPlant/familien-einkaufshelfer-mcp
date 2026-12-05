import { describe, expect, test } from "vitest";
import { isAllowedHost } from "../../src/web/host";

describe("isAllowedHost (SPEC §6.7, DNS rebinding)", () => {
  test.each([
    "127.0.0.1",
    "127.0.0.1:3000",
    "127.0.0.1:3100",
    "localhost",
    "localhost:3000",
    "LOCALHOST:3000",
    "LocalHost",
    "[::1]",
    "[::1]:3000",
  ])("allows %s", (host) => {
    expect(isAllowedHost(host)).toBe(true);
  });

  test.each([
    ["foreign host", "evil.example"],
    ["foreign host with port", "evil.example:3000"],
    ["rebinding-style subdomain", "localhost.evil.example"],
    ["prefix of an allowed name", "127.0.0.1.evil.example:3000"],
    ["other loopback address", "127.0.0.2:3000"],
    ["all interfaces", "0.0.0.0:3000"],
    ["LAN address", "192.168.1.20:3000"],
    ["other IPv6 address", "[::2]:3000"],
    ["unbracketed IPv6", "::1"],
    ["unclosed IPv6", "[::1:3000"],
    ["IPv6 with junk after the bracket", "[::1]x"],
    ["trailing dot", "localhost."],
    ["empty port", "localhost:"],
    ["non-numeric port", "localhost:abc"],
    ["too long port", "localhost:123456"],
    ["second colon", "localhost:3000:1"],
    ["user info", "user@localhost"],
    ["surrounding whitespace", " localhost"],
    ["empty", ""],
  ])("refuses %s (%j)", (_, host) => {
    expect(isAllowedHost(host)).toBe(false);
  });

  test("refuses a missing Host header", () => {
    expect(isAllowedHost(null)).toBe(false);
    expect(isAllowedHost(undefined)).toBe(false);
  });
});
