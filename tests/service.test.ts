import test from "node:test";
import assert from "node:assert/strict";
import { fixture, payload } from "./helpers.js";
import { Assistance, DomainError } from "../src/service.js";
import { invoke } from "../src/tools.js";
const code = (expected: string) => (e: unknown) =>
  e instanceof DomainError && e.code === expected;

test("R3–R6: exact accounting, immutable creation and every retry path", (t) => {
  const { cw, pm, fin, as } = fixture(t);
  const request = cw.createRequest(payload),
    args = { request_id: request.id };
  const balance = () => cw.fundingSummary({ fund_id: "bridge-general" });
  assert.equal(request.state, "Pending");
  assert.equal(balance().available_cents, 1000000);
  assert.deepEqual(cw.createRequest(payload), request);
  assert.throws(
    () => cw.createRequest({ ...payload, amount_cents: 1 }),
    code("CONFLICT"),
  );
  assert.equal(cw.listRequests({}).requests.length, 1);
  assert.equal(
    pm.decideRequest({ ...args, decision: "approve" }).state,
    "Approved",
  );
  assert.equal(balance().committed_cents, 30000);
  assert.equal(balance().available_cents, 970000);
  assert.equal(
    pm.decideRequest({ ...args, decision: "approve" }).state,
    "Approved",
  );
  const paid = fin.recordPayment(args);
  assert.equal(paid.request.state, "Paid");
  assert.deepEqual(fin.recordPayment(args), paid);
  assert.equal(
    pm.decideRequest({ ...args, decision: "approve" }).state,
    "Paid",
  );
  assert.equal(cw.createRequest(payload).id, request.id);
  assert.equal(cw.createRequest(payload).state, "Paid");
  assert.throws(
    () => pm.decideRequest({ ...args, decision: "reject" }),
    code("INVALID_STATE"),
  );
  assert.equal(balance().committed_cents, 0);
  assert.equal(balance().paid_cents, 30000);
  assert.equal(balance().available_cents, 970000);
  assert.equal(as("bridge-fin").getRequest(args).state, "Paid");
  assert.equal(
    as("bridge-cw").listRequests({ state: "Paid" }).requests.length,
    1,
  );
  assert.equal(cw.db.prepare("SELECT COUNT(*) AS n FROM payments").get()?.n, 1);
  assert.deepEqual(
    cw.listFunds().funds.find((f) => f.id === "bridge-general"),
    balance(),
  );
});

test("R4–R6: insufficient funding and rejection roll back; next valid operations run", (t) => {
  const { cw, pm, fin } = fixture(t);
  const expensive = cw.createRequest({ ...payload, amount_cents: 1000001 });
  assert.throws(
    () => pm.decideRequest({ request_id: expensive.id, decision: "approve" }),
    code("INSUFFICIENT_FUNDS"),
  );
  assert.equal(cw.getRequest({ request_id: expensive.id }).state, "Pending");
  assert.throws(
    () => fin.recordPayment({ request_id: expensive.id }),
    code("INVALID_STATE"),
  );
  const rejected = pm.decideRequest({
    request_id: expensive.id,
    decision: "reject",
  });
  assert.equal(rejected.state, "Rejected");
  assert.deepEqual(
    pm.decideRequest({ request_id: expensive.id, decision: "reject" }),
    rejected,
  );
  assert.throws(
    () => pm.decideRequest({ request_id: expensive.id, decision: "approve" }),
    code("INVALID_STATE"),
  );
  assert.throws(
    () => fin.recordPayment({ request_id: expensive.id }),
    code("INVALID_STATE"),
  );
  const valid = cw.createRequest({
    ...payload,
    amount_cents: 1,
    operation_key: "next",
  });
  pm.decideRequest({ request_id: valid.id, decision: "approve" });
  fin.recordPayment({ request_id: valid.id });
  assert.equal(
    cw.fundingSummary({ fund_id: "bridge-general" }).available_cents,
    999999,
  );
});

test("R6: a failure between payment insert and state update rolls both back, then retry succeeds", (t) => {
  const { cw, pm, fin } = fixture(t);
  const { id } = cw.createRequest(payload);
  pm.decideRequest({ request_id: id, decision: "approve" });
  cw.db.exec(
    "CREATE TRIGGER fail_update BEFORE UPDATE ON requests WHEN NEW.state='Paid' BEGIN SELECT RAISE(ABORT,'injected failure'); END;",
  );
  assert.throws(
    () => fin.recordPayment({ request_id: id }),
    /injected failure/,
  );
  assert.equal(cw.getRequest({ request_id: id }).state, "Approved");
  assert.equal(cw.db.prepare("SELECT COUNT(*) AS n FROM payments").get()?.n, 0);
  assert.equal(
    cw.fundingSummary({ fund_id: "bridge-general" }).committed_cents,
    30000,
  );
  cw.db.exec("DROP TRIGGER fail_update");
  assert.equal(fin.recordPayment({ request_id: id }).request.state, "Paid");
});

test("R1,R7: fail closed identities and missing database, no automatic initialization", (t) => {
  const { db } = fixture(t);
  assert.throws(() => new Assistance(db, undefined), /required/);
  assert.throws(() => new Assistance(db, "unknown"), /Unknown/);
  assert.throws(() => new Assistance(`${db}-missing`, "bridge-cw"), /reset/);
});

test("R3,R7: strict input validation leaves no requests; valid next call succeeds", (t) => {
  const { cw } = fixture(t);
  for (const amount of [0, -1, 1.5, true, "300", 100000001, null]) {
    assert.equal(
      invoke(cw, "create_request", { ...payload, amount_cents: amount })
        .isError,
      true,
    );
  }
  for (const extra of [
    { purpose: "   " },
    { purpose: "x".repeat(501) },
    { role: "program_manager" },
    { operation_key: "" },
    { participant_id: "" },
  ]) {
    assert.equal(
      invoke(cw, "create_request", { ...payload, ...extra }).isError,
      true,
    );
  }
  assert.equal(invoke(cw, "list_requests", { state: "Unknown" }).isError, true);
  assert.equal(
    invoke(cw, "decide_request", { request_id: "x", decision: "cancel" })
      .isError,
    true,
  );
  for (const name of ["unknown", "toString", "__proto__", "constructor"]) {
    assert.equal(invoke(cw, name, {}).isError, true);
  }
  assert.equal(cw.listRequests({}).requests.length, 0);
  assert.equal(invoke(cw, "create_request", payload).isError, undefined);
});
