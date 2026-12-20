import { describe, expect, it } from "vitest";
import { PLANS } from "../src/plans.js";
import { workflowReadiness, type ReadinessInput } from "../src/readiness.js";

const input = (): ReadinessInput => ({ plan: "growth", content: { generation: false }, connections: { wordpress: false, emailTool: false }, site: { configured: true, verified: false, wordpressMatches: false }, services: { email: false, credentialStorage: true }, research: { requestsAvailable: false } });
const status = (value: ReadinessInput, id: string) => workflowReadiness(value).find((row) => row.id === id)!.status;

describe("plan and runtime readiness", () => {
  it("keeps every locked workflow locked through all 256 configuration combinations per tier", () => {
    const allowed: Record<string, string[]> = {
      free: ["audit", "guide"],
      starter: ["audit", "wordpress", "report", "research", "guide"],
      growth: ["audit", "content", "calendar", "email", "ai", "wordpress", "report", "visibility_report", "team", "research", "guide"],
      pro: ["audit", "content", "calendar", "email", "peers", "ai", "wordpress", "report", "visibility_report", "team", "research", "guide"],
    };
    for (const plan of PLANS) for (let bits = 0; bits < 256; bits++) {
      const value = input(); value.plan = plan;
      value.content.generation = !!(bits & 1); value.connections.wordpress = !!(bits & 2); value.connections.emailTool = !!(bits & 4);
      value.site.verified = !!(bits & 8); value.site.wordpressMatches = !!(bits & 16); value.services.email = !!(bits & 32);
      value.services.credentialStorage = !!(bits & 64); value.research.requestsAvailable = !!(bits & 128);
      const rows = workflowReadiness(value);
      expect(rows).toHaveLength(12); expect(new Set(rows.map((row) => row.id)).size).toBe(12);
      for (const row of rows) {
        expect(row.included, `${plan}:${row.id}`).toBe(allowed[plan]!.includes(row.id));
        expect(row.status === "locked", `${plan}:${row.id}`).toBe(!row.included);
        expect(["ready", "configured", "setup", "unavailable", "locked"]).toContain(row.status);
      }
    }
  });
  it("follows the live plan table when the API passes one", () => {
    const value = input(); value.features = { peer_comparison: true, social_calendar: false };
    expect(status(value, "peers")).toBe("ready");
    expect(status(value, "calendar")).toBe("locked");
  });
  it("separates provider settings from verified outcomes and preserves manual workflows", () => {
    const value = input(); value.content.generation = true;
    expect(status(value, "ai")).toBe("configured");
    for (const id of ["audit", "content", "calendar", "guide"]) expect(status(value, id)).toBe("ready");
    value.content.generation = false; expect(status(value, "ai")).toBe("setup");
    for (const id of ["content", "calendar"]) expect(status(value, id)).toBe("ready");
  });
  it("requires matching WordPress, credential storage, website verification and email independently", () => {
    const value = input(); value.plan = "pro"; value.connections.wordpress = true;
    expect(status(value, "peers")).toBe("ready");
    expect(status(value, "wordpress")).toBe("setup");
    value.site.wordpressMatches = true; expect(status(value, "wordpress")).toBe("configured");
    value.services.credentialStorage = false; expect(status(value, "wordpress")).toBe("setup");
    expect(status(value, "report")).toBe("setup"); value.site.verified = true; expect(status(value, "report")).toBe("configured");
    expect(status(value, "team")).toBe("setup"); value.services.email = true; expect(status(value, "team")).toBe("configured");
    value.site.configured = false; expect(status(value, "peers")).toBe("setup");
  });
  it("needs both an email tool connection and encrypted storage before campaigns read as connected", () => {
    const value = input(); value.connections.emailTool = true;
    expect(status(value, "email")).toBe("configured");
    value.services.credentialStorage = false; expect(status(value, "email")).toBe("setup");
    value.plan = "starter"; expect(status(value, "email")).toBe("locked");
  });
  it("does not advertise unavailable research as live", () => {
    const value = input(); value.plan = "pro";
    expect(status(value, "research")).toBe("unavailable");
    value.research.requestsAvailable = true; expect(status(value, "research")).toBe("configured");
    value.plan = "free"; expect(status(value, "research")).toBe("locked");
  });
});
