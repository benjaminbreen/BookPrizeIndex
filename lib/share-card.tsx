import fs from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { cdnOrigins, protectionBypassHeaders } from "@/lib/book-detail-artifacts";
import { getSiteUrl } from "@/lib/site";
import type { Book } from "@/lib/types";

export const SHARE_CARD_SIZE = { width: 1200, height: 630 };

/**
 * Share images render outside the page, so they cannot read the CSS variables.
 * These copy the light-theme values of --paper, --panel, --ink, --muted, --line
 * and --accent in app/globals.css; change them together.
 */
const COLORS = {
  paper: "#f4f1ea",
  panel: "#fbf8f1",
  ink: "#181713",
  muted: "#686258",
  line: "#d8d0c2",
  accent: "#8f2f24",
};

export type ShareCover = {
  title: string;
  author?: string;
  /** A data URL, or undefined to draw a typographic cover. */
  image?: string;
};

export type ShareCardInput = {
  eyebrow: string;
  title: string;
  subtitle?: string;
  lines?: string[];
  covers: ShareCover[];
  /** "single" shows one large cover (a book); "fan" overlaps up to five (a prize, subject or author). */
  coverLayout: "single" | "fan";
  footer: string;
};

export function previewText(value: string, maxLength: number) {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length <= maxLength ? normalized : `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

export function renderShareCard(input: ShareCardInput) {
  const title = previewText(input.title, 96);
  const titleSize = title.length <= 28 ? 70 : title.length <= 56 ? 58 : 46;
  const host = getSiteUrl().host.replace(/^www\./, "");

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: COLORS.paper,
          color: COLORS.ink,
          borderTop: `14px solid ${COLORS.accent}`,
          padding: "44px 58px 38px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 19, fontWeight: 700, letterSpacing: "0.24em", textTransform: "uppercase" }}>
            The Book Prize Index
          </div>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center", gap: 44, paddingTop: 18 }}>
          <div style={{ display: "flex", flex: 1, flexDirection: "column", minWidth: 0 }}>
            <div style={{ color: COLORS.accent, fontSize: 18, letterSpacing: "0.16em", textTransform: "uppercase" }}>
              {previewText(input.eyebrow, 60)}
            </div>
            <div style={{ marginTop: 16, fontSize: titleSize, lineHeight: 1.04, letterSpacing: "-0.01em" }}>{title}</div>
            {input.subtitle ? (
              <div style={{ marginTop: 16, color: COLORS.muted, fontSize: 26, lineHeight: 1.3 }}>{previewText(input.subtitle, 90)}</div>
            ) : null}
            {input.lines?.length ? (
              <div style={{ display: "flex", flexDirection: "column", marginTop: 28, borderTop: `1px solid ${COLORS.line}` }}>
                {input.lines.slice(0, 3).map((line) => (
                  <div
                    key={line}
                    style={{ display: "flex", alignItems: "center", gap: 14, borderBottom: `1px solid ${COLORS.line}`, padding: "11px 0", fontSize: 20 }}
                  >
                    <div style={{ width: 9, height: 9, borderRadius: 9, background: COLORS.accent }} />
                    <div style={{ display: "flex" }}>{previewText(line, 62)}</div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          {input.covers.length ? (
            input.coverLayout === "single" ? (
              <CoverImage cover={input.covers[0]} width={290} height={435} />
            ) : (
              <div style={{ display: "flex", alignItems: "center", paddingRight: 8 }}>
                {input.covers.slice(0, 5).map((cover, index) => (
                  <div key={`${cover.title}-${index}`} style={{ display: "flex", marginLeft: index ? -62 : 0 }}>
                    <CoverImage cover={cover} width={168} height={252} />
                  </div>
                ))}
              </div>
            )
          ) : null}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            borderTop: `1px solid ${COLORS.line}`,
            paddingTop: 16,
            color: COLORS.muted,
            fontSize: 17,
          }}
        >
          <span>{previewText(input.footer, 80)}</span>
          <span>{host}</span>
        </div>
      </div>
    ),
    SHARE_CARD_SIZE,
  );
}

function CoverImage({ cover, width, height }: { cover: ShareCover; width: number; height: number }) {
  const frame = {
    width,
    height,
    boxShadow: "0 18px 40px rgba(24, 23, 19, 0.22)",
    border: `1px solid ${COLORS.line}`,
  };
  if (cover.image) {
    // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG, not to the page
    return <img alt="" src={cover.image} style={{ ...frame, objectFit: "cover" }} />;
  }
  const small = width < 200;
  return (
    <div
      style={{
        ...frame,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: COLORS.panel,
        borderTop: `${small ? 8 : 12}px solid ${COLORS.accent}`,
        padding: small ? "16px 14px" : "28px 24px",
      }}
    >
      <div style={{ display: "flex", fontSize: small ? 19 : 32, lineHeight: 1.12 }}>{previewText(cover.title, small ? 48 : 70)}</div>
      {cover.author ? (
        <div style={{ display: "flex", color: COLORS.muted, fontSize: small ? 13 : 19 }}>{previewText(cover.author, 34)}</div>
      ) : null}
    </div>
  );
}

/** Loads a book's cover as a data URL, or returns undefined so the card draws a typographic cover. */
export async function loadShareCover(book: Book): Promise<ShareCover> {
  const cover: ShareCover = { title: book.title, author: book.authors.map((author) => author.name).join(", ") };
  const url = book.thumbnailUrl;
  if (!url) return cover;
  try {
    const bytes = url.startsWith("/") ? await readLocalAsset(url) : await fetchBytes(url);
    if (bytes) cover.image = `data:${url.endsWith(".png") ? "image/png" : "image/jpeg"};base64,${bytes.toString("base64")}`;
  } catch {
    // A missing or slow cover should never break the card.
  }
  return cover;
}

export async function loadShareCovers(books: Book[], limit = 5) {
  return Promise.all(books.slice(0, limit).map(loadShareCover));
}

/** Covers live in public/, which is on disk in development and served by the CDN in production. */
async function readLocalAsset(urlPath: string) {
  const relative = urlPath.replace(/^\/+/, "");
  if (!relative.startsWith("book-covers/") || relative.includes("..")) return undefined;
  // Development reads the file from disk. The production build drops this branch,
  // which keeps the file tracer from copying all of public/ (including the 42 MB
  // data release) into every function that renders a share image.
  if (process.env.NODE_ENV !== "production") {
    try {
      return await fs.readFile(path.join(process.cwd(), "public", relative));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  for (const origin of cdnOrigins()) {
    const bytes = await fetchBytes(`${origin}/${relative}`, protectionBypassHeaders());
    if (bytes) return bytes;
  }
  return undefined;
}

async function fetchBytes(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(4000) });
  if (!response.ok) return undefined;
  const type = response.headers.get("content-type") ?? "";
  if (type && !/image\/(jpeg|png)/.test(type)) return undefined;
  return Buffer.from(await response.arrayBuffer());
}
