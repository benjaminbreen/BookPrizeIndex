/** The book text the subject classifiers see, shared by subjects:classify and the gold-set evaluation. */
import type { Award, AwardAppearance, Book } from "../lib/types";

export function classificationText(book: Book, awards: string) {
  // Deliberately excludes primarySubject/subjects so the classifier cannot echo the old keyword-derived labels.
  return [
    `Title: ${book.title}`,
    book.subtitle ? `Subtitle: ${book.subtitle}` : "",
    `Authors: ${book.authors.map((author) => author.name).join(", ")}`,
    book.publicationYear ? `Publication year: ${book.publicationYear}` : "",
    book.subjectCategories?.length ? `Catalog subject labels: ${book.subjectCategories.map((category) => category.label).join("; ")}` : "",
    book.centralFigures.length ? `Central figures: ${book.centralFigures.join(", ")}` : "",
    awards ? `Award categories: ${awards}` : "",
    book.summary ? `Description: ${book.summary.slice(0, 1800)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function awardsByBook(appearances: AwardAppearance[], awards: Award[]) {
  const awardsById = new Map(awards.map((award) => [award.id, award]));
  const map = new Map<string, Set<string>>();
  for (const appearance of appearances) {
    const award = awardsById.get(appearance.awardId);
    if (!award) continue;
    const values = map.get(appearance.bookId) ?? new Set<string>();
    values.add([award.name, award.subjectAreas.join(", ")].filter(Boolean).join(" / "));
    map.set(appearance.bookId, values);
  }
  return new Map([...map.entries()].map(([bookId, values]) => [bookId, [...values].join("; ")]));
}
