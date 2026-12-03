import { notFound } from "next/navigation";
import { SubjectDetail } from "@/components/subject-detail";
import { browseBooksBySubject, browseData } from "@/lib/browse-data";
import { data, subjectsBySlug } from "@/lib/data";
import { pageMetadata } from "@/lib/site-metadata";
import { HISTORY_SUBJECT, HISTORY_SUBJECTS, rollupSubjectName } from "@/lib/subject-rollup";

export function generateStaticParams() {
  return data.subjects.map((subject) => ({ slug: subject.slug }));
}

type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params;
  const subject = subjectsBySlug.get(slug);
  if (!subject) return { title: "Subject / The Book Prize Index", robots: { index: false, follow: false } };
  return pageMetadata({
    title: `${subject.name} / The Book Prize Index`,
    description: subject.description ?? `Browse prize-recognized books about ${subject.name.toLowerCase()}.`,
    generatedImage: true,
    canonical: `/subjects/${subject.slug}`,
  });
}

export default async function SubjectPage({ params }: PageProps) {
  const { slug } = await params;
  const subject = subjectsBySlug.get(slug);
  if (!subject) notFound();
  const isHistoryLanding = subject.name === HISTORY_SUBJECT;
  const books = browseBooksBySubject.get(subject.name) ?? [];
  const displayedSubject = isHistoryLanding ? {
    ...subject,
    bookCount: books.length,
    description: "History across the United States, the wider world, and transnational or general historical subjects.",
  } : subject;
  const relatedSubjects = relatedSubjectsFor(subject.name, books);
  return (
    <SubjectDetail
      awardOptions={browseData.awards}
      books={books}
      relatedSubjects={relatedSubjects}
      subdivisions={isHistoryLanding ? HISTORY_SUBJECTS.map((storedSubject) => ({
        label: storedSubject === HISTORY_SUBJECT ? "General" : storedSubject === "American History" ? "American" : "World & international",
        subject: storedSubject,
      })) : undefined}
      subject={displayedSubject}
    />
  );
}

/**
 * The subjects that most often share books with this one (a book's primary and
 * secondary subjects), so a fiction genre points to other genres rather than to
 * the biggest subjects on the site. Falls back to the largest subjects of the
 * same book type when the books carry no other subject.
 */
function relatedSubjectsFor(subjectName: string, books: Array<{ subjects: string[] }>) {
  const own = rollupSubjectName(subjectName);
  const counts = new Map<string, number>();
  for (const book of books) {
    for (const name of new Set(book.subjects.map(rollupSubjectName))) {
      if (name !== own) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  const rows = browseData.subjects["all:all"];
  const shared = rows
    .filter((row) => (counts.get(row.name) ?? 0) > 0)
    .sort((a, b) => (counts.get(b.name) ?? 0) - (counts.get(a.name) ?? 0) || a.name.localeCompare(b.name));
  const ownRow = rows.find((row) => rollupSubjectName(row.name) === own);
  const sameType = rows.filter((row) => row.bookType === ownRow?.bookType && rollupSubjectName(row.name) !== own && !counts.has(row.name));
  return [...shared, ...sameType].slice(0, 6);
}
