#!/usr/bin/env node
// SEctOr MCP server: STUB. Design: docs/specs/mcp-server.md.
//
// A dependency-free stdio MCP server that lists the planned tools with their input
// schemas, so the catalogue can be reviewed in a real client (Claude Desktop or
// Claude Code), and answers every call with "not implemented yet". It reads no
// data and calls no API. When it is implemented, each tool calls one apps/api route
// with the user's token; it must never get a DATABASE_URL.
//
// Try it:
//   claude mcp add sector-stub -- node tools/mcp-server/server.mjs
//   node tools/mcp-server/server.mjs < tools/mcp-server/smoke.jsonl
import { createInterface } from "node:readline";

const SERVER = { name: "sector", version: "0.0.1-stub" };
const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

const str = (description, extra = {}) => ({ type: "string", description, ...extra });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const read = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

// Read and draft only. Approve, publish, remediate, restore, spend, delete and invite
// are left out on purpose (spec, guardrail 2), not merely permission-checked.
const TOOLS = [
  { name: "run_free_audit", title: "Run a free audit", route: "POST /audit",
    description: "Run SEctOr's free 7-check visibility audit on a public website and return the score and findings.",
    inputSchema: obj({ url: str("Website address, e.g. https://example.org") }, ["url"]),
    annotations: { ...read, openWorldHint: true } },
  { name: "list_audits", title: "List audits", route: "GET /audits",
    description: "List this organization's saved audits, newest first.", inputSchema: obj({}), annotations: read },
  { name: "get_audit", title: "Get an audit", route: "GET /audits/:id",
    description: "One audit with its findings, severity and suggested fixes.",
    inputSchema: obj({ id: str("Audit id from list_audits") }, ["id"]), annotations: read },
  { name: "list_reports", title: "List full reports", route: "GET /reports",
    description: "List this organization's full reports.", inputSchema: obj({}), annotations: read },
  { name: "get_report", title: "Get a full report", route: "GET /reports/:id",
    description: "One full report as structured data (not the PDF).",
    inputSchema: obj({ id: str("Report id from list_reports") }, ["id"]), annotations: read },
  { name: "get_organization_profile", title: "Get organization profile", route: "GET /organization/profile",
    description: "The organization's name, cause areas and locations.", inputSchema: obj({}), annotations: read },
  { name: "get_calendar", title: "Get content calendar", route: "GET /calendar, GET /calendar/plan",
    description: "Planned content, plus SEctOr's suggested plan for the next 1 or 3 months.",
    inputSchema: obj({
      start: str("First day of the plan, YYYY-MM-DD (default: today)", { pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
      months: str("Plan length", { enum: ["1", "3"] }),
    }), annotations: read },
  { name: "list_content", title: "List content", route: "GET /content",
    description: "Content items with title, channel, status and dates. Never includes people featured or consent data.",
    inputSchema: obj({}), annotations: read },
  { name: "get_content", title: "Get content item", route: "GET /content/:id",
    description: "One content item's title, channel, status and draft text. Never includes people featured or consent data.",
    inputSchema: obj({ id: str("Content id from list_content") }, ["id"]), annotations: read },
  { name: "list_remediations", title: "List website fixes", route: "GET /remediations",
    description: "Fixes SEctOr applied to the organization's website, read only.", inputSchema: obj({}), annotations: read },
  // Mirrors apps/api/src/routes/content.ts draftInput. beneficiaryRefs is never sent over MCP:
  // people featured (and their consent) are added by a person in SEctOr, not by the model.
  { name: "create_content_draft", title: "Create a content draft", route: "POST /content",
    description: "Save a draft into SEctOr's review queue. It is not published or scheduled; a person approves it in SEctOr. Only for drafts that name, show or quote no beneficiary.",
    inputSchema: obj({
      requestId: str("Client-generated id; repeating it returns the same draft"),
      kind: str("Type of content", { enum: ["case_study", "social_post", "quote"] }),
      title: str("Working title", { minLength: 3, maxLength: 120 }),
      body: str("Draft text", { minLength: 3, maxLength: 20000 }),
      facts: { type: "array", items: { type: "string", maxLength: 1000 }, minItems: 1, maxItems: 20, description: "Source facts the draft relies on, for the reviewer to check" },
      noBeneficiaryIdentified: { type: "boolean", const: true, description: "Must be true: the draft names, shows or quotes no beneficiary" },
    }, ["requestId", "kind", "title", "body", "facts", "noBeneficiaryIdentified"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  // Mirrors apps/api/src/routes/calendar.ts fields + contentAssetId.
  { name: "add_calendar_entry", title: "Add a calendar slot", route: "POST /calendar",
    description: "Put an existing draft on the content calendar. It does not schedule a post on any platform.",
    inputSchema: obj({
      contentAssetId: str("Draft id from create_content_draft or list_content"),
      date: str("YYYY-MM-DD", { pattern: "^\\d{4}-\\d{2}-\\d{2}$" }),
      channel: str("Channel", { enum: ["facebook", "instagram", "email", "website", "linkedin"] }),
      objective: str("What this slot should achieve", { minLength: 3, maxLength: 300 }),
      assignee: str("Person responsible", { minLength: 1, maxLength: 120 }),
    }, ["contentAssetId", "date", "channel", "objective", "assignee"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } },
];

function handle(msg) {
  const { id, method, params } = msg;
  switch (method) {
    case "initialize": {
      const asked = params?.protocolVersion;
      return { id, result: {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: "SEctOr stub: tools are listed for review and every call returns 'not implemented'. SEctOr tools only read data or save drafts for human approval; they never publish.",
      } };
    }
    case "ping": return { id, result: {} };
    case "tools/list":
      return { id, result: { tools: TOOLS.map(({ route, ...t }) => t) } };
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return { id, error: { code: -32602, message: `Unknown tool: ${params?.name}` } };
      return { id, result: { isError: true, content: [{ type: "text",
        text: `${tool.name} is not implemented yet. When built it will call ${tool.route} on the SEctOr API with your token. See docs/specs/mcp-server.md.` }] } };
    }
    default:
      if (id === undefined) return null; // notifications (e.g. notifications/initialized) get no reply
      return { id, error: { code: -32601, message: `Method not found: ${method}` } };
  }
}

{
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch {
      process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n");
      return;
    }
    const reply = handle(msg);
    if (reply) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...reply }) + "\n");
  });
}
