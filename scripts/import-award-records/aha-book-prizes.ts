import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import {
  cleanText,
  fetchHtml,
  normalizeAuthorList,
  readPrizeRegistry,
  writeRawAwardRecords,
} from "./helpers";

type AhaCategoryConfig = {
  categoryId: string;
  fileLabel: string;
  /** Guard against a snapshot that parses to a partial list. */
  minimumRecords: number;
};

type AhaRecipient = {
  year: number;
  title: string;
  authors: string[];
  publisher?: string;
};

const configs: AhaCategoryConfig[] = [
  { categoryId: "aha-beveridge-family", fileLabel: "Beveridge Family Prize", minimumRecords: 85 },
  { categoryId: "aha-jerry-bentley", fileLabel: "Jerry Bentley Prize", minimumRecords: 12 },
  { categoryId: "aha-european-international-history", fileLabel: "AHA Prize in European International History", minimumRecords: 85 },
  { categoryId: "aha-george-l-mosse", fileLabel: "George L. Mosse Prize", minimumRecords: 26 },
  { categoryId: "aha-james-a-rawley", fileLabel: "James A. Rawley Prize", minimumRecords: 28 },
  { categoryId: "aha-herbert-baxter-adams", fileLabel: "Herbert Baxter Adams Prize", minimumRecords: 85 },
  { categoryId: "aha-john-h-dunning", fileLabel: "AHA Prize in American History (Dunning)", minimumRecords: 50 },
  { categoryId: "aha-justin-winsor", fileLabel: "Justin Winsor Prize", minimumRecords: 20 },
  { categoryId: "aha-watumull", fileLabel: "Watumull Prize", minimumRecords: 25 },
];

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === "aha-book-prizes");
  if (!prize) throw new Error("Missing aha-book-prizes registry entry in sources/prizes.json");

  const records: RawAwardRecord[] = [];
  const categoryMetadata: Array<Record<string, unknown>> = [];

  for (const config of configs) {
    const category = prize.categories.find((entry) => entry.id === config.categoryId);
    if (!category) throw new Error(`Missing ${config.categoryId} category in sources/prizes.json`);

    console.log(`Fetching AHA ${config.fileLabel} records from ${category.sourceUrl}...`);
    // historians.org returns 403 to scripts, so sourceUrl is an Internet Archive id_ snapshot.
    const html = await fetchHtml(category.sourceUrl);

    const categoryRecords = parseAhaPastRecipients(prize, category, html);
    if (categoryRecords.length < config.minimumRecords) {
      throw new Error(`${category.id}: parsed ${categoryRecords.length} records, expected at least ${config.minimumRecords}.`);
    }
    records.push(...categoryRecords);
    categoryMetadata.push({
      categoryId: category.id,
      categoryName: category.name,
      sourceUrl: category.sourceUrl,
      records: categoryRecords.length,
      winners: categoryRecords.length,
      yearRange: yearRange(categoryRecords),
    });
  }

  records.sort((a, b) => b.year - a.year || a.categoryName.localeCompare(b.categoryName) || a.title.localeCompare(b.title));

  await writeRawAwardRecords("aha-book-prizes.json", records, {
    importer: "scripts/import-award-records/aha-book-prizes.ts",
    source: "Official American Historical Association award pages (Internet Archive id_ snapshots)",
    notes: "Imports Past Recipients from selected AHA publication-prize pages as winners, including the discontinued Justin Winsor and Watumull prizes. historians.org returns HTTP 403 to automated clients, so each page is read from the Internet Archive snapshot recorded in sources/prizes.json. Co-winners sharing a year are separate rows. AHA pages do not publish finalist or shortlist slates for these prizes.",
    categories: categoryMetadata,
  });

  console.log(`Imported ${records.length} selected AHA book prize records.`);
}

/**
 * Known errors on the current AHA pages: spelling slips in titles, and two entries corrected to the
 * wording earlier versions of the same official pages carried. Keyed by category, year and first author.
 */
const SOURCE_CORRECTIONS: Array<{ categoryId: string; year: number; author: string; title?: string; authors?: string[] }> = [
  {
    categoryId: "aha-european-international-history",
    year: 2003,
    author: "Timothy Snyder",
    title: "The Reconstruction of Nations: Poland, Ukraine, Lithuania, Belarus, 1569-1999",
  },
  {
    categoryId: "aha-beveridge-family",
    year: 1988,
    author: "Jacquelyn Hall",
    authors: ["Jacquelyn Dowd Hall", "James Leloudis", "Robert Korstad", "Mary Murphy", "Lu Ann Jones", "Christopher Daly"],
  },
  {
    categoryId: "aha-justin-winsor",
    year: 1904,
    author: "William R. Manning",
    title: "The Nootka Sound Controversy",
  },
];

function applySourceCorrections(categoryId: string, entry: AhaRecipient): AhaRecipient {
  const fix = SOURCE_CORRECTIONS.find(
    (item) => item.categoryId === categoryId && item.year === entry.year && item.author === entry.authors[0],
  );
  if (!fix) return entry;
  return { ...entry, title: fix.title ?? entry.title, authors: fix.authors ?? entry.authors };
}

export function parseAhaPastRecipients(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  html: string,
): RawAwardRecord[] {
  return parseRecipients(html).map((parsed) => applySourceCorrections(category.id, parsed)).map((entry) => ({
    awardId: prize.id,
    awardName: prize.name,
    categoryId: category.id,
    categoryName: category.name,
    year: entry.year,
    status: "winner",
    title: entry.title,
    authors: entry.authors,
    publisher: entry.publisher,
    sourceUrl: category.sourceUrl,
    sourceLabel: category.sourceLabel,
    sourceConfidence: category.sourceConfidence,
    notes: category.officialUrl ? `Official awards URL: ${category.officialUrl}` : undefined,
  }));
}

/**
 * AHA past-recipient lists are one <p> per year: a bold year (sometimes linked, sometimes sharing a
 * <strong> with the first author), then one or more bold author groups each followed by an italic
 * title. Co-winners share a paragraph, so entries are read from the tag sequence, not from lines.
 */
export function parseRecipients(html: string): AhaRecipient[] {
  const start = html.search(/Past Recipients/i);
  if (start === -1) throw new Error("Could not find AHA Past Recipients heading.");
  let section = html.slice(start);
  const end = section.search(/Current Recipient|Join the AHA/i);
  if (end > 0) section = section.slice(0, end);

  const recipients: AhaRecipient[] = [];
  for (const paragraph of section.match(/<p[^>]*>[\s\S]*?<\/p>/gi) ?? []) {
    recipients.push(...parseRecipientParagraph(paragraph));
  }
  return recipients;
}

function parseRecipientParagraph(paragraph: string): AhaRecipient[] {
  const tokens = [...paragraph.matchAll(/<(strong|em)[^>]*>([\s\S]*?)<\/\1>/gi)].map((match) => ({
    kind: match[1].toLowerCase() as "strong" | "em",
    text: match[2],
  }));
  if (!tokens.length || tokens[0].kind !== "strong") return [];

  // The first bold run holds the year and, on some pages, the first author after a <br>.
  const [yearPart, ...rest] = tokens[0].text.split(/<br\s*\/?\s*>/i);
  const yearMatch = cleanText(stripTags(yearPart)).match(/^((?:18|19|20)\d{2})$/);
  if (!yearMatch) return [];
  const year = Number(yearMatch[1]);
  const leadingAuthor = cleanText(stripTags(rest.join(" ")));

  const recipients: AhaRecipient[] = [];
  let authors: string[] = leadingAuthor ? [leadingAuthor] : [];
  let titleParts: string[] = [];
  const flush = () => {
    const entry = toRecipient(year, authors.join(" and "), titleParts.join(" "));
    if (entry) recipients.push(entry);
    authors = [];
    titleParts = [];
  };

  for (const token of tokens.slice(1)) {
    const text = cleanText(stripTags(token.text.replace(/<br\s*\/?\s*>/gi, " ")));
    if (!text) continue;
    if (token.kind === "strong") {
      if (titleParts.length) flush();
      authors.push(text.replace(/,\s*$/, ""));
    } else {
      titleParts.push(text);
    }
  }
  flush();
  return recipients;
}

function stripTags(input: string) {
  return input.replace(/<[^>]+>/g, " ");
}

function toRecipient(year: number, authorInput: string, titleInput: string): AhaRecipient | undefined {
  const authorText = cleanText(authorInput);
  const text = cleanText(titleInput);
  // A few entries drop the closing parenthesis, e.g. "(Yale Univ. Press".
  const publisherMatch = text.match(/\(([^()]+)\)?\s*$/);
  const publisher = publisherMatch ? cleanPublisher(publisherMatch[1]) : undefined;
  const title = cleanTitle(publisherMatch ? text.slice(0, publisherMatch.index) : text);
  if (!authorText || !title) return undefined;

  return {
    year,
    title,
    authors: normalizeAuthorList(authorText),
    publisher,
  };
}

function cleanTitle(input: string) {
  return cleanText(input)
    .replace(/\s*\.$/, "")
    .replace(/^["“]|["”]$/g, "");
}

function cleanPublisher(input: string) {
  return cleanText(input)
    .replace(/\s+\.$/, "")
    .replace(/\bUniv\./g, "Univ.")
    .replace(/\bPress\.$/, "Press");
}

function yearRange(records: RawAwardRecord[]) {
  const years = records.map((record) => record.year);
  if (!years.length) return "none";
  return `${Math.min(...years)}-${Math.max(...years)}`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
