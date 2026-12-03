export const SITE_NAME = "The Book Prize Index";
export const SITE_DESCRIPTION = "A sourced index of fiction and nonfiction book awards, publishers, imprints, subjects, and prize records.";

/**
 * The site's public address. bookprizeindex.com and the old book-prize-index.vercel.app
 * address both redirect here, so canonical tags, the sitemap and share links use it.
 */
export const PRODUCTION_SITE_URL = "https://www.bookprizeindex.com";

/** Old addresses that should send visitors, and search engines, to PRODUCTION_SITE_URL. */
export const LEGACY_SITE_HOSTS = ["book-prize-index.vercel.app"];

export function getSiteUrl() {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SITE_URL;
  const vercelProductionUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  // Production uses the fixed address rather than VERCEL_PROJECT_PRODUCTION_URL, which
  // Vercel sets to the shortest custom domain: bookprizeindex.com, which only redirects.
  const value = configuredUrl
    ?? (process.env.VERCEL_ENV === "production" ? PRODUCTION_SITE_URL : undefined)
    ?? (vercelProductionUrl ? `https://${vercelProductionUrl}` : "http://localhost:3000");
  return new URL(value.endsWith("/") ? value : `${value}/`);
}

export function compactDescription(value: string, maxLength = 180) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  const clipped = normalized.slice(0, maxLength - 1);
  const lastSpace = clipped.lastIndexOf(" ");
  return `${clipped.slice(0, lastSpace > maxLength * 0.7 ? lastSpace : clipped.length).trimEnd()}…`;
}
