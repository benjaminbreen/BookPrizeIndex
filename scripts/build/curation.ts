import fs from "node:fs/promises";
import path from "node:path";
import type { Award, Book, Imprint, Publisher, SourceRef, WikipediaBookEvidence } from "../../lib/types";
import { sourcesDir } from "./paths";

export type CurationFile = {
  books?: Record<string, Partial<Book>>;
  awards?: Record<string, Partial<Award>>;
  imprints?: Record<string, Partial<Imprint>>;
  publishers?: Record<string, Partial<Publisher>>;
  sources?: Record<string, SourceRef>;
};

export async function readCuration(): Promise<CurationFile> {
  try {
    return JSON.parse(await fs.readFile(path.join(sourcesDir, "curation.json"), "utf8")) as CurationFile;
  } catch {
    return {};
  }
}

export async function readEnrichment(): Promise<CurationFile> {
  const enrichmentDir = path.join(sourcesDir, "enrichment");
  const merged: CurationFile = { books: {}, awards: {}, imprints: {}, publishers: {}, sources: {} };
  try {
    const files = await fs.readdir(enrichmentDir);
    for (const file of files.filter((item) => item.endsWith(".json") && item !== "topics.generated.json").sort()) {
      const parsed = JSON.parse(await fs.readFile(path.join(enrichmentDir, file), "utf8")) as CurationFile;
      if (file === "wikipedia.generated.json") {
        const wikipedia = parsed as CurationFile & { wikipediaEvidence?: Record<string, WikipediaBookEvidence> };
        const trustedBooks = Object.fromEntries(Object.entries(wikipedia.books ?? {}).filter(([bookId]) => isTrustedWikipediaBookEvidence(wikipedia.wikipediaEvidence?.[bookId])));
        mergeCurationRecords(merged.books!, trustedBooks);
      } else {
        mergeCurationRecords(merged.books!, parsed.books);
      }
      mergeCurationRecords(merged.awards!, parsed.awards);
      mergeCurationRecords(merged.imprints!, parsed.imprints);
      mergeCurationRecords(merged.publishers!, parsed.publishers);
      Object.assign(merged.sources!, parsed.sources);
    }
  } catch {
    return {};
  }
  return merged;
}

export function isTrustedWikipediaBookEvidence(evidence: WikipediaBookEvidence | undefined) {
  if (!evidence) return false;
  if (evidence.infobox && Object.values(evidence.infobox).some(Boolean)) return true;
  if (evidence.confidence !== "high") return false;
  const lead = evidence.extract?.slice(0, 520).toLowerCase() ?? "";
  return /\b(?:is|was|are|were)\s+(?:an?\s+|the\s+)?(?:\d{4}\s+)?(?:(?:non[- ]?fiction|historical|history|science[- ]fiction|sci[- ]fi|fantasy|speculative|detective|crime|mystery|satirical|epistolary|autobiographical|biographical|debut|short|graphic|comic|illustrated|children'?s|young[- ]adult)\s+){0,3}(?:book|novel|novella|memoir|biography|autobiography|essay collection|short[- ]story collection|story collection|poetry collection|collection of (?:short )?stories|collection of (?:poems|essays)|play|verse novel)\b/.test(lead);
}

export function mergeCurationRecords<T>(target: Record<string, Partial<T>>, incoming?: Record<string, Partial<T>>) {
  if (!incoming) return;
  for (const [id, patch] of Object.entries(incoming)) {
    target[id] = target[id] ? mergeObject(target[id], patch) : patch;
  }
}

export function applySourcePatches(sources: Map<string, SourceRef>, patches?: Record<string, SourceRef>) {
  if (!patches) return;
  for (const [id, source] of Object.entries(patches)) {
    sources.set(id, source);
  }
}

export function applyCuration<T extends { id: string }>(items: Map<string, T>, patches?: Record<string, Partial<T>>) {
  if (!patches) return;
  for (const [id, patch] of Object.entries(patches)) {
    const current = items.get(id);
    if (!current) {
      items.set(id, { id, ...patch } as T);
      continue;
    }
    items.set(id, removeNullFields(mergeObject(current, patch), patch));
  }
}

// A null in sources/curation.json removes a field that enrichment set wrongly (for example a year or
// summary taken from another book) when no source-backed replacement is known.
export function removeNullFields<T>(item: T, patch: Partial<T>): T {
  const output = { ...item } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete output[key];
  }
  return output as T;
}

export function mergeObject<T>(current: T, patch: Partial<T>): T {
  const output = { ...current } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (Array.isArray(value)) {
      output[key] = key === "sourceIds"
        ? [...new Set([...(Array.isArray(output[key]) ? output[key] as unknown[] : []), ...value])]
        : value;
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      output[key] = { ...((output[key] as object | undefined) ?? {}), ...value };
    } else if (value !== undefined) {
      output[key] = value;
    }
  }
  return output as T;
}
