import "../env.js";
import { pool } from "@sector/db";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@sector/shared/demo";
import { seedPlanDemos } from "../lib/seed-plans.js";

try {
  await seedPlanDemos();
  console.log("Five local plan demos are ready. Existing drafts and the original demo are preserved.");
  for (const account of DEMO_ACCOUNTS) console.log(`  ${account.label.padEnd(7)} ${account.email}`);
  console.log(`Password: ${DEMO_PASSWORD}\nOpen http://localhost:3000/demo`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not seed plan demos.");
  process.exitCode = 1;
} finally { await pool.end(); }
