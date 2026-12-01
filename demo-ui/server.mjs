// Local presentation aid for the interview. Not part of the assignment scope.
// It drives the real MCP server (dist/src/server.js) over stdio, one process per identity,
// and serves a visual control room on http://127.0.0.1:4173.
// Run: npm run build && node demo-ui/server.mjs
import http from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const SERVER = join(ROOT, "dist/src/server.js");
const DB = join(HERE, "data", "demo.sqlite3");
const PORT = Number(process.env.DEMO_PORT ?? 4173);
const IDENTITIES = [
  "bridge-cw",
  "bridge-pm",
  "bridge-fin",
  "harbor-cw",
  "harbor-pm",
  "harbor-fin",
];

if (!existsSync(SERVER)) {
  console.error("dist/src/server.js is missing. Run: npm run build");
  process.exit(1);
}
const { reset } = await import(pathToFileURL(join(ROOT, "dist/src/db.js")).href);
await mkdir(dirname(DB), { recursive: true });
if (!existsSync(DB)) reset(DB);

const baseEnv = Object.fromEntries(
  Object.entries(process.env).filter(([, v]) => v !== undefined),
);
const T0 = performance.now();
const now = () => Math.round((performance.now() - T0) * 10) / 10;

// One MCP connection per key. "bridge-pm#2" is a second, independent process for the same identity.
const clients = new Map();
function getClient(key) {
  if (!clients.has(key)) {
    const identity = key.split("#")[0];
    const client = new Client({ name: "control-room", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [SERVER],
      env: { ...baseEnv, ASSISTANCE_DB: DB, ASSISTANCE_IDENTITY: identity },
      stderr: "inherit",
    });
    const ready = client.connect(transport).then(() => client);
    ready.catch(() => clients.delete(key));
    clients.set(key, { client, ready, transport });
  }
  return clients.get(key).ready;
}
async function closeAll() {
  const all = [...clients.values()];
  clients.clear();
  await Promise.allSettled(all.map((x) => x.client.close()));
}

let seq = 0;
async function call(key, tool, args = {}, sync = false) {
  const client = await getClient(key);
  const t0 = now();
  let res;
  let thrown;
  try {
    res = await client.callTool({ name: tool, arguments: args });
  } catch (e) {
    thrown = String(e?.message ?? e);
  }
  const t1 = now();
  const env = res?.structuredContent;
  const text = res?.content?.find?.((c) => c.type === "text")?.text;
  const ok = !thrown && !res.isError && env?.ok === true;
  return {
    pid: clients.get(key)?.transport?.pid ?? null,
    jsonrpc: { jsonrpc: "2.0", method: "tools/call", params: { name: tool, arguments: args } },
    id: ++seq,
    identity: key.split("#")[0],
    conn: key,
    tool,
    args,
    ok,
    code: ok ? null : (env?.error?.code ?? (thrown ? "TRANSPORT" : "SCHEMA_REJECTED")),
    message: ok ? null : (env?.error?.message ?? thrown ?? text),
    data: ok ? env.data : null,
    raw: thrown ? { error: thrown } : (env ?? res),
    t0,
    t1,
    ms: Math.round((t1 - t0) * 10) / 10,
    sync,
  };
}

async function probeIdentity(identity) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER],
    env: { ...baseEnv, ASSISTANCE_DB: DB, ASSISTANCE_IDENTITY: identity },
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (d) => (stderr += d));
  const client = new Client({ name: "control-room-probe", version: "1.0.0" });
  const t0 = now();
  let ok = false;
  let message;
  try {
    await Promise.race([
      client.connect(transport),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 5000)),
    ]);
    ok = true;
  } catch (e) {
    message = String(e?.message ?? e);
  } finally {
    await client.close().catch(() => {});
  }
  const t1 = now();
  return {
    id: ++seq,
    identity,
    conn: identity,
    tool: "server startup",
    args: { ASSISTANCE_IDENTITY: identity },
    ok,
    code: ok ? null : "STARTUP_REFUSED",
    message: ok
      ? null
      : stderr
          .split("\n")
          .filter((l) => l.trim() && !/ExperimentalWarning|trace-warnings/.test(l))
          .join("\n") || message,
    data: null,
    raw: { connected: ok, stderr: stderr.trim(), clientError: message ?? null },
    t0,
    t1,
    ms: Math.round((t1 - t0) * 10) / 10,
    sync: false,
  };
}

async function state(np, as) {
  const key = IDENTITIES.includes(as) && as.startsWith(np) ? as : `${np}-fin`;
  const [funds, requests, participants] = await Promise.all([
    call(key, "list_funds", {}, true),
    call(key, "list_requests", {}, true),
    call(key, "list_participants", {}, true),
  ]);
  return {
    funds: funds.data?.funds ?? [],
    requests: requests.data?.requests ?? [],
    participants: participants.data?.participants ?? [],
    calls: [funds, requests, participants],
  };
}

async function race(np) {
  const calls = [];
  const before = await call(`${np}-fin`, "funding_summary", { fund_id: `${np}-general` });
  calls.push(before);
  if (!before.ok) return { calls, error: before.message };
  const amount = Math.floor(before.data.available_cents * 0.6);
  if (amount < 1) return { calls, error: "Fund is empty. Reset the demo data first." };
  const ids = [];
  for (const label of ["A", "B"]) {
    const c = await call(`${np}-cw`, "create_request", {
      participant_id: label === "A" ? `${np}-p1` : `${np}-p2`,
      fund_id: `${np}-general`,
      purpose: `Race request ${label}`,
      amount_cents: amount,
      operation_key: randomUUID(),
    });
    calls.push(c);
    if (!c.ok) return { calls, error: c.message };
    ids.push(c.data.id);
  }
  // Warm both connections so process start-up does not skew the race.
  await Promise.all([getClient(`${np}-pm`), getClient(`${np}-pm#2`)]);
  const lanes = await Promise.all([
    call(`${np}-pm`, "decide_request", { request_id: ids[0], decision: "approve" }),
    call(`${np}-pm#2`, "decide_request", { request_id: ids[1], decision: "approve" }),
  ]);
  calls.push(...lanes);
  const after = await call(`${np}-fin`, "funding_summary", { fund_id: `${np}-general` });
  calls.push(after);
  return { calls, amount, before: before.data, after: after.data, lanes };
}

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}
async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw new Error("Body too large");
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}
const npOf = (v) => (v === "harbor" ? "harbor" : "bridge");

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/story" || url.pathname === "/tools")) {
      const file = { "/": "index.html", "/story": "story.html", "/tools": "tools.html" }[url.pathname];
      return send(res, 200, await readFile(join(HERE, file)), "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/api/tools") {
      const client = await getClient("bridge-cw");
      const t0 = now();
      const listed = await client.listTools();
      const t1 = now();
      const entry = {
        id: ++seq, identity: "bridge-cw", conn: "bridge-cw", tool: "tools/list", args: {},
        ok: true, code: null, message: null, data: null,
        raw: { tools: listed.tools.map((t) => t.name) }, t0, t1, ms: Math.round((t1 - t0) * 10) / 10, sync: false,
      };
      return send(res, 200, { tools: listed.tools, calls: [entry] });
    }
    if (req.method === "GET" && url.pathname === "/api/servers") {
      return send(res, 200, { servers: [...clients.entries()].map(([key, x]) => ({ key, pid: x.transport?.pid ?? null })) });
    }
    if (req.method === "GET" && url.pathname === "/api/state") {
      return send(res, 200, await state(npOf(url.searchParams.get("np")), url.searchParams.get("as")));
    }
    if (req.method === "POST" && url.pathname === "/api/call") {
      const { identity, tool, args } = await readBody(req);
      if (!IDENTITIES.includes(identity) || typeof tool !== "string")
        return send(res, 400, { error: "Unknown identity or tool" });
      const entry = await call(identity, tool, args ?? {});
      return send(res, 200, { entry, calls: [entry] });
    }
    if (req.method === "POST" && url.pathname === "/api/probe") {
      const { identity } = await readBody(req);
      if (typeof identity !== "string" || identity.length > 64)
        return send(res, 400, { error: "Bad identity" });
      const entry = await probeIdentity(identity);
      return send(res, 200, { entry, calls: [entry] });
    }
    if (req.method === "POST" && url.pathname === "/api/race") {
      const { np } = await readBody(req);
      return send(res, 200, await race(npOf(np)));
    }
    if (req.method === "POST" && url.pathname === "/api/reset") {
      await closeAll();
      reset(DB);
      return send(res, 200, { ok: true, calls: [] });
    }
    send(res, 404, { error: "Not found" });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: String(e?.message ?? e) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.error(`Control room: http://127.0.0.1:${PORT}  (demo DB: ${DB})`);
});
const shutdown = async () => {
  await closeAll();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
