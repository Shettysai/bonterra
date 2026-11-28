import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { fixture, payload } from "./helpers.js";
async function race(
  db: string,
  ids: string[],
  operation: string,
): Promise<any[]> {
  const gate = new SharedArrayBuffer(4);
  let ready = 0;
  return Promise.all(
    ids.map(
      (id) =>
        new Promise((resolve, reject) => {
          const worker = new Worker(
            new URL("./race-worker.js", import.meta.url),
            { workerData: { db, id, gate, operation, payload } },
          );
          let result: unknown;
          worker.on("message", (message) => {
            if (message.ready) {
              if (++ready === ids.length) {
                Atomics.store(new Int32Array(gate), 0, 1);
                Atomics.notify(new Int32Array(gate), 0);
              }
            } else result = message;
          });
          worker.on("error", reject);
          worker.on("exit", (code) =>
            code === 0
              ? resolve(result)
              : reject(new Error(`Worker exit ${code}`)),
          );
        }),
    ),
  );
}
test("R4,R6: synchronized independent connections cannot overspend; loser can reject next", async (t) => {
  const { cw, pm, db } = fixture(t);
  const ids = ["a", "b"].map(
    (operation_key) =>
      cw.createRequest({ ...payload, operation_key, amount_cents: 600000 }).id,
  );
  const outcomes = await race(db, ids, "approve");
  assert.equal(outcomes.filter((o) => o.ok).length, 1);
  assert.equal(
    outcomes.filter((o) => o.code === "INSUFFICIENT_FUNDS").length,
    1,
  );
  assert.equal(
    cw.fundingSummary({ fund_id: "bridge-general" }).available_cents,
    400000,
  );
  const pending = cw.listRequests({ state: "Pending" }).requests;
  assert.equal(pending.length, 1);
  pm.decideRequest({ request_id: String(pending[0].id), decision: "reject" });
  assert.equal(
    cw.fundingSummary({ fund_id: "bridge-general" }).committed_cents,
    600000,
  );
});
test("R5,R6: concurrent payments return one identical persistent payment", async (t) => {
  const { cw, pm, db } = fixture(t);
  const { id } = cw.createRequest(payload);
  pm.decideRequest({ request_id: id, decision: "approve" });
  const outcomes = await race(db, [id, id], "pay");
  assert(outcomes.every((o) => o.ok));
  assert.deepEqual(outcomes[0].result, outcomes[1].result);
  assert.equal(
    cw.fundingSummary({ fund_id: "bridge-general" }).paid_cents,
    30000,
  );
  assert.equal(cw.db.prepare("SELECT COUNT(*) AS n FROM payments").get()?.n, 1);
});

test("R3,R4,R6: concurrent same-key creation and repeated approvals have one effect", async (t) => {
  const { cw, db } = fixture(t);
  const created = await race(db, ["", ""], "create");
  assert(created.every((o) => o.ok));
  assert.deepEqual(created[0].result, created[1].result);
  assert.equal(cw.listRequests({}).requests.length, 1);
  const id = created[0].result.id;
  const approved = await race(db, [id, id], "approve");
  assert(approved.every((o) => o.ok));
  assert.equal(
    cw.fundingSummary({ fund_id: "bridge-general" }).committed_cents,
    30000,
  );
});
