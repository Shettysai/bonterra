import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { reset } from "../src/db.js";
import { Assistance } from "../src/service.js";
export function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "assistance-test-"));
  const db = join(dir, "test.sqlite3");
  reset(db);
  const services: Assistance[] = [];
  t.after(() => {
    for (const service of services) service.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const as = (id: string) => {
    const service = new Assistance(db, id);
    services.push(service);
    return service;
  };
  return {
    db,
    as,
    cw: as("bridge-cw"),
    pm: as("bridge-pm"),
    fin: as("bridge-fin"),
  };
}
export const payload = {
  participant_id: "bridge-p1",
  fund_id: "bridge-general",
  purpose: "Rent",
  amount_cents: 30000,
  operation_key: "rent-1",
};
