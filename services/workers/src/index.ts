import "./env.js";
import { describeError } from "@sector/db";
import { Worker, Queue, type Job } from "bullmq";
import { Redis } from "ioredis";
import { runAudit } from "@sector/crawler";
import { runReportJob } from "./report/run.js";
import { renderMediaJob } from "./media/run.js";
import { removeExpiredMedia } from "./media/cleanup.js";
import { runResearchAuditJob } from "./research/run.js";
import { runImpactReportJob } from "./impact/run.js";
import { runMonthlyRefresh } from "./refresh.js";

// Concurrency is env-controlled per docs/decisions/ADR-0003-hosting-topology.md — do not hardcode.
const connection = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: null });
const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 2);

const auditWorker = new Worker("audit", async (job: Job<{ url: string }>) => runAudit(job.data.url), { connection, concurrency });

// Full reports (ADR-0007): Chromium-heavy, so strictly one at a time with a long lock.
// Impact and donor report PDFs share this queue (job name "impact-report"), so only one Chromium runs at a time.
const reportWorker = new Worker("report", async (job: Job<{ reportId: string; auditId: string; organizationId: string }>) =>
  job.name === "media" ? renderMediaJob(job.data.organizationId, job.data.reportId) : job.name === "research-audit" ? runResearchAuditJob({auditId: job.data.auditId, organizationId: job.data.organizationId}) : job.name === "impact-report" ? runImpactReportJob(job.data) : runReportJob(job.data), { connection, concurrency: 1, lockDuration: 10 * 60_000 });

// Media exports are kept for MEDIA_RETENTION_DAYS, checked at startup and then daily.
const sweepMedia = () => removeExpiredMedia().then((n) => { if (n) console.log(`media cleanup: removed ${n}`); }).catch((err: unknown) => console.error("media cleanup failed:", describeError(err)));
void sweepMedia();
setInterval(() => void sweepMedia(), 24 * 60 * 60_000).unref();

// Monthly visibility score for paid plans: a daily sweep re-checks each site once per billing month.
const refreshQueue = new Queue("score-refresh", { connection });
await refreshQueue.upsertJobScheduler("daily-score-refresh", { pattern: "30 3 * * *" }, { name: "sweep" });
const refreshWorker = new Worker("score-refresh", async () => {
  const res = await runMonthlyRefresh();
  console.log(`score refresh: refreshed=${res.refreshed} failed=${res.failed}`);
  return res;
}, { connection, concurrency: 1, lockDuration: 30 * 60_000 });

for (const w of [auditWorker, reportWorker, refreshWorker]) w.on("failed", (job, err) => console.error(`Job ${job?.id} (${w.name}) failed:`, describeError(err)));
console.log(`Worker started. concurrency=${concurrency}. Queues: audit, report (1 at a time), score-refresh (daily 03:30).`);

process.on("SIGTERM", async () => { await Promise.all([auditWorker.close(), reportWorker.close(), refreshWorker.close(), refreshQueue.close()]); process.exit(0); });
