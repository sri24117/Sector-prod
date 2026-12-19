import { describe, it, expect, afterAll, vi } from "vitest";
import { pool } from "@sector/db";
import { buildApp } from "../src/app.js";

// Uptime monitors watch /health, so it must fail when the database does,
// not just when the process is gone.
afterAll(async () => { await pool.end(); });

describe("GET /health", () => {
  it("is ok when the database answers", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "ok", database: "ok" });
    await app.close();
  });

  it("returns 503 when the database is unreachable", async () => {
    const spy = vi.spyOn(pool, "query").mockRejectedValueOnce(new Error("ECONNREFUSED") as never);
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: "degraded", database: "unreachable" });
    expect(JSON.stringify(res.json())).not.toContain("ECONNREFUSED");
    spy.mockRestore();
    await app.close();
  });
});

describe("GET /health/ready", () => {
  it("is ready when every committed migration is applied", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health/ready" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "ready", migrations: { pending: [] } });
    await app.close();
  });

  it("returns 503 and names the missing migrations when the database is behind", async () => {
    const spy = vi.spyOn(pool, "query").mockResolvedValueOnce({ rows: [] } as never);
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health/ready" });
    expect(res.statusCode).toBe(503);
    const body = res.json() as { status: string; migrations: { applied: number; pending: string[] } };
    expect(body.status).toBe("migrations_pending");
    expect(body.migrations.applied).toBe(0);
    expect(body.migrations.pending[0]).toMatch(/^0000_/);
    spy.mockRestore();
    await app.close();
  });

  it("returns 503 without leaking the error when the database is unreachable", async () => {
    const spy = vi.spyOn(pool, "query").mockRejectedValueOnce(new Error("ECONNREFUSED") as never);
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/health/ready" });
    expect(res.statusCode).toBe(503);
    expect(JSON.stringify(res.json())).not.toContain("ECONNREFUSED");
    spy.mockRestore();
    await app.close();
  });
});
