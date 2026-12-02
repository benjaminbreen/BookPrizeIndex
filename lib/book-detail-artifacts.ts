import fs from "node:fs/promises";
import path from "node:path";
import type { BookDrawerPayload } from "@/lib/book-drawer-types";
import { bookDetailUrl, isValidBookId } from "@/lib/book-detail-url";
import type { SourceRef } from "@/lib/types";

export type BookDetailArtifact = BookDrawerPayload & { sources?: SourceRef[] };

/**
 * Book detail files are static assets in public/book-details/, served by the
 * CDN at /book-details/<bookId>.json. The browser fetches them directly.
 *
 * Server rendering reads them from disk where they exist (local dev, and the
 * build prerendering book pages). Production functions do not carry them —
 * next.config.ts excludes the folder from every server trace so the
 * /books/[slug] function stays far below Vercel's 250 MB limit — so there the
 * reader falls back to fetching the same file from the CDN.
 */
const DETAIL_CACHE_LIMIT = 500;
const detailCache = new Map<string, Promise<BookDetailArtifact | null>>();

export function readBookDetailArtifact(bookId: string): Promise<BookDetailArtifact | null> {
  if (!isValidBookId(bookId)) return Promise.resolve(null);
  const cached = detailCache.get(bookId);
  if (cached) {
    // Refresh recency so the cache evicts the least recently used book.
    detailCache.delete(bookId);
    detailCache.set(bookId, cached);
    return cached;
  }
  const pending = readFromDisk(bookId).then((fromDisk) => (fromDisk === undefined ? fetchFromCdn(bookId) : fromDisk));
  // Do not keep failures: a transient CDN error should not stick for the life of the function.
  pending.catch(() => detailCache.delete(bookId));
  detailCache.set(bookId, pending);
  while (detailCache.size > DETAIL_CACHE_LIMIT) {
    const oldest = detailCache.keys().next().value;
    if (oldest === undefined) break;
    detailCache.delete(oldest);
  }
  return pending;
}

/** Returns undefined when the file is not on disk (as in a production function). */
async function readFromDisk(bookId: string): Promise<BookDetailArtifact | undefined> {
  try {
    const content = await fs.readFile(path.join(process.cwd(), "public", "book-details", `${bookId}.json`), "utf8");
    return JSON.parse(content) as BookDetailArtifact;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function fetchFromCdn(bookId: string): Promise<BookDetailArtifact | null> {
  const origins = cdnOrigins();
  if (!origins.length) return null;
  // Key the data cache to this deployment so a new deploy never serves a
  // previous deployment's copy of a book.
  const version = process.env.VERCEL_DEPLOYMENT_ID ?? process.env.NEXT_BUILD_ID ?? "";
  const pathAndQuery = `${bookDetailUrl(bookId)}${version ? `?v=${encodeURIComponent(version)}` : ""}`;
  let lastError: unknown;
  for (const origin of origins) {
    try {
      const response = await fetch(`${origin}${pathAndQuery}`, {
        headers: protectionBypassHeaders(),
        next: { revalidate: 86400 },
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Book detail request returned ${response.status} from ${origin}`);
      return (await response.json()) as BookDetailArtifact;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Could not load book detail ${bookId}`);
}

/**
 * Where to fetch static files from, most specific first. Production uses the
 * production domain, which Vercel Deployment Protection never blocks; preview
 * deployments use their own URL and fall back to the public site.
 */
export function cdnOrigins() {
  const origins: string[] = [];
  const add = (host: string | undefined) => {
    if (!host) return;
    const origin = /^https?:\/\//.test(host) ? host.replace(/\/+$/, "") : `https://${host.replace(/\/+$/, "")}`;
    if (!origins.includes(origin)) origins.push(origin);
  };
  if (process.env.VERCEL_ENV === "production") add(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  add(process.env.VERCEL_URL);
  add(process.env.NEXT_PUBLIC_SITE_URL);
  return origins;
}

/** Lets a protected preview deployment fetch its own static files when automation bypass is enabled. */
export function protectionBypassHeaders(): Record<string, string> {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  return secret ? { "x-vercel-protection-bypass": secret } : {};
}
