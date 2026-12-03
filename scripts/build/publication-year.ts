// Publication-year sanity rules shared by the enrichment passes, the build and the quality report.
//
// Prizes almost always recognize a book within a year or two of publication. A catalog record dated
// well before a book's first prize appearance is far more often a different volume by the same author
// (Caro's earlier Johnson volumes, Frank's earlier Dostoevsky volumes), a translation, or a polluted
// Open Library work record than a genuinely old book. Genuine cases (translation prizes, revised
// editions, retrospective awards) are confirmed by a source-backed `publicationYear` in
// sources/curation.json.

/** A publication year may follow the first prize appearance by this much (prize years can lead publication). */
export const MAX_YEARS_AFTER_FIRST_RECOGNITION = 3;

/** Automated passes may not set a year more than this many years before the first prize appearance. */
export const MAX_YEARS_BEFORE_FIRST_RECOGNITION = 5;

/** The build drops any uncurated year this far before the first prize appearance. */
export const BUILD_DROP_YEARS_BEFORE_FIRST_RECOGNITION = 30;

export function firstRecognitionYearOf(years: Iterable<number>): number | undefined {
  let first: number | undefined;
  for (const year of years) {
    if (Number.isFinite(year) && (first === undefined || year < first)) first = year;
  }
  return first;
}

/**
 * True when a catalog record dated `publicationYear` predates the first prize appearance by more than
 * the automated window, i.e. it most likely describes a different book or edition.
 */
export function predatesFirstRecognition(publicationYear: number | undefined, firstRecognitionYear: number | undefined) {
  if (!publicationYear || !firstRecognitionYear) return false;
  return publicationYear < firstRecognitionYear - MAX_YEARS_BEFORE_FIRST_RECOGNITION;
}

/** Whether an automated enrichment pass may set this publication year. */
export function isPlausibleEnrichedPublicationYear(
  publicationYear: number,
  firstRecognitionYear: number | undefined,
  currentYear = new Date().getFullYear(),
) {
  if (publicationYear < 1500 || publicationYear > currentYear + 1) return false;
  if (!firstRecognitionYear) return true;
  if (publicationYear > firstRecognitionYear + MAX_YEARS_AFTER_FIRST_RECOGNITION) return false;
  return !predatesFirstRecognition(publicationYear, firstRecognitionYear);
}

/** Whether the build should drop an uncurated publication year outright. */
export function isGrosslyImplausiblePublicationYear(publicationYear: number | undefined, firstRecognitionYear: number | undefined) {
  if (!publicationYear || !firstRecognitionYear) return false;
  return publicationYear > firstRecognitionYear + MAX_YEARS_AFTER_FIRST_RECOGNITION
    || publicationYear < firstRecognitionYear - BUILD_DROP_YEARS_BEFORE_FIRST_RECOGNITION;
}
