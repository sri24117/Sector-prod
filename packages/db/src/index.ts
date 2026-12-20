export { rawDb, pool, schema } from "./client.js";
export type { Pool } from "pg";
export { scopedDb, CrossTenantAccessError } from "./tenant-scope.js";
export type { ScopedDb } from "./tenant-scope.js";
export * from "./schema.js";
export { withContentPacks } from "./content-packs.js";
export type { PackRepository } from "./content-packs.js";
export { describeError, errorForLog, isUniqueViolation } from "./errors.js";
export { applyWorkerRole, parseWorkerUrl, WORKER_GRANTS, workerLoginStatus } from "./worker-role.js";
export { migrationStatus } from "./migrations.js";
export { planInForce } from "./plan-term.js";
export type { MigrationStatus } from "./migrations.js";
// Cross-tenant, read-only. Only for routes behind requirePlatformAdmin and the platform-admin ops script.
export { platformAdmin } from "./platform-admin.js";
