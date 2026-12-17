import { describe, expect, it } from "vitest";
import { PLANS } from "../src/plans.js";
import { workflowReadiness, type ReadinessInput } from "../src/readiness.js";

const input = (): ReadinessInput => ({ plan: "growth", content: { generation: false }, connections: { wordpress: false, postiz: false }, site: { configured: true, verified: false, wordpressMatches: false }, services: { email: false, credentialStorage: true }, adGrants: { fcraConfirmed: false, liveMonitoring: false }, research: { requestsAvailable: false } });
const status = (value: ReadinessInput, id: string) => workflowReadiness(value).find((row) => row.id === id)!.status;

describe("plan and runtime readiness", () => {
  it("keeps every locked workflow locked through all 512 configuration combinations per tier", () => {
    const allowed: Record<string, string[]> = { free: ["audit", "guide"], growth: ["audit", "content", "calendar", "peers", "ai", "wordpress", "report", "team", "research", "guide"], pro: ["audit", "content", "calendar", "peers", "ai", "wordpress", "report", "team", "postiz", "research", "guide"], max: ["audit", "content", "calendar", "peers", "ai", "wordpress", "report", "team", "postiz", "research", "ad_grants", "guide"] };
    allowed.starter = ["audit", "wordpress", "report", "guide"];
    for (const plan of PLANS) for (let bits = 0; bits < 512; bits++) {
      const value = input(); value.plan = plan;
      value.content.generation = !!(bits & 1); value.connections.wordpress = !!(bits & 2); value.connections.postiz = !!(bits & 4);
      value.site.verified = !!(bits & 8); value.site.wordpressMatches = !!(bits & 16); value.services.email = !!(bits & 32);
      value.services.credentialStorage = !!(bits & 64); value.adGrants.fcraConfirmed = !!(bits & 128); value.adGrants.liveMonitoring = !!(bits & 256);
      const rows = workflowReadiness(value);
      expect(rows).toHaveLength(12); expect(new Set(rows.map((row) => row.id)).size).toBe(12);
      for (const row of rows) {
        expect(row.included, `${plan}:${row.id}`).toBe(allowed[plan]!.includes(row.id));
        expect(row.status === "locked", `${plan}:${row.id}`).toBe(!row.included);
        expect(["ready", "configured", "setup", "unavailable", "locked"]).toContain(row.status);
      }
    }
  });
  it("separates provider settings from verified outcomes and preserves manual workflows", () => {
    const value = input(); value.content.generation = true;
    expect(status(value, "ai")).toBe("configured");
    for (const id of ["audit", "content", "calendar", "guide"]) expect(status(value, id)).toBe("ready");
    value.content.generation = false; expect(status(value, "ai")).toBe("setup");
    for (const id of ["content", "calendar"]) expect(status(value, id)).toBe("ready");
  });
  it("requires matching WordPress, credential storage, website verification and email independently", () => {
    const value = input(); value.connections.wordpress = true;
    expect(status(value, "peers")).toBe("ready");
    expect(status(value, "wordpress")).toBe("setup");
    value.site.wordpressMatches = true; expect(status(value, "wordpress")).toBe("configured");
    value.services.credentialStorage = false; expect(status(value, "wordpress")).toBe("setup");
    expect(status(value, "report")).toBe("setup"); value.site.verified = true; expect(status(value, "report")).toBe("configured");
    expect(status(value, "team")).toBe("setup"); value.services.email = true; expect(status(value, "team")).toBe("configured");
    value.site.configured = false; expect(status(value, "peers")).toBe("setup");
  });
  it("does not advertise unavailable research or Ads as live despite plan and FCRA", () => {
    const value = input(); value.plan = "max"; value.adGrants.fcraConfirmed = true;
    expect(status(value, "research")).toBe("unavailable"); expect(status(value, "ad_grants")).toBe("unavailable");
    value.adGrants.liveMonitoring = true; value.adGrants.fcraConfirmed = false; expect(status(value, "ad_grants")).toBe("setup");
    value.adGrants.fcraConfirmed = true; expect(status(value, "ad_grants")).toBe("configured");
    value.research.requestsAvailable = true; expect(status(value, "research")).toBe("configured");
    value.plan = "free"; expect(status(value, "research")).toBe("locked"); expect(status(value, "ad_grants")).toBe("locked");
  });
  it("requires both a connection and encrypted storage for Pro distribution", () => {
    const value = input(); value.plan = "pro"; value.connections.postiz = true;
    expect(status(value, "postiz")).toBe("configured");
    value.services.credentialStorage = false; expect(status(value, "postiz")).toBe("setup");
    value.plan = "growth"; expect(status(value, "postiz")).toBe("locked");
  });
});
