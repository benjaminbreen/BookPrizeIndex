import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { LEGACY_SITE_HOSTS, PRODUCTION_SITE_URL } from "./lib/site";

type BookRedirectFile = {
  redirects?: Array<{
    fromSlug: string;
    toSlug: string;
  }>;
};

function loadBookRedirects() {
  const filePath = path.resolve(process.cwd(), "sources", "book-redirects.json");
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as BookRedirectFile;
    return (parsed.redirects ?? [])
      .filter((entry) => entry.fromSlug && entry.toSlug && entry.fromSlug !== entry.toSlug)
      .map((entry) => ({
        source: `/books/${entry.fromSlug}`,
        destination: `/books/${entry.toSlug}`,
        permanent: true,
      }));
  } catch {
    return [];
  }
}

const nextConfig: NextConfig = {
  allowedDevOrigins: ["localhost", "127.0.0.1", "192.168.4.34", "192.168.4.42", "192.168.4.47", "169.233.133.216"],
  turbopack: {
    root: path.resolve(process.cwd()),
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
    ],
  },
  // Book slugs are derived from titles. When a newly imported award supplies a
  // fuller title than the record previously had, the slug changes and the old URL
  // 404s. Keep a redirect for each such rename so existing links survive.
  // /books, /publishers, and the LoC shelf read searchParams, so Next renders
  // them per request with no-store. Crawlers hammer them, so let Vercel's CDN
  // cache each URL (query string included) for a day; the output only depends
  // on the URL and changes only on deploy, which purges the cache.
  async headers() {
    const cdnCache = [{ key: "Vercel-CDN-Cache-Control", value: "s-maxage=86400, stale-while-revalidate=604800" }];
    return [
      { source: "/books", headers: cdnCache },
      { source: "/publishers", headers: cdnCache },
      { source: "/fun/library-of-congress-shelf", headers: cdnCache },
    ];
  },
  async redirects() {
    return [
      // A backstop for the domain redirect set in Vercel: the old address sends each
      // page to the same path on the new one, so existing links and rankings carry over.
      ...LEGACY_SITE_HOSTS.map((host) => ({
        source: "/:path*",
        has: [{ type: "host" as const, value: host }],
        destination: `${PRODUCTION_SITE_URL}/:path*`,
        permanent: true,
      })),
      ...loadBookRedirects(),
    ];
  },
  // Book detail files and covers are served as static assets from the CDN. Keep them out
  // of every server function: /books/[slug] reads them from disk during the
  // build and fetches them at runtime (lib/book-detail-artifacts.ts).
  outputFileTracingExcludes: {
    "/**": ["./public/book-details/**/*", "./data/public/book-details/**/*", "./public/book-covers/**/*"],
  },
  outputFileTracingIncludes: {
    "/api/v1/books": ["./public/data/latest/book-prize-index.json"],
    "/api/v1/books/[id]": ["./public/data/latest/book-prize-index.json"],
    "/api/v1/appearances": ["./public/data/latest/book-prize-index.json"],
    "/api/v1/awards": ["./public/data/latest/book-prize-index.json"],
  },
};

export default nextConfig;
