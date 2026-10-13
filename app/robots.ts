import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/site";

// AI training and bulk-data crawlers that identify themselves. Search engines
// stay allowed; this only stops bots that honor robots.txt.
const BLOCKED_CRAWLERS = [
  "GPTBot",
  "CCBot",
  "Bytespider",
  "ClaudeBot",
  "anthropic-ai",
  "Google-Extended",
  "Applebot-Extended",
  "meta-externalagent",
  "FacebookBot",
  "Amazonbot",
  "PerplexityBot",
  "cohere-ai",
  "Diffbot",
  "ImagesiftBot",
  "Omgilibot",
  "PetalBot",
  "AhrefsBot",
  "SemrushBot",
  "MJ12bot",
  "DotBot",
  "DataForSeoBot",
];

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Filtered views are endless query-string permutations of pages the
        // sitemap already covers; each one is a fresh server render.
        disallow: ["/api/", "/imprint-logos", "/books?", "/publishers?", "/fun/library-of-congress-shelf?"],
      },
      { userAgent: BLOCKED_CRAWLERS, disallow: "/" },
    ],
    sitemap: new URL("/sitemap.xml", siteUrl).toString(),
  };
}
