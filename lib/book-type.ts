export const BOOK_TYPES = [
  "nonfiction",
  "fiction",
  "poetry",
  "drama",
  "young_people",
  "mixed",
] as const;

export type BookType = (typeof BOOK_TYPES)[number];

export type BookTypeFilter = "all" | Exclude<BookType, "mixed">;

const BOOK_TYPE_SET = new Set<string>(BOOK_TYPES);

const BOOK_TYPE_LABELS: Record<BookType | BookTypeFilter, string> = {
  all: "All",
  nonfiction: "Nonfiction",
  fiction: "Fiction",
  poetry: "Poetry",
  drama: "Drama",
  young_people: "Young People's",
  mixed: "Mixed",
};

const FALLBACK_SUBJECT_BY_BOOK_TYPE: Record<BookType, string> = {
  nonfiction: "General Nonfiction",
  fiction: "General Fiction",
  poetry: "Poetry",
  drama: "Drama",
  young_people: "Young People's Literature",
  mixed: "General Nonfiction",
};

export function isBookType(value: unknown): value is BookType {
  return typeof value === "string" && BOOK_TYPE_SET.has(value);
}

export function normalizeBookType(value: string | undefined | null): BookType | undefined {
  if (!value) return undefined;
  const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (normalized === "non_fiction") return "nonfiction";
  if (normalized === "young_adult" || normalized === "children" || normalized === "childrens") return "young_people";
  return isBookType(normalized) ? normalized : undefined;
}

export function normalizeBookTypeFilter(value: string | undefined | null): BookTypeFilter {
  if (!value || value === "all") return "all";
  const parsed = normalizeBookType(value);
  if (!parsed || parsed === "mixed") return "all";
  return parsed;
}

export function bookTypeLabel(type: BookType | BookTypeFilter): string {
  return BOOK_TYPE_LABELS[type];
}

/**
 * Resolve a book or award category's primary type.
 *
 * The V1 catalog was nonfiction-only, so an absent `bookType` safely defaults
 * to `"nonfiction"` rather than `"unknown"`.
 */
export function effectiveBookType(bookType?: BookType): BookType {
  return bookType ?? "nonfiction";
}

/**
 * Resolve all book types associated with a book, award, or award program.
 * Preserves crossover books and multi-category programs while defaulting V1
 * records without an explicit field to `["nonfiction"]`.
 */
export function effectiveBookTypes(entity: { bookType?: BookType; bookTypes?: BookType[] }): BookType[] {
  const values = new Set<BookType>();
  if (entity.bookTypes?.length) {
    for (const item of entity.bookTypes) {
      if (isBookType(item)) values.add(item);
    }
  }
  if (entity.bookType && isBookType(entity.bookType)) {
    values.add(entity.bookType);
  }
  if (!values.size) values.add("nonfiction");
  return [...values];
}

export function matchesBookTypeFilter(
  entity: { bookType?: BookType; bookTypes?: BookType[] },
  filter?: BookTypeFilter,
): boolean {
  if (!filter || filter === "all") return true;
  const types = effectiveBookTypes(entity);
  if (types.includes(filter)) return true;
  if (types.includes("mixed") && (filter === "fiction" || filter === "nonfiction")) return true;
  return false;
}

export function fallbackSubjectForBookType(bookType?: BookType): string {
  return FALLBACK_SUBJECT_BY_BOOK_TYPE[effectiveBookType(bookType)];
}

export function isFallbackSubjectName(subject: string): boolean {
  return subject === "General Nonfiction" || subject === "General Fiction";
}
