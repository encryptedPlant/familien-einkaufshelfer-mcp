// Starts the real MCP server (bin/einkaufshelfer-mcp.mjs) as a separate
// stdio process via the SDK client, with an explicit store path.

import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from "@modelcontextprotocol/sdk/client/stdio.js";

export const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..", "..");
export const MCP_ENTRY = join(ROOT, "bin", "einkaufshelfer-mcp.mjs");

export type McpConnection = {
  call(name: string, args?: Record<string, unknown>): Promise<McpResult>;
  stderr(): string;
  close(): Promise<void>;
};

export type McpResult = { readonly isError: boolean; readonly body: any };

export async function connectMcp(storePath: string): Promise<McpConnection> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [MCP_ENTRY],
    cwd: tmpdir(), // not the project root: the server must not depend on it
    env: { ...getDefaultEnvironment(), EINKAUFSHELFER_DATA_FILE: storePath },
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (chunk) => (stderr += String(chunk)));
  const client = new Client({ name: "einkaufshelfer-e2e", version: "0.0.0" });
  await client.connect(transport);
  return {
    async call(name, args) {
      const result = await client.callTool({
        name,
        ...(args !== undefined ? { arguments: args } : {}),
      });
      const content = result.content as { type: string; text?: string }[];
      return {
        isError: result.isError === true,
        body: JSON.parse(content[0]?.text ?? "null"),
      };
    },
    stderr: () => stderr,
    close: () => client.close(),
  };
}
