import { booksBySubject, getBookStats, subjectsBySlug } from "@/lib/data";
import { loadShareCovers, renderShareCard, SHARE_CARD_SIZE } from "@/lib/share-card";

export const runtime = "nodejs";
export const revalidate = 86400;
export const alt = "A subject on The Book Prize Index";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const subject = subjectsBySlug.get(slug);
  const books = [...(subject ? booksBySubject.get(subject.name) ?? [] : [])]
    .sort((a, b) => getBookStats(b.id).score - getBookStats(a.id).score);
  const withCovers = books.filter((book) => book.thumbnailUrl);
  const wins = books.filter((book) => getBookStats(book.id).wins > 0).length;
  const count = subject?.bookCount ?? books.length;
  return renderShareCard({
    eyebrow: "Subject",
    title: subject?.name ?? "Subject",
    subtitle: `${count.toLocaleString("en-US")} prize-recognized ${count === 1 ? "book" : "books"}`,
    lines: wins ? [`${wins.toLocaleString("en-US")} prize ${wins === 1 ? "winner" : "winners"}`] : [],
    covers: await loadShareCovers(withCovers.length ? withCovers : books, 5),
    coverLayout: "fan",
    footer: books[0] ? `Most recognized: ${books[0].title}` : "Prize-recognized books",
  });
}
