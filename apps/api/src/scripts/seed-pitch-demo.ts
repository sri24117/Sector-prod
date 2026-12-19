import "../env.js";
import { pool } from "@sector/db";
import { PITCH_DEMO } from "@sector/shared/demo";
import { seedPitchDemo } from "../lib/seed-pitch-demo.js";

// Builds (or rebuilds) the read-only sales demo. Safe on the production database: see
// lib/seed-pitch-demo.ts. Then set PITCH_DEMO_ENABLED=true and open /demo.
// Usage: pnpm --filter @sector/api seed:pitch-demo
try {
  const { organizationName } = await seedPitchDemo();
  console.log(`Sample account ready: ${organizationName} (${PITCH_DEMO.websiteUrl}, read-only).`);
  console.log(process.env.PITCH_DEMO_ENABLED === "true" ? "Open /demo and choose \"Open the sample NGO\"." : "Set PITCH_DEMO_ENABLED=true on the API, then open /demo.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not seed the sample account.");
  process.exitCode = 1;
} finally { await pool.end(); }
