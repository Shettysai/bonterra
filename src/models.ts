import { z } from "zod";
// SQLite text must round-trip exactly for immutable payloads and retry keys.
// Spell out surrogate pairs so the exported JSON Schema needs no regex flags.
const text = z
  .string()
  .regex(
    /^(?:[^\u0000\uD800-\uDFFF]|[\uD800-\uDBFF][\uDC00-\uDFFF])*$/,
    "Text must not contain NUL or unpaired surrogate characters.",
  );
export const id = text.min(1).max(100);
export const state = z.enum(["Pending", "Approved", "Rejected", "Paid"]);
export const empty = z.object({}).strict();
export const createInput = z
  .object({
    participant_id: id,
    fund_id: id,
    purpose: text.trim().min(1).max(500),
    amount_cents: z.number().int().min(1).max(100000000),
    operation_key: id,
  })
  .strict();
export const requestInput = z.object({ request_id: id }).strict();
export const decisionInput = requestInput
  .extend({ decision: z.enum(["approve", "reject"]) })
  .strict();
export const summaryInput = z.object({ fund_id: id }).strict();
export const listInput = z.object({ state: state.optional() }).strict();
export const requestSchema = z
  .object({
    id,
    nonprofit_id: id,
    participant_id: id,
    fund_id: id,
    creator_id: id,
    purpose: z.string(),
    amount_cents: z.number().int(),
    state,
    operation_key: id,
    created_at: z.string(),
  })
  .strict();
export const fundSchema = z
  .object({
    id,
    nonprofit_id: id,
    name: z.string(),
    allocation_cents: z.number().int(),
    currency: z.literal("USD"),
    committed_cents: z.number().int(),
    paid_cents: z.number().int(),
    available_cents: z.number().int(),
  })
  .strict();
export const participantSchema = z
  .object({ id, nonprofit_id: id, name: z.string() })
  .strict();
export const paymentSchema = z
  .object({
    id,
    request_id: id,
    nonprofit_id: id,
    recorded_by: id,
    paid_at: z.string(),
  })
  .strict();
export const errorSchema = z
  .object({
    code: z.enum([
      "FORBIDDEN",
      "NOT_FOUND",
      "CONFLICT",
      "INVALID_STATE",
      "INSUFFICIENT_FUNDS",
      "STORAGE_ERROR",
    ]),
    message: z.string(),
  })
  .strict();
export function envelope<T extends z.ZodTypeAny>(data: T) {
  return z
    .object({ ok: z.literal(true), data, error: z.null() })
    .strict()
    .or(
      z
        .object({ ok: z.literal(false), data: z.null(), error: errorSchema })
        .strict(),
    );
}
export type RequestRecord = z.infer<typeof requestSchema>;
export type Fund = z.infer<typeof fundSchema>;
export type Payment = z.infer<typeof paymentSchema>;
