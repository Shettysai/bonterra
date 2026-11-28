import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { connect } from "./db.js";
import {
  createInput,
  decisionInput,
  requestInput,
  summaryInput,
  listInput,
  type RequestRecord,
  type Fund,
  type Payment,
} from "./models.js";
import type { z } from "zod";

export class DomainError extends Error {
  constructor(
    public code:
      | "FORBIDDEN"
      | "NOT_FOUND"
      | "CONFLICT"
      | "INVALID_STATE"
      | "INSUFFICIENT_FUNDS",
    message: string,
  ) {
    super(message);
  }
}
type Identity = { id: string; nonprofit_id: string; role: string };
export class Assistance {
  readonly db: DatabaseSync;
  private readonly identity: Identity;
  constructor(path: string, identity: string | undefined) {
    if (!identity) throw new Error("ASSISTANCE_IDENTITY is required.");
    this.db = connect(path);
    const found = this.db
      .prepare("SELECT * FROM staff WHERE id=?")
      .get(identity) as Identity | undefined;
    if (!found) {
      this.db.close();
      throw new Error("Unknown fixture identity.");
    }
    this.identity = found;
  }
  close() {
    this.db.close();
  }
  private require(role: string) {
    if (this.identity.role !== role)
      throw new DomainError(
        "FORBIDDEN",
        "This role cannot perform this action.",
      );
  }
  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }
  private owned(
    table: "participants" | "funds" | "requests",
    id: string,
  ): Record<string, unknown> {
    const row = this.db
      .prepare(`SELECT * FROM ${table} WHERE id=? AND nonprofit_id=?`)
      .get(id, this.identity.nonprofit_id);
    if (!row) throw new DomainError("NOT_FOUND", "Record not found.");
    return row;
  }
  listParticipants() {
    return {
      participants: this.db
        .prepare("SELECT * FROM participants WHERE nonprofit_id=? ORDER BY id")
        .all(this.identity.nonprofit_id),
    };
  }
  listFunds() {
    // One statement provides a coherent snapshot, including concurrent financial writes.
    return {
      funds: this.db
        .prepare(`${this.fundQuery()} WHERE f.nonprofit_id=? ORDER BY f.id`)
        .all(this.identity.nonprofit_id),
    };
  }
  private fundQuery() {
    return `SELECT f.*, COALESCE(t.committed_cents,0) AS committed_cents,
      COALESCE(t.paid_cents,0) AS paid_cents,
      f.allocation_cents-COALESCE(t.committed_cents,0)-COALESCE(t.paid_cents,0) AS available_cents
      FROM funds f LEFT JOIN (
        SELECT nonprofit_id,fund_id,
          SUM(CASE WHEN state='Approved' THEN amount_cents ELSE 0 END) AS committed_cents,
          SUM(CASE WHEN state='Paid' THEN amount_cents ELSE 0 END) AS paid_cents
        FROM requests GROUP BY nonprofit_id,fund_id
      ) t ON t.fund_id=f.id AND t.nonprofit_id=f.nonprofit_id`;
  }
  fundingSummary(raw: z.infer<typeof summaryInput>): Fund {
    const { fund_id } = summaryInput.parse(raw);
    const row = this.db
      .prepare(`${this.fundQuery()} WHERE f.id=? AND f.nonprofit_id=?`)
      .get(fund_id, this.identity.nonprofit_id);
    if (!row) throw new DomainError("NOT_FOUND", "Record not found.");
    return row as Fund;
  }
  getRequest(raw: z.infer<typeof requestInput>): RequestRecord {
    const { request_id } = requestInput.parse(raw);
    return this.owned("requests", request_id) as RequestRecord;
  }
  listRequests(raw: z.infer<typeof listInput>) {
    const { state } = listInput.parse(raw);
    return {
      requests: state
        ? this.db
            .prepare(
              "SELECT * FROM requests WHERE nonprofit_id=? AND state=? ORDER BY created_at,id",
            )
            .all(this.identity.nonprofit_id, state)
        : this.db
            .prepare(
              "SELECT * FROM requests WHERE nonprofit_id=? ORDER BY created_at,id",
            )
            .all(this.identity.nonprofit_id),
    };
  }
  createRequest(raw: z.infer<typeof createInput>): RequestRecord {
    this.require("case_worker");
    const input = createInput.parse(raw);
    return this.transaction(() => {
      this.owned("participants", input.participant_id);
      this.owned("funds", input.fund_id);
      const old = this.db
        .prepare(
          "SELECT * FROM requests WHERE nonprofit_id=? AND creator_id=? AND operation_key=?",
        )
        .get(
          this.identity.nonprofit_id,
          this.identity.id,
          input.operation_key,
        ) as RequestRecord | undefined;
      if (old) {
        if (
          old.participant_id !== input.participant_id ||
          old.fund_id !== input.fund_id ||
          old.amount_cents !== input.amount_cents ||
          old.purpose !== input.purpose
        )
          throw new DomainError(
            "CONFLICT",
            "Operation key already used with a different request.",
          );
        return old;
      }
      const request_id = randomUUID();
      this.db
        .prepare("INSERT INTO requests VALUES (?,?,?,?,?,?,?,?,?,?)")
        .run(
          request_id,
          this.identity.nonprofit_id,
          input.participant_id,
          input.fund_id,
          this.identity.id,
          input.purpose,
          input.amount_cents,
          "Pending",
          input.operation_key,
          new Date().toISOString(),
        );
      return this.getRequest({ request_id });
    });
  }
  decideRequest(raw: z.infer<typeof decisionInput>): RequestRecord {
    this.require("program_manager");
    const { request_id, decision } = decisionInput.parse(raw);
    return this.transaction(() => {
      const request = this.getRequest({ request_id });
      const next = decision === "approve" ? "Approved" : "Rejected";
      if (
        request.state === next ||
        (decision === "approve" && request.state === "Paid")
      )
        return request;
      if (request.state !== "Pending")
        throw new DomainError(
          "INVALID_STATE",
          "Only Pending requests may receive this decision.",
        );
      if (
        next === "Approved" &&
        this.fundingSummary({ fund_id: request.fund_id }).available_cents <
          request.amount_cents
      )
        throw new DomainError(
          "INSUFFICIENT_FUNDS",
          "Available funding is insufficient.",
        );
      this.db
        .prepare("UPDATE requests SET state=? WHERE id=? AND nonprofit_id=?")
        .run(next, request_id, this.identity.nonprofit_id);
      return this.getRequest({ request_id });
    });
  }
  recordPayment(raw: z.infer<typeof requestInput>): {
    request: RequestRecord;
    payment: Payment;
  } {
    this.require("finance");
    const { request_id } = requestInput.parse(raw);
    return this.transaction(() => {
      const request = this.getRequest({ request_id });
      if (request.state !== "Approved" && request.state !== "Paid")
        throw new DomainError(
          "INVALID_STATE",
          "Only Approved requests can be paid.",
        );
      if (request.state === "Approved") {
        this.db
          .prepare("INSERT INTO payments VALUES (?,?,?,?,?)")
          .run(
            randomUUID(),
            request_id,
            this.identity.nonprofit_id,
            this.identity.id,
            new Date().toISOString(),
          );
        this.db
          .prepare(
            "UPDATE requests SET state='Paid' WHERE id=? AND nonprofit_id=?",
          )
          .run(request_id, this.identity.nonprofit_id);
      }
      const payment = this.db
        .prepare("SELECT * FROM payments WHERE request_id=? AND nonprofit_id=?")
        .get(request_id, this.identity.nonprofit_id) as Payment | undefined;
      if (!payment) throw new Error("Inconsistent payment state");
      return { request: this.getRequest({ request_id }), payment };
    });
  }
}
