import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { withClient, call } from "./client.js";

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--db")
    throw new Error(
      "Usage: npm run demo -- --db ./assistance.sqlite3 (seed separately first)",
    );
  const db = resolve(args[1]);
  const request = await withClient(db, "bridge-cw", async (client) => {
    const tools = await client.listTools();
    console.log("Discovered tools:", tools.tools.map((t) => t.name).join(", "));
    const request = await call(client, "create_request", {
      participant_id: "bridge-p1",
      fund_id: "bridge-general",
      purpose: "Rent",
      amount_cents: 30000,
      operation_key: randomUUID(),
    });
    console.log("Created:", JSON.stringify(request));
    return request;
  });
  await withClient(db, "bridge-pm", async (client) => {
    console.log(
      "Approved:",
      JSON.stringify(
        await call(client, "decide_request", {
          request_id: request.id,
          decision: "approve",
        }),
      ),
    );
  });
  await withClient(db, "bridge-fin", async (client) => {
    console.log(
      "Paid:",
      JSON.stringify(
        await call(client, "record_payment", { request_id: request.id }),
      ),
    );
    console.log(
      "Final summary:",
      JSON.stringify(
        await call(client, "funding_summary", { fund_id: "bridge-general" }),
      ),
    );
  });
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
