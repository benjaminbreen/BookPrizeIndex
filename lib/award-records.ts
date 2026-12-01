import type { BookType } from "./book-type";

export type { BookType } from "./book-type";

export type RawAwardRecordStatus =
  | "winner"
  | "co_winner"
  | "finalist"
  | "shortlist"
  | "longlist"
  | "honorable_mention"
  | "commended"
  | "unknown";

export type RawAwardRecordSourceConfidence = "official" | "secondary" | "manual" | "unknown";
export type AwardRegistryType = "major_award" | "award";
export type PrizeScope = "general" | "subject" | "discipline";

/** Status of an English-language edition for a non-anglophone award record. */
export type RawEnglishEditionStatus =
  | "native-english"
  | "confirmed"
  | "no-english-found"
  | "unresolved";

export type RawEnglishEdition = {
  status: RawEnglishEditionStatus;
  title?: string;
  year?: number;
  publisher?: string;
  isbn13?: string;
};

export type RawAwardRecord = {
  awardId: string;
  awardName: string;
  categoryId: string;
  categoryName: string;
  year: number;
  status: RawAwardRecordStatus;
  title: string;
  authors: string[];
  /**
   * Translators credited by the source for this recognition. Some prizes
   * (the International Booker, for one) are awarded jointly to author and
   * translator, so they belong on the award record, not only in enrichment.
   */
  translators?: string[];
  publisher?: string;
  imprint?: string;
  sourceUrl: string;
  sourceLabel: string;
  sourceConfidence: RawAwardRecordSourceConfidence;
  notes?: string;
  /** ISO 639-1 code of the language the work was written in. Absent means English. */
  originalLanguage?: string;
  /** Only meaningful when originalLanguage is set and not "en". */
  englishEdition?: RawEnglishEdition;
  /** Literary form/medium of the award category. Absent defaults to "nonfiction". */
  bookType?: BookType;
};

export type PrizeCategoryRegistryEntry = {
  id: string;
  name: string;
  awardType?: AwardRegistryType;
  /** Literary form/medium of this category. Absent defaults to prize.bookType or "nonfiction". */
  bookType?: BookType;
  officialUrl?: string;
  sourceUrl: string;
  sourceLabel: string;
  sourceConfidence: RawAwardRecordSourceConfidence;
  importStrategy: string;
  activeYears?: string;
  /** Optional reader-facing description shown on public cards/pages. */
  publicDescription?: string;
  /** Internal/provenance coverage caveats (shown in provenance details, not primary cards). */
  coverageNotes?: string;
};

export type PrizeRegistryEntry = {
  id: string;
  name: string;
  awardType?: AwardRegistryType;
  scope?: PrizeScope;
  /** Default literary form/medium for this prize's categories. Absent defaults to "nonfiction". */
  bookType?: BookType;
  organization: string;
  geography: string;
  /** First year the prize was awarded (real-world founding, which may predate corpus coverage). */
  foundedYear?: number;
  /** Final year the prize was awarded, when the prize has been discontinued. */
  discontinuedYear?: number;
  /** Inclusive [start, end] year ranges when the prize was not awarded (e.g. wartime hiatus). */
  dormantYears?: Array<[number, number]>;
  officialUrl?: string;
  /** Optional reader-facing description shown on public award/program pages. */
  publicDescription?: string;
  /** Internal/provenance notes about source archives and importer strategy. */
  notes?: string;
  /**
   * True when an importer emits historical or discipline subcategories dynamically
   * rather than enumerating every category ID upfront in `categories`.
   */
  allowDynamicCategories?: boolean;
  categories: PrizeCategoryRegistryEntry[];
};
