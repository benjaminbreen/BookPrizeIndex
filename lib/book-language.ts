import type { Book } from "@/lib/types";

/**
 * Whether an anglophone reader can actually read this book.
 *
 * The catalog was anglophone-only before international prizes were added, so an
 * absent `originalLanguage` means English rather than "unknown". Everything else
 * needs a confirmed English edition.
 */
export function isReadableInEnglish(
  book: Pick<Book, "originalLanguage" | "hasEnglishEdition">,
): boolean {
  if (!book.originalLanguage || book.originalLanguage === "en") return true;
  return book.hasEnglishEdition === true;
}

/** Language filter applied to retrieval. "english" is the default. */
export type LanguageFilter = "english" | "all" | { originalLanguage: string };

export function normalizeLanguageFilter(value: string | undefined | null): LanguageFilter {
  if (!value || value === "english") return "english";
  if (value === "all") return "all";
  if (/^[a-z]{2}$/.test(value)) return { originalLanguage: value };
  return "english";
}

export function matchesLanguageFilter(
  book: Pick<Book, "originalLanguage" | "hasEnglishEdition">,
  filter: LanguageFilter,
): boolean {
  if (filter === "english") return isReadableInEnglish(book);
  if (filter === "all") return true;
  return (book.originalLanguage ?? "en") === filter.originalLanguage;
}

export const LANGUAGE_NAMES: Record<string, string> = {
  de: "German", nl: "Dutch", sv: "Swedish", no: "Norwegian", pl: "Polish",
  fr: "French", es: "Spanish", it: "Italian", ru: "Russian", pt: "Portuguese",
  uk: "Ukrainian", da: "Danish", cs: "Czech", en: "English", ar: "Arabic",
  zh: "Chinese", ja: "Japanese", he: "Hebrew", tr: "Turkish", fi: "Finnish",
  hu: "Hungarian", ro: "Romanian", el: "Greek", sr: "Serbian", hr: "Croatian",
  sk: "Slovak", sl: "Slovenian", lt: "Lithuanian", bg: "Bulgarian",
  be: "Belarusian", ca: "Catalan", fa: "Persian", af: "Afrikaans",
  ko: "Korean", hi: "Hindi", ta: "Tamil", kn: "Kannada", id: "Indonesian",
  sq: "Albanian", ka: "Georgian", ki: "Kikuyu", is: "Icelandic",
  vi: "Vietnamese",
};

/** Names sources use for a language that differ from the name in LANGUAGE_NAMES. */
const LANGUAGE_NAME_ALIASES: Record<string, string> = {
  mandarin: "zh",
  "chinese (mandarin)": "zh",
  "simplified chinese": "zh",
  "traditional chinese": "zh",
  farsi: "fa",
  "norwegian bokmal": "no",
  "norwegian bokmål": "no",
  "norwegian nynorsk": "no",
  gikuyu: "ki",
  "gĩkũyũ": "ki",
};

const LANGUAGE_CODES_BY_NAME = new Map(
  Object.entries(LANGUAGE_NAMES).map(([code, name]) => [name.toLowerCase(), code]),
);

/** Raw records store ISO 639-1 codes, or "und" when a source names no language. */
export function isSupportedLanguageCode(code: string): boolean {
  return code === "und" || Object.prototype.hasOwnProperty.call(LANGUAGE_NAMES, code);
}

/**
 * Map a language name from a source table ("German", "Mandarin") to the ISO
 * 639-1 code raw records store. Returns undefined for a name with no mapping, so
 * an importer can fail loudly and the mapping can be added here.
 */
export function languageCodeFromName(name: string): string | undefined {
  const key = name.trim().toLowerCase();
  if (!key) return undefined;
  if (isSupportedLanguageCode(key)) return key;
  return LANGUAGE_NAME_ALIASES[key] ?? LANGUAGE_CODES_BY_NAME.get(key);
}

/**
 * Human-readable language name. "und" is what the extractors emit when a source
 * says a work is translated without naming the original language; never show the
 * raw code to a reader.
 */
export function languageName(code: string | undefined | null): string {
  if (!code || code === "und") return "Unknown";
  return LANGUAGE_NAMES[code] ?? "Unknown";
}

/**
 * Title to show a reader. Translated works are catalogued under their original
 * title, but a reader browsing in English is looking for the edition they can
 * actually buy — "Bees and Their Keepers", not "Bin och människor".
 */
export function bookDisplayTitle(
  book: { title: string; englishTitle?: string; originalLanguage?: string },
  filter: LanguageFilter = "english",
): string {
  if (filter !== "english") return book.title;
  return book.englishTitle?.trim() || book.title;
}

/** Original title, when it differs from what is being displayed. */
export function bookOriginalTitleAside(
  book: { title: string; englishTitle?: string; originalLanguage?: string },
  filter: LanguageFilter = "english",
): string | undefined {
  const shown = bookDisplayTitle(book, filter);
  return shown === book.title ? undefined : book.title;
}
