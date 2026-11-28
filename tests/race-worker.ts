import { parentPort, workerData } from "node:worker_threads";
import { Assistance, DomainError } from "../src/service.js";
const { db, id, gate, operation, payload } = workerData;
const service = new Assistance(
  db,
  operation === "pay"
    ? "bridge-fin"
    : operation === "create"
      ? "bridge-cw"
      : "bridge-pm",
);
parentPort!.postMessage({ ready: true });
Atomics.wait(new Int32Array(gate), 0, 0);
try {
  const result =
    operation === "pay"
      ? service.recordPayment({ request_id: id })
      : operation === "create"
        ? service.createRequest(payload)
        : service.decideRequest({ request_id: id, decision: "approve" });
  parentPort!.postMessage({ ok: true, result });
} catch (e) {
  parentPort!.postMessage({
    ok: false,
    code: e instanceof DomainError ? e.code : String(e),
  });
} finally {
  service.close();
}
