import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fixture, payload } from "./helpers.js";
import { withClient, call } from "../src/client.js";

test("R1–R7: real stdio SDK lifecycle, discovered schemas, roles, retry and final balance", async (t) => {
  const { db } = fixture(t);
  let id: string;
  await withClient(db, "bridge-cw", async (client) => {
    const discovery = await client.listTools();
    assert.equal(discovery.tools.length, 8);
    for (const tool of discovery.tools) {
      assert(tool.inputSchema);
      assert(tool.outputSchema);
    }
    assert.equal(
      (await call(client, "list_participants")).participants.length,
      2,
    );
    assert.equal((await call(client, "list_funds")).funds.length, 2);
    const invalid = await client.callTool({
      name: "create_request",
      arguments: { ...payload, amount_cents: "300" },
    });
    assert.equal(invalid.isError, true);
    const extra = await client.callTool({
      name: "create_request",
      arguments: { ...payload, role: "finance" },
    });
    assert.equal(extra.isError, true);
    const request = await call(client, "create_request", payload);
    id = request.id;
    assert.equal((await call(client, "create_request", payload)).id, id);
    assert.equal(
      (await call(client, "funding_summary", { fund_id: "bridge-general" }))
        .available_cents,
      1000000,
    );
    const denied = await client.callTool({
      name: "record_payment",
      arguments: { request_id: id },
    });
    assert.equal(denied.isError, true);
    assert.equal((denied.structuredContent as any)?.error.code, "FORBIDDEN");
  });
  await withClient(db, "harbor-pm", async (client) => {
    assert.equal((await call(client, "list_requests")).requests.length, 0);
    const foreign = await client.callTool({
      name: "decide_request",
      arguments: { request_id: id!, decision: "approve" },
    });
    assert.equal((foreign.structuredContent as any)?.error.code, "NOT_FOUND");
  });
  await withClient(db, "bridge-pm", async (client) => {
    assert.equal(
      (
        await call(client, "decide_request", {
          request_id: id!,
          decision: "approve",
        })
      ).state,
      "Approved",
    );
  });
  await withClient(db, "bridge-fin", async (client) => {
    const paid = await call(client, "record_payment", { request_id: id! });
    assert.equal(paid.request.state, "Paid");
    assert.deepEqual(
      await call(client, "record_payment", { request_id: id! }),
      paid,
    );
    assert.equal(
      (await call(client, "get_request", { request_id: id! })).state,
      "Paid",
    );
    const summary = await call(client, "funding_summary", {
      fund_id: "bridge-general",
    });
    assert.equal(summary.available_cents, 970000);
    assert.equal(summary.committed_cents, 0);
    assert.equal(summary.paid_cents, 30000);
  });
});

test("R1,R7: launched server rejects missing/unknown identity without protocol stdout", (t) => {
  const { db } = fixture(t);
  const env: NodeJS.ProcessEnv = { ...process.env, ASSISTANCE_DB: db };
  delete env.ASSISTANCE_IDENTITY;
  for (const identity of [undefined, "unknown"]) {
    const child = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("../src/server.js", import.meta.url))],
      {
        env: identity ? { ...env, ASSISTANCE_IDENTITY: identity } : env,
        encoding: "utf8",
        timeout: 10000,
      },
    );
    assert.equal(child.status, 1);
    assert.equal(child.stdout, "");
    assert.match(child.stderr, identity ? /Unknown/ : /required/);
  }
});
