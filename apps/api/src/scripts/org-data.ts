import "../env.js";
import { describeError, pool } from "@sector/db";
import { exportOrganization, removeOrganization } from "../lib/org-data.js";

// INTERNAL OPS ONLY. Answers a request to return or erase an organization's data. Check that the request
// really comes from the organization's owner first. Find ids with `npm run set-plan -- --list`.
//   npm run -s org-data -- export <organizationId> > export.json     (contains personal data: keep it safe)
//   npm run org-data -- remove <organizationId> --confirm "<exact organization name>"
const [command, id, flag, name] = process.argv.slice(2);
try {
  if (command === "export" && id) {
    const data = await exportOrganization(id);
    if (!data) throw new Error("No organization has that id.");
    await new Promise<void>((done, fail) => process.stdout.write(JSON.stringify(data, null, 2) + "\n", (err) => (err ? fail(err) : done())));
  } else if (command === "remove" && id && flag === "--confirm" && name) {
    const { removed, invoicesKept } = await removeOrganization(id, name);
    console.log("Removed:", Object.entries(removed).map(([table, n]) => `${table} ${n}`).join(", "));
    if (invoicesKept) console.log(`Kept ${invoicesKept} invoice record(s) for tax purposes, under "Closed organization".`);
    console.log("Still to expire by themselves: nightly backups (BACKUP_KEEP_DAYS) and finished media files (MEDIA_RETENTION_DAYS).");
  } else {
    console.error('usage: org-data export <organizationId>  |  org-data remove <organizationId> --confirm "<exact organization name>"');
    process.exitCode = 1;
  }
} catch (err) { console.error(describeError(err)); process.exitCode = 1; }
await pool.end();
