import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { scopedDb } from "@sector/db";
import { authenticate, requireRole, logSecurityEvent } from "../auth/middleware.js";
import { addonsFor, requireAddon } from "../auth/addons.js";
import { ADDONS, ADDON_INFO, ADDON_PRICES, addonRequiredMessage } from "@sector/shared/addons";
import { normalizePlan, PLAN_NAMES } from "@sector/shared/plans";
import {
  INDICATOR_KINDS, INDICATOR_UNITS, LIMITS, MAX_REPORT_MONTHS, SCHEDULE_VII, isScheduleViiCode, monthsBetween, parseMonth, parseValue,
  summarizeProgrammes, type ImpactSnapshot, type IndicatorUnit,
} from "@sector/shared/impact";
import type { ReportQueue } from "./reports.js";

// Impact and donor reporting add-ons (docs/plans/build-plan-branded-report-addons-media-2026-12-19.md, section 2).
// Every query goes through scopedDb(request.auth.organizationId); every id from a path or body is looked up
// with that organization, so another organization's id answers 404. Owners and staff write; viewers read.
// Only an owner marks a result as reviewed (feature-spec-fundraising-and-donor-reporting.md: owners review evidence).

const DAILY_REPORT_LIMIT = 10;
// Same policy as website reports: self-contained HTML from the worker, no scripts.
const REPORT_CSP = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox";

const notFound = (reply: FastifyReply, what: string) => reply.status(404).send({ error: "not_found", message: `${what} not found.` });
const invalid = (reply: FastifyReply, message: string) => reply.status(400).send({ error: "invalid_input", message });
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const csrArea = z.string().nullable().optional().refine((v) => v == null || isScheduleViiCode(v), "Unknown CSR area.");
const num = (v: string | null) => (v === null ? null : Number(v));

function period(query: unknown): { from: string; to: string; months: string[] } | { error: string } {
  const q = (query ?? {}) as { from?: unknown; to?: unknown };
  const from = parseMonth(q.from), to = parseMonth(q.to);
  if (!from || !to) return { error: "Choose a start and end month, for example 2026-04 to 2026-09. Months cannot be in the future." };
  const months = monthsBetween(from, to);
  if (!months) return { error: `Choose an end month after the start month, at most ${MAX_REPORT_MONTHS} months apart.` };
  return { from, to, months };
}

async function snapshotData(organizationId: string, from: string, to: string, months: string[], programIds?: string[]) {
  const db = scopedDb(organizationId);
  const [org, profile, allProgrammes] = await Promise.all([db.organization.get(), db.organizationProfile.get(), db.impact.programs.list()]);
  const programmes = programIds ? allProgrammes.filter((p) => programIds.includes(p.id)) : allProgrammes;
  const [indicators, results] = await Promise.all([db.impact.indicators.list(programmes.map((p) => p.id)), db.impact.results.list(from, to)]);
  const summaries = summarizeProgrammes(
    org?.name ?? "Your organization",
    programmes.map((p) => ({ id: p.id, name: p.name, description: p.description, csrArea: p.csrArea })),
    indicators.map((i) => ({ id: i.id, programId: i.programId, name: i.name, kind: i.kind as never, unit: i.unit as never, target: num(i.target), measurementMethod: i.measurementMethod })),
    results.map((r) => ({ indicatorId: r.indicatorId, month: r.month, value: Number(r.value), sourceLabel: r.sourceLabel, reviewed: !!r.reviewedAt })),
    months,
  );
  return { org, profile, programmes, summaries, missing: programIds ? programIds.filter((id) => !programmes.some((p) => p.id === id)) : [] };
}

function configuredPrice(addon: keyof typeof ADDON_PRICES) {
  const price = (cycle: string) => {
    const value = process.env[(addon + "_" + cycle + "_INR").toUpperCase()];
    return value && /^\d+$/.test(value) && Number(value) > 0 && Number.isSafeInteger(Number(value)) ? Number(value) : null;
  };
  return { monthly: price("monthly"), annual: price("annual") };
}

export async function registerImpactRoutes(app: FastifyInstance, queue: ReportQueue): Promise<void> {
  const write = [authenticate, requireRole(["owner", "staff"])];
  const read = [authenticate, requireAddon("impact_reporting")];
  const writeImpact = [...write, requireAddon("impact_reporting")];

  // Which add-ons exist and which this organization has. Prices are placeholders until the founder sets them.
  app.get("/addons", { preHandler: authenticate }, async (req) => {
    const db = scopedDb(req.auth!.organizationId);
    const [org, grants, active] = await Promise.all([db.organization.get(), db.addons.list(), addonsFor(req.auth!.organizationId)]);
    const plan = normalizePlan(org?.plan);
    return {
      plan, planName: PLAN_NAMES[plan],
      addons: ADDONS.map((a) => {
        const g = grants.find((x) => x.addon === a);
        return { addon: a, ...ADDON_INFO[a], price: configuredPrice(a), active: active.has(a), activeFrom: g?.activeFrom ?? null, expiresAt: g?.expiresAt ?? null };
      }),
      csrAreas: SCHEDULE_VII,
    };
  });

  // ---- Programmes and indicators ----
  app.get("/impact/programs", { preHandler: read }, async (req) => {
    const db = scopedDb(req.auth!.organizationId);
    const programmes = await db.impact.programs.list();
    const indicators = await db.impact.indicators.list(programmes.map((p) => p.id));
    return programmes.map((p) => ({ ...p, indicators: indicators.filter((i) => i.programId === p.id).map((i) => ({ ...i, target: num(i.target) })) }));
  });

  app.post("/impact/programs", { preHandler: writeImpact }, async (req, reply) => {
    const p = z.object({ name: text(LIMITS.name), description: optionalText(LIMITS.description), csrArea }).strict().safeParse(req.body);
    if (!p.success) return invalid(reply, "Give the programme a name (up to 120 characters). The CSR area must be one from the list.");
    const db = scopedDb(req.auth!.organizationId);
    if ((await db.impact.programs.count()) >= LIMITS.programmes) return reply.status(409).send({ error: "too_many_programmes", message: `You can have up to ${LIMITS.programmes} active programmes. Archive one first.` });
    const row = await db.impact.programs.create({ name: p.data.name, description: p.data.description, csrArea: p.data.csrArea ?? null, createdBy: req.auth!.userId });
    return reply.status(201).send(row);
  });

  app.patch("/impact/programs/:id", { preHandler: writeImpact }, async (req, reply) => {
    const p = z.object({ name: text(LIMITS.name).optional(), description: optionalText(LIMITS.description), csrArea, archived: z.boolean().optional() }).strict().safeParse(req.body);
    if (!p.success) return invalid(reply, "Check the programme details.");
    const { archived, ...rest } = p.data;
    const set: Record<string, unknown> = {};
    if (rest.name !== undefined) set.name = rest.name;
    if ((req.body as Record<string, unknown>).description !== undefined) set.description = rest.description;
    if (rest.csrArea !== undefined) set.csrArea = rest.csrArea;
    if (archived !== undefined) set.archivedAt = archived ? new Date() : null;
    const row = await scopedDb(req.auth!.organizationId).impact.programs.update((req.params as { id: string }).id, set);
    return row ?? notFound(reply, "Programme");
  });

  app.post("/impact/programs/:id/indicators", { preHandler: writeImpact }, async (req, reply) => {
    const p = z.object({
      name: text(LIMITS.name), kind: z.enum(INDICATOR_KINDS), unit: z.enum(INDICATOR_UNITS),
      target: z.union([z.string(), z.number()]).nullable().optional(), measurementMethod: optionalText(LIMITS.method),
    }).strict().safeParse(req.body);
    if (!p.success) return invalid(reply, "Give the indicator a name, a kind (activity, output or outcome) and a unit (count, rupees or percent).");
    if (p.data.kind === "outcome" && !p.data.measurementMethod) return invalid(reply, "Say how this outcome is measured, for example \"reading test at the end of each term\".");
    let target: string | null = null;
    if (p.data.target !== undefined && p.data.target !== null && p.data.target !== "") {
      const t = parseValue(p.data.unit, p.data.target);
      if ("error" in t) return invalid(reply, `Target: ${t.error}`);
      target = t.value;
    }
    const db = scopedDb(req.auth!.organizationId);
    const programId = (req.params as { id: string }).id;
    if (!(await db.impact.programs.get(programId))) return notFound(reply, "Programme");
    if ((await db.impact.indicators.countFor(programId)) >= LIMITS.indicatorsPerProgramme) return reply.status(409).send({ error: "too_many_indicators", message: `A programme can have up to ${LIMITS.indicatorsPerProgramme} indicators.` });
    const row = await db.impact.indicators.create({ programId, name: p.data.name, kind: p.data.kind, unit: p.data.unit, target, measurementMethod: p.data.measurementMethod });
    return row ? reply.status(201).send({ ...row, target: num(row.target) }) : notFound(reply, "Programme");
  });

  app.patch("/impact/indicators/:id", { preHandler: writeImpact }, async (req, reply) => {
    const p = z.object({ name: text(LIMITS.name).optional(), target: z.union([z.string(), z.number()]).nullable().optional(), measurementMethod: optionalText(LIMITS.method), archived: z.boolean().optional() }).strict().safeParse(req.body);
    if (!p.success) return invalid(reply, "Check the indicator details.");
    const db = scopedDb(req.auth!.organizationId);
    const id = (req.params as { id: string }).id;
    const current = await db.impact.indicators.get(id);
    if (!current) return notFound(reply, "Indicator");
    const set: Record<string, unknown> = {};
    if (p.data.name !== undefined) set.name = p.data.name;
    if (p.data.target !== undefined) {
      if (p.data.target === null || p.data.target === "") set.target = null;
      else { const t = parseValue(current.unit as IndicatorUnit, p.data.target); if ("error" in t) return invalid(reply, `Target: ${t.error}`); set.target = t.value; }
    }
    if ((req.body as Record<string, unknown>).measurementMethod !== undefined) {
      if (current.kind === "outcome" && !p.data.measurementMethod) return invalid(reply, "An outcome needs a measurement method.");
      set.measurementMethod = p.data.measurementMethod;
    }
    if (p.data.archived !== undefined) set.archivedAt = p.data.archived ? new Date() : null;
    const row = await db.impact.indicators.update(id, set);
    return row ? { ...row, target: num(row.target) } : notFound(reply, "Indicator");
  });

  // ---- Monthly results ----
  app.get("/impact/results", { preHandler: read }, async (req, reply) => {
    const per = period(req.query);
    if ("error" in per) return invalid(reply, per.error);
    const rows = await scopedDb(req.auth!.organizationId).impact.results.list(per.from, per.to);
    return rows.map((r) => ({ ...r, value: Number(r.value), reviewed: !!r.reviewedAt }));
  });

  app.put("/impact/indicators/:id/results/:month", { preHandler: writeImpact }, async (req, reply) => {
    const { id, month: rawMonth } = req.params as { id: string; month: string };
    const month = parseMonth(rawMonth);
    if (!month) return invalid(reply, "Choose a month like 2026-11. It cannot be in the future.");
    const p = z.object({ value: z.union([z.string(), z.number()]), sourceLabel: text(LIMITS.sourceLabel), note: optionalText(LIMITS.note) }).strict().safeParse(req.body);
    if (!p.success) return invalid(reply, "Enter the value and where it comes from, for example \"Centre attendance register\".");
    const db = scopedDb(req.auth!.organizationId);
    const indicator = await db.impact.indicators.get(id);
    if (!indicator || indicator.archivedAt) return notFound(reply, "Indicator");
    const v = parseValue(indicator.unit as IndicatorUnit, p.data.value);
    if ("error" in v) return invalid(reply, v.error);
    const row = await db.impact.results.save({ indicatorId: id, month, value: v.value, sourceLabel: p.data.sourceLabel, note: p.data.note, enteredBy: req.auth!.userId });
    if (!row) return notFound(reply, "Indicator");
    return { ...row, value: Number(row.value), reviewed: false };
  });

  app.post("/impact/results/:id/review", { preHandler: [authenticate, requireRole(["owner"]), requireAddon("impact_reporting")] }, async (req, reply) => {
    const auth = req.auth!;
    const row = await scopedDb(auth.organizationId).impact.results.review((req.params as { id: string }).id, auth.userId);
    if (!row) return notFound(reply, "Result");
    await logSecurityEvent({ organizationId: auth.organizationId, userId: auth.userId, action: "impact_result_reviewed", result: "success", detail: row.id });
    return { ...row, value: Number(row.value), reviewed: true };
  });

  app.delete("/impact/results/:id", { preHandler: writeImpact }, async (req, reply) => {
    const row = await scopedDb(req.auth!.organizationId).impact.results.remove((req.params as { id: string }).id);
    return row ? reply.status(204).send() : notFound(reply, "Result");
  });

  // Charts and the short story for the dashboard: reviewed results only; missing months are null.
  app.get("/impact/summary", { preHandler: read }, async (req, reply) => {
    const per = period(req.query);
    if ("error" in per) return invalid(reply, per.error);
    const { summaries } = await snapshotData(req.auth!.organizationId, per.from, per.to, per.months);
    return { from: per.from, to: per.to, months: per.months, programmes: summaries };
  });

  // ---- Impact and donor report PDFs (BullMQ "report" queue, job name "impact-report") ----
  app.post("/impact/reports", { preHandler: writeImpact, config: { rateLimit: { max: 20, timeWindow: "1 hour" } } }, async (req, reply) => {
    const p = z.object({
      kind: z.enum(["impact", "donor"]), template: z.enum(["general", "csr"]).default("general"),
      from: z.string(), to: z.string(), programIds: z.array(z.string().max(64)).min(1).max(LIMITS.programmes).optional(),
      funderName: optionalText(LIMITS.name), amountSanctioned: z.union([z.string(), z.number()]).nullable().optional(), amountUtilised: z.union([z.string(), z.number()]).nullable().optional(),
    }).strict().safeParse(req.body);
    if (!p.success) return invalid(reply, "Choose the report type and period.");
    const d = p.data;
    const auth = req.auth!;
    if (d.kind === "impact" && (d.template !== "general" || d.funderName || d.amountSanctioned != null || d.amountUtilised != null)) return invalid(reply, "Funder details and the CSR template are for donor reports.");
    if (d.kind === "donor") {
      if (!(await addonsFor(auth.organizationId)).has("donor_reporting")) {
        const org = await scopedDb(auth.organizationId).organization.get();
        return reply.status(403).send({ error: "addon_required", addon: "donor_reporting", message: addonRequiredMessage("donor_reporting", org?.plan) });
      }
      if (!d.funderName) return invalid(reply, "Enter the funder's name.");
    }
    const money = (v: string | number | null | undefined, label: string): { value: number | null } | { error: string } => {
      if (v === undefined || v === null || v === "") return { value: null };
      const r = parseValue("inr", v);
      return "error" in r ? { error: `${label}: ${r.error}` } : { value: Number(r.value) };
    };
    const sanctioned = money(d.amountSanctioned, "Amount sanctioned"), utilised = money(d.amountUtilised, "Amount used");
    if ("error" in sanctioned) return invalid(reply, sanctioned.error);
    if ("error" in utilised) return invalid(reply, utilised.error);
    const per = period({ from: d.from, to: d.to });
    if ("error" in per) return invalid(reply, per.error);

    const db = scopedDb(auth.organizationId);
    const { org, profile, summaries, missing } = await snapshotData(auth.organizationId, per.from, per.to, per.months, d.programIds);
    if (missing.length) return notFound(reply, "Programme");
    if (!summaries.length) return reply.status(409).send({ error: "no_programmes", message: "Add a programme and its results before creating a report." });
    if (!summaries.some((s) => s.indicators.some((i) => i.total !== null))) return reply.status(409).send({ error: "no_reviewed_results", message: "There are no reviewed results in this period yet. An owner needs to review the results first." });
    if (d.template === "csr" && summaries.some((s) => !s.csrArea)) return reply.status(409).send({ error: "csr_area_missing", message: "Choose a CSR area (Schedule VII) for every programme in this report first." });
    if ((await db.impact.reports.activeCount()) > 0) return reply.status(409).send({ error: "report_in_progress", message: "A report is already being prepared." });
    if ((await db.impact.reports.countSince(new Date(Date.now() - 86_400_000))) >= DAILY_REPORT_LIMIT) return reply.status(429).send({ error: "daily_limit", message: `You can create up to ${DAILY_REPORT_LIMIT} reports a day.` });

    const snapshot: ImpactSnapshot = {
      version: 1, kind: d.kind, template: d.template, organizationName: org?.name ?? "Your organization",
      csr1RegistrationNo: profile?.csr1RegistrationNo ?? null, from: per.from, to: per.to, months: per.months, programmes: summaries,
      funder: d.kind === "donor" ? { name: d.funderName!, amountSanctioned: sanctioned.value, amountUtilised: utilised.value } : null,
      generatedAt: new Date().toISOString(),
    };
    const report = await db.impact.reports.create({ kind: d.kind, template: d.template, periodFrom: per.from, periodTo: per.to, params: { programIds: d.programIds ?? null }, snapshot, createdBy: auth.userId });
    try {
      await queue.add({ reportId: report.id, organizationId: auth.organizationId, kind: "impact" });
    } catch (err) {
      req.log.error({ err }, "could not queue impact report");
      await db.impact.reports.update(report.id, { status: "failed", error: "Could not start the report. Try again in a few minutes.", finishedAt: new Date() });
      return reply.status(503).send({ error: "queue_unavailable", message: "Could not start the report. Try again in a few minutes." });
    }
    return reply.status(202).send(report);
  });

  app.get("/impact/reports", { preHandler: read }, async (req) => scopedDb(req.auth!.organizationId).impact.reports.list());

  app.get("/impact/reports/:id", { preHandler: read }, async (req, reply) => {
    const row = await scopedDb(req.auth!.organizationId).impact.reports.findById((req.params as { id: string }).id);
    if (!row) return notFound(reply, "Report");
    const { snapshot: _snapshot, ...rest } = row;
    return rest;
  });

  app.get("/impact/reports/:id/html", { preHandler: read }, async (req, reply) => {
    const html = await scopedDb(req.auth!.organizationId).impact.reports.html((req.params as { id: string }).id);
    if (!html) return notFound(reply, "Report");
    return reply.header("content-security-policy", REPORT_CSP).header("x-content-type-options", "nosniff").header("cache-control", "private, no-store").type("text/html; charset=utf-8").send(html);
  });

  app.get("/impact/reports/:id/pdf", { preHandler: read }, async (req, reply) => {
    const row = await scopedDb(req.auth!.organizationId).impact.reports.pdf((req.params as { id: string }).id);
    if (!row?.pdf) return notFound(reply, "Report");
    const name = `sector-${row.kind}-report-${row.periodTo}.pdf`.replace(/[^a-zA-Z0-9.-]/g, "-");
    return reply.header("content-disposition", `attachment; filename="${name}"`).header("cache-control", "private, no-store").type("application/pdf").send(row.pdf);
  });
}
