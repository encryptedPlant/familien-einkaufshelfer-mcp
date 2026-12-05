import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { resolveStorePath } from "../../src/store/path";
import { uiProjectRoot, uiStorePath } from "../../src/web/store";
import { ROOT } from "../store/processes";

describe("UI store path (SPEC §4.6, A8)", () => {
  test("the UI's project root is its start-up directory if that is this project", () => {
    expect(uiProjectRoot(ROOT)).toBe(ROOT);
  });

  test("another start-up directory is refused instead of yielding a wrong path", () => {
    expect(() => uiProjectRoot(tmpdir())).toThrow(/project root/);
    expect(() => uiProjectRoot(join(ROOT, "app"))).toThrow(/project root/);
    expect(() => uiStorePath({}, join(ROOT, ".next"))).toThrow(/project root/);
  });

  test.each([
    ["unset", {}],
    ["empty", { EINKAUFSHELFER_DATA_FILE: " " }],
    ["relative", { EINKAUFSHELFER_DATA_FILE: "data/demo-store.json" }],
    [
      "absolute",
      { EINKAUFSHELFER_DATA_FILE: join(tmpdir(), "elsewhere", "store.json") },
    ],
  ])(
    "%s EINKAUFSHELFER_DATA_FILE: the UI resolves the same path as the MCP server",
    (_, env: Record<string, string>) => {
      expect(uiStorePath(env, ROOT)).toBe(resolveStorePath(env));
    },
  );
});
