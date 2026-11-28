import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { Assistance } from "./service.js";
import { discoverTools, invoke } from "./tools.js";

async function main() {
  const service = new Assistance(
    process.env.ASSISTANCE_DB ?? "./assistance.sqlite3",
    process.env.ASSISTANCE_IDENTITY,
  );
  const server = new Server(
    { name: "community-bridge-assistance", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: discoverTools(),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) =>
    invoke(service, request.params.name, request.params.arguments ?? {}),
  );
  const transport = new StdioServerTransport();
  transport.onclose = () => service.close();
  await server.connect(transport);
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Startup failed.");
  process.exitCode = 1;
});
