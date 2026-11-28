import test from "node:test";
import assert from "node:assert/strict";
import { fixture, payload } from "./helpers.js";
import { DomainError } from "../src/service.js";

const transitions = {
  Pending: { approve: "Approved", reject: "Rejected", pay: "INVALID_STATE" },
  Approved: { approve: "Approved", reject: "INVALID_STATE", pay: "Paid" },
  Rejected: {
    approve: "INVALID_STATE",
    reject: "Rejected",
    pay: "INVALID_STATE",
  },
  Paid: { approve: "Paid", reject: "INVALID_STATE", pay: "Paid" },
} as const;
for (const source of Object.keys(transitions) as (keyof typeof transitions)[]) {
  for (const action of ["approve", "reject", "pay"] as const) {
    test(`R4–R6 state matrix: ${source} + ${action} → ${transitions[source][action]}`, (t) => {
      const { cw, pm, fin } = fixture(t);
      const { id } = cw.createRequest(payload);
      if (source === "Approved" || source === "Paid")
        pm.decideRequest({ request_id: id, decision: "approve" });
      if (source === "Rejected")
        pm.decideRequest({ request_id: id, decision: "reject" });
      if (source === "Paid") fin.recordPayment({ request_id: id });
      const before = cw.fundingSummary({ fund_id: "bridge-general" });
      const run = () =>
        action === "pay"
          ? fin.recordPayment({ request_id: id })
          : pm.decideRequest({ request_id: id, decision: action });
      const expected = transitions[source][action];
      if (expected === "INVALID_STATE") {
        assert.throws(
          run,
          (e) => e instanceof DomainError && e.code === "INVALID_STATE",
        );
        assert.equal(cw.getRequest({ request_id: id }).state, source);
        assert.deepEqual(
          cw.fundingSummary({ fund_id: "bridge-general" }),
          before,
        );
      } else {
        run();
        assert.equal(cw.getRequest({ request_id: id }).state, expected);
        const balance = cw.fundingSummary({ fund_id: "bridge-general" });
        assert.equal(
          balance.committed_cents,
          expected === "Approved" ? 30000 : 0,
        );
        assert.equal(balance.paid_cents, expected === "Paid" ? 30000 : 0);
        assert.equal(
          balance.available_cents,
          ["Approved", "Paid"].includes(expected) ? 970000 : 1000000,
        );
      }
      assert.equal(cw.listRequests({}).requests.length, 1);
    });
  }
}
