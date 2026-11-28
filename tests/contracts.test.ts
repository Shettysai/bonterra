import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { discoverTools, invoke } from "../src/tools.js";
import { createInput } from "../src/models.js";
import { fixture, payload } from "./helpers.js";

test("R3,R7: purpose NUL validation agrees with storage; valid next request runs", (t) => {
  const { cw } = fixture(t);
  for (const purpose of ["\u0000Rent", "Re\u0000nt", "Rent\u0000"]) {
    assert.equal(createInput.safeParse({ ...payload, purpose }).success, false);
    const result = invoke(cw, "create_request", { ...payload, purpose });
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result.content), /Invalid input/);
    assert.equal(result.structuredContent, undefined);
    assert.equal(cw.listRequests({}).requests.length, 0);
    assert.equal(
      cw.fundingSummary({ fund_id: "bridge-general" }).available_cents,
      1000000,
    );
  }
  // Reusing the key after validation failures must not be treated as a retry/conflict.
  const created = cw.createRequest({ ...payload, purpose: "  Rent 🏠  " });
  assert.equal(created.purpose, "Rent 🏠");
  assert.equal(
    cw.createRequest({ ...payload, purpose: "Rent 🏠" }).id,
    created.id,
  );
});

test("R7: saved tool contracts match every discoverable schema and permission description", () => {
  const saved = JSON.parse(
    readFileSync(
      new URL("../../docs/tool-schemas.json", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(
    discoverTools(),
    saved,
    "Update the specification/schema contract when intentionally changing tool behavior.",
  );
});

test("R4–R6: exact exhaustion, one-cent refusal, and isolated fund/nonprofit balances", (t) => {
  const { cw, pm, fin, as } = fixture(t);
  const full = cw.createRequest({ ...payload, amount_cents: 1000000 });
  pm.decideRequest({ request_id: full.id, decision: "approve" });
  const extra = cw.createRequest({
    ...payload,
    operation_key: "extra-cent",
    amount_cents: 1,
  });
  assert.throws(
    () => pm.decideRequest({ request_id: extra.id, decision: "approve" }),
    (e) => e instanceof Error && "code" in e && e.code === "INSUFFICIENT_FUNDS",
  );
  assert.equal(cw.getRequest({ request_id: extra.id }).state, "Pending");
  fin.recordPayment({ request_id: full.id });
  const summary = cw.fundingSummary({ fund_id: "bridge-general" });
  assert.equal(summary.available_cents, 0);
  assert.equal(summary.committed_cents, 0);
  assert.equal(summary.paid_cents, 1000000);
  const transport = cw.createRequest({
    ...payload,
    fund_id: "bridge-transport",
    operation_key: "transport",
    amount_cents: 1,
  });
  pm.decideRequest({ request_id: transport.id, decision: "approve" });
  fin.recordPayment({ request_id: transport.id });
  assert.equal(
    cw.fundingSummary({ fund_id: "bridge-transport" }).available_cents,
    49999,
  );
  assert.equal(
    as("harbor-fin").fundingSummary({ fund_id: "harbor-general" })
      .available_cents,
    1000000,
  );
  assert.equal(
    cw.fundingSummary({ fund_id: "bridge-general" }).available_cents,
    0,
  );
});

test("R1,R3,R7: all persisted text and lookup IDs reject lossy encodings; Unicode retries round-trip", (t) => {
  const { cw } = fixture(t);
  for (const invalid of [
    "\u0000x",
    "x\u0000y",
    "x\u0000",
    "\ud800x",
    "x\udc00",
  ]) {
    for (const field of [
      "purpose",
      "operation_key",
      "participant_id",
      "fund_id",
    ]) {
      const result = invoke(cw, "create_request", {
        ...payload,
        [field]: invalid,
      });
      assert.equal(result.isError, true);
      assert.match(JSON.stringify(result.content), /Invalid input/);
    }
    for (const [name, args] of [
      ["get_request", { request_id: invalid }],
      ["decide_request", { request_id: invalid, decision: "approve" }],
      ["record_payment", { request_id: invalid }],
      ["funding_summary", { fund_id: invalid }],
    ] as const) {
      assert.match(
        JSON.stringify(invoke(cw, name, args).content),
        /Invalid input/,
      );
    }
  }
  assert.equal(cw.listRequests({}).requests.length, 0);
  const input = {
    ...payload,
    purpose: "Transport 🚆",
    operation_key: "retry-🚆",
  };
  const created = cw.createRequest(input);
  assert.equal(created.purpose, input.purpose);
  assert.equal(created.operation_key, input.operation_key);
  assert.deepEqual(cw.createRequest(input), created);
});
