import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

export async function withClient<T>(
  db: string,
  identity: string,
  work: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ name: "assistance-demo", version: "1.0.0" });
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("./server.js", import.meta.url))],
    env: { ...env, ASSISTANCE_DB: db, ASSISTANCE_IDENTITY: identity },
    stderr: "inherit",
  });
  try {
    await client.connect(transport);
    return await work(client);
  } finally {
    await client.close();
    await transport.close();
  }
}
export async function call(
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
) {
  const result = await client.callTool({ name, arguments: args });
  const envelope = result.structuredContent as
    | { ok: boolean; data: Record<string, any>; error: unknown }
    | undefined;
  if (result.isError || !envelope?.ok) throw new Error(JSON.stringify(result));
  return envelope.data;
}
