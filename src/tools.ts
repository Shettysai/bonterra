import { z } from "zod";
import { Assistance, DomainError } from "./service.js";
import * as m from "./models.js";
import type { Tool, CallToolResult } from "@modelcontextprotocol/sdk/types.js";

const definitions = {
  list_participants: {
    description:
      "List participants in the caller nonprofit. All staff roles; read only.",
    input: m.empty,
    output: z.object({ participants: z.array(m.participantSchema) }),
  },
  list_funds: {
    description:
      "List funds and exact USD cent balances in the caller nonprofit. All staff roles; read only.",
    input: m.empty,
    output: z.object({ funds: z.array(m.fundSchema) }),
  },
  create_request: {
    description:
      "Case workers only: create an immutable Pending assistance request; no reservation. Retry with the same operation_key and payload to recover the original request.",
    input: m.createInput,
    output: m.requestSchema,
  },
  decide_request: {
    description:
      "Program managers only: approve (atomically reserve full funding) or reject a Pending request. Same decision retries succeed without additional effects; approve after Paid returns Paid.",
    input: m.decisionInput,
    output: m.requestSchema,
  },
  record_payment: {
    description:
      "Finance only: record a simulated full payment for an Approved request. Atomic; retries return the original payment. Does not reduce available funding again.",
    input: m.requestInput,
    output: z.object({ request: m.requestSchema, payment: m.paymentSchema }),
  },
  get_request: {
    description:
      "Retrieve one request in the caller nonprofit. All staff roles; read only.",
    input: m.requestInput,
    output: m.requestSchema,
  },
  list_requests: {
    description:
      "List requests in the caller nonprofit, optionally by state. All staff roles; read only.",
    input: m.listInput,
    output: z.object({ requests: z.array(m.requestSchema) }),
  },
  funding_summary: {
    description:
      "Retrieve allocation, committed, paid and available USD cents for one fund in the caller nonprofit. All staff roles; read only.",
    input: m.summaryInput,
    output: m.fundSchema,
  },
};
export type ToolName = keyof typeof definitions;
export function discoverTools(): Tool[] {
  return Object.entries(definitions).map(([name, d]) => ({
    name,
    description: d.description,
    inputSchema: z.toJSONSchema(d.input) as Tool["inputSchema"],
    outputSchema: {
      ...z.toJSONSchema(m.envelope(d.output)),
      type: "object",
    } as Tool["outputSchema"],
    annotations: {
      readOnlyHint: [
        "list_participants",
        "list_funds",
        "get_request",
        "list_requests",
        "funding_summary",
      ].includes(name),
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }));
}
export function invoke(
  service: Assistance,
  name: string,
  args: unknown,
): CallToolResult {
  const definition = Object.hasOwn(definitions, name)
    ? definitions[name as ToolName]
    : undefined;
  if (!definition)
    return {
      isError: true,
      content: [{ type: "text", text: "Unknown tool." }],
    };
  const input = definition.input.safeParse(args);
  if (!input.success)
    return {
      isError: true,
      content: [
        { type: "text", text: `Invalid input: ${input.error.message}` },
      ],
    };
  let result: unknown;
  try {
    switch (name as ToolName) {
      case "list_participants":
        result = service.listParticipants();
        break;
      case "list_funds":
        result = service.listFunds();
        break;
      case "create_request":
        result = service.createRequest(m.createInput.parse(input.data));
        break;
      case "decide_request":
        result = service.decideRequest(m.decisionInput.parse(input.data));
        break;
      case "record_payment":
        result = service.recordPayment(m.requestInput.parse(input.data));
        break;
      case "get_request":
        result = service.getRequest(m.requestInput.parse(input.data));
        break;
      case "list_requests":
        result = service.listRequests(m.listInput.parse(input.data));
        break;
      case "funding_summary":
        result = service.fundingSummary(m.summaryInput.parse(input.data));
        break;
    }
    const structuredContent = m
      .envelope(definition.output)
      .parse({ ok: true, data: result, error: null });
    return {
      content: [{ type: "text", text: JSON.stringify(structuredContent) }],
      structuredContent,
    };
  } catch (error) {
    if (!(error instanceof DomainError))
      console.error("Tool operation failed:", error);
    const structuredContent = {
      ok: false,
      data: null,
      error:
        error instanceof DomainError
          ? { code: error.code, message: error.message }
          : {
              code: "STORAGE_ERROR",
              message:
                "Could not return the operation result. Retry with the same arguments and operation key.",
            },
    };
    return {
      isError: true,
      content: [{ type: "text", text: JSON.stringify(structuredContent) }],
      structuredContent,
    };
  }
}
