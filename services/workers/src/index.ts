import "./env.js";
import { Worker, Queue, type Job } from "bullmq";
import { Redis } from "ioredis";
import { runAudit } from "@sector/crawler";
import { runAllComplianceChecks, unavailableGateway } from "@sector/ad-grants";
import { runReportJob } from "./report/run.js";
import { renderMediaJob } from "./media/run.js";
import { removeExpiredMedia } from "./media/cleanup.js";
import { runResearchAuditJob } from "./research/run.js";
import { runImpactReportJob } from "./impact/run.js";

// Concurrency is env-controlled per docs/decisions/ADR-0003-hosting-topology.md — do not hardcode.
const connection = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: null });
const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 2);

const auditWorker = new Worker("audit", async (job: Job<{ url: string }>) => runAudit(job.data.url), { connection, concurrency });

// Slice 4: daily Ad Grants compliance sweep. Uses the "unavailable" gateway until Google Ads API
// access is granted, so it reports the truth (failed: GatewayUnavailable) instead of fabricating data.
const adGrantsQueue = new Queue("ad-grants-compliance", { connection });
await adGrantsQueue.upsertJobScheduler("daily-compliance", { pattern: "0 3 * * *" }, { name: "sweep" });
const adGrantsWorker = new Worker("ad-grants-compliance", async () => {
  const res = await runAllComplianceChecks(unavailableGateway); // swap for the real gateway once access exists
  console.log(`ad-grants sweep: checked=${res.checked} failed=${res.failed.length}`);
  return res;
}, { connection, concurrency: 1 });

// Full reports (ADR-0007): Chromium-heavy, so strictly one at a time with a long lock.
// Impact and donor report PDFs share this queue (job name "impact-report"), so only one Chromium runs at a time.
const reportWorker = new Worker("report", async (job: Job<{ reportId: string; auditId: string; organizationId: string }>) =>
  job.name === "media" ? renderMediaJob(job.data.organizationId, job.data.reportId) : job.name === "research-audit" ? runResearchAuditJob({auditId: job.data.auditId, organizationId: job.data.organizationId}) : job.name === "impact-report" ? runImpactReportJob(job.data) : runReportJob(job.data), { connection, concurrency: 1, lockDuration: 10 * 60_000 });

// Media exports are kept for MEDIA_RETENTION_DAYS, checked at startup and then daily.
const sweepMedia = () => removeExpiredMedia().then((n) => { if (n) console.log(`media cleanup: removed ${n}`); }).catch((err: unknown) => console.error("media cleanup failed:", err instanceof Error ? err.message : err));
void sweepMedia();
setInterval(() => void sweepMedia(), 24 * 60 * 60_000).unref();

for (const w of [auditWorker, adGrantsWorker, reportWorker]) w.on("failed", (job, err) => console.error(`Job ${job?.id} (${w.name}) failed:`, err.message));
console.log(`Worker started. concurrency=${concurrency}. Queues: audit, ad-grants-compliance (daily 03:00), report (1 at a time).`);

process.on("SIGTERM", async () => { await Promise.all([auditWorker.close(), adGrantsWorker.close(), reportWorker.close(), adGrantsQueue.close()]); process.exit(0); });
