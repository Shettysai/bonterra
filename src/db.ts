import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";

export function connect(path: string): DatabaseSync {
  if (!existsSync(path))
    throw new Error("Database missing. Run the explicit reset command first.");
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  return db;
}

// This is deliberately available only through the separate reset entry point.
export function reset(path: string): void {
  const db = new DatabaseSync(path);
  try {
    db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; BEGIN IMMEDIATE;
      DROP TABLE IF EXISTS payments; DROP TABLE IF EXISTS requests;
      DROP TABLE IF EXISTS participants; DROP TABLE IF EXISTS funds;
      DROP TABLE IF EXISTS staff; DROP TABLE IF EXISTS nonprofits;
      CREATE TABLE nonprofits(id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE staff(id TEXT PRIMARY KEY, nonprofit_id TEXT NOT NULL REFERENCES nonprofits(id),
        role TEXT NOT NULL CHECK(role IN ('case_worker','program_manager','finance')),
        UNIQUE(id,nonprofit_id));
      CREATE TABLE participants(id TEXT PRIMARY KEY, nonprofit_id TEXT NOT NULL REFERENCES nonprofits(id),
        name TEXT NOT NULL, UNIQUE(id,nonprofit_id));
      CREATE TABLE funds(id TEXT PRIMARY KEY, nonprofit_id TEXT NOT NULL REFERENCES nonprofits(id),
        name TEXT NOT NULL, allocation_cents INTEGER NOT NULL CHECK(allocation_cents>=0),
        currency TEXT NOT NULL CHECK(currency='USD'), UNIQUE(id,nonprofit_id));
      CREATE TABLE requests(id TEXT PRIMARY KEY, nonprofit_id TEXT NOT NULL REFERENCES nonprofits(id),
        participant_id TEXT NOT NULL, fund_id TEXT NOT NULL, creator_id TEXT NOT NULL,
        purpose TEXT NOT NULL CHECK(length(purpose) BETWEEN 1 AND 500),
        amount_cents INTEGER NOT NULL CHECK(typeof(amount_cents)='integer' AND amount_cents BETWEEN 1 AND 100000000),
        state TEXT NOT NULL CHECK(state IN ('Pending','Approved','Rejected','Paid')),
        operation_key TEXT NOT NULL, created_at TEXT NOT NULL,
        UNIQUE(nonprofit_id,creator_id,operation_key), UNIQUE(id,nonprofit_id),
        FOREIGN KEY(participant_id,nonprofit_id) REFERENCES participants(id,nonprofit_id),
        FOREIGN KEY(fund_id,nonprofit_id) REFERENCES funds(id,nonprofit_id),
        FOREIGN KEY(creator_id,nonprofit_id) REFERENCES staff(id,nonprofit_id));
      CREATE INDEX requests_fund_state ON requests(nonprofit_id,fund_id,state);
      CREATE TABLE payments(id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
        nonprofit_id TEXT NOT NULL, recorded_by TEXT NOT NULL, paid_at TEXT NOT NULL,
        FOREIGN KEY(request_id,nonprofit_id) REFERENCES requests(id,nonprofit_id),
        FOREIGN KEY(recorded_by,nonprofit_id) REFERENCES staff(id,nonprofit_id));
    `);
    for (const [id, name] of [
      ["bridge", "Community Bridge"],
      ["harbor", "Harbor Help"],
    ]) {
      db.prepare("INSERT INTO nonprofits VALUES (?,?)").run(id, name);
      for (const [suffix, role] of [
        ["cw", "case_worker"],
        ["pm", "program_manager"],
        ["fin", "finance"],
      ]) {
        db.prepare("INSERT INTO staff VALUES (?,?,?)").run(
          `${id}-${suffix}`,
          id,
          role,
        );
      }
      db.prepare("INSERT INTO participants VALUES (?,?,?)").run(
        `${id}-p1`,
        id,
        `${name} Participant One`,
      );
      db.prepare("INSERT INTO participants VALUES (?,?,?)").run(
        `${id}-p2`,
        id,
        `${name} Participant Two`,
      );
      db.prepare("INSERT INTO funds VALUES (?,?,?,?,?)").run(
        `${id}-general`,
        id,
        "Emergency Assistance",
        1000000,
        "USD",
      );
      db.prepare("INSERT INTO funds VALUES (?,?,?,?,?)").run(
        `${id}-transport`,
        id,
        "Transportation",
        50000,
        "USD",
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  } finally {
    db.close();
  }
}
