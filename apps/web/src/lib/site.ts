/** This site's public address, read when the server runs: the same image can serve any domain. */
export const siteUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
/** Pages anyone may read. Everything else needs a login or is a private link. */
export const PUBLIC_PAGES = ["/", "/pricing", "/privacy", "/terms"];
