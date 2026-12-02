import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const root = path.resolve(__dirname, "..", "..");
export const sourcesDir = path.join(root, "sources");
/** App-consumed dataset artifacts (catalog, browse, semantic index). */
export const publicDataDir = path.join(root, "data", "public");
/**
 * Per-book detail payloads, served as static files at /book-details/<bookId>.json.
 * They live under public/ so the CDN serves them and no server function has to
 * carry all of them (see lib/book-detail-artifacts.ts).
 */
export const staticBookDetailsDir = path.join(root, "public", "book-details");
/** Small static files fetched by the browser, such as the "Surprise me" winner list. */
export const staticDataDir = path.join(root, "public", "data");
/** Pipeline provider caches and attempt ledgers; gitignored, safe to regenerate. */
export const cacheDataDir = path.join(root, "data", "cache");
/** Generated QA reports and review queues. */
export const reportsDataDir = path.join(root, "data", "reports");
export const rawAwardRecordsDir = path.join(root, "data", "raw", "award-records");
