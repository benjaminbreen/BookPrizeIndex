import type { AwardRegionFilter } from "@/lib/award-region";
import type { AwardSubmission } from "@/lib/award-submission";
import type { BookType } from "@/lib/book-type";

export type BrowseBookRow = {
  id: string;
  slug: string;
  title: string;
  author: string;
  authors: Array<{
    id: string;
    name: string;
    slug: string;
  }>;
  bookType?: BookType;
  bookTypes?: BookType[];
  publicationYear?: number;
  firstRecognitionYear?: number;
  publisherId?: string;
  publisher?: string;
  imprintId?: string;
  imprint?: string;
  thumbnailUrl?: string;
  primarySubject?: string;
  subjects: string[];
  primaryTopic?: string;
  topics: string[];
  awardIds: string[];
  wins: number;
  lists: number;
  score: number;
  majorWins: number;
  majorShortlists: number;
  normalShortlists: number;
  majorLonglists: number;
  normalLonglists: number;
  hasIsbn: boolean;
  hasLibraryShelfPlacement?: boolean;
  hasPageCount: boolean;
  hasCover: boolean;
  hasSummary: boolean;
  hasPublisher: boolean;
  /** ISO 639-1 code of the language the work was written in. Absent means English. */
  originalLanguage?: string;
  /** English original, or a confirmed translation. See lib/book-language. */
  readableInEnglish: boolean;
  /** Title of the confirmed English edition, when the work is a translation. */
  englishTitle?: string;
  searchText: string;
  recognitionByRegion?: Record<AwardRegionFilter, BrowseBookRecognitionStats>;
};

export type BrowseBookRecognitionStats = {
  awardIds: string[];
  firstRecognitionYear?: number;
  lists: number;
  majorLonglists: number;
  majorShortlists: number;
  majorWins: number;
  normalLonglists: number;
  normalShortlists: number;
  score: number;
  wins: number;
};

export type BrowseLinkRow = {
  id: string;
  slug: string;
  name: string;
  count: number;
};

/** A book that won a prize in the most recent year, shown on the homepage shelf. */
export type RecentWinner = {
  bookId: string;
  slug: string;
  title: string;
  author: string;
  thumbnailUrl?: string;
  prize: string;
  year: number;
  major: boolean;
};

/** Every prize winner, grouped by prize, for the homepage "Surprise me" button. */
export type SurpriseWinners = {
  generatedAt: string;
  prizes: Array<{ name: string; winners: Array<[slug: string, year: number]> }>;
};

export type BrowseAwardRow = {
  id: string;
  awardIds: string[];
  slug: string;
  name: string;
  shortName?: string;
  description: string;
  geography?: string;
  bookType?: BookType;
  bookTypes?: BookType[];
  subjects: string[];
  submission?: AwardSubmission;
  typeLabel: string;
  yearRange: string;
  records: number;
  searchText: string;
};

export type BrowseSubjectRow = {
  id: string;
  slug: string;
  name: string;
  bookType?: BookType;
  description: string;
  bookCount: number;
  topBook?: {
    id: string;
    slug: string;
    title: string;
    author: string;
    publicationYear?: number;
  };
  searchText: string;
};

export type BrowseFilterKey = `${AwardRegionFilter}:${"all" | "fiction" | "nonfiction"}`;

export type BrowseData = {
  generatedAt: string;
  stats: {
    books: number;
    appearances: number;
    programs: number;
    prizes: number;
    imprints: number;
  };
  books: BrowseBookRow[];
  home: Record<BrowseFilterKey, {
    subjects: BrowseLinkRow[];
    awards: BrowseLinkRow[];
    recentWinners: RecentWinner[];
  }>;
  awards: BrowseAwardRow[];
  subjects: Record<BrowseFilterKey, BrowseSubjectRow[]>;
};
