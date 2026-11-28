import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Assistance } from "../src/service.js";
import { payload } from "./helpers.js";
test("R7: reset entry point is explicit and repeatable; normal reconnect preserves records", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "assistance-reset-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = join(dir, "test.sqlite3"),
    script = fileURLToPath(new URL("../src/reset.js", import.meta.url));
  assert.equal(
    spawnSync(process.execPath, [script], { encoding: "utf8" }).status,
    1,
  );
  const run = () =>
    assert.equal(
      spawnSync(process.execPath, [script, "--db", db], { encoding: "utf8" })
        .status,
      0,
    );
  run();
  let service = new Assistance(db, "bridge-cw");
  service.createRequest(payload);
  service.close();
  service = new Assistance(db, "bridge-cw");
  assert.equal(service.listRequests({}).requests.length, 1);
  service.close();
  run();
  service = new Assistance(db, "bridge-cw");
  try {
    assert.equal(service.listRequests({}).requests.length, 0);
    assert.equal(service.listFunds().funds.length, 2);
  } finally {
    service.close();
  }
});
