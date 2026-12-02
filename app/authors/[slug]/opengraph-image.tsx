import { authorsBySlug, booksByAuthorId } from "@/lib/authors";
import { getBookStats } from "@/lib/data";
import { loadShareCovers, renderShareCard, SHARE_CARD_SIZE } from "@/lib/share-card";

export const runtime = "nodejs";
export const revalidate = 86400;
export const alt = "An author on The Book Prize Index";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const author = authorsBySlug.get(slug);
  const books = [...(author ? booksByAuthorId.get(author.id) ?? [] : [])]
    .sort((a, b) => getBookStats(b.id).score - getBookStats(a.id).score);
  const totals = books.reduce(
    (sum, book) => {
      const stats = getBookStats(book.id);
      return { wins: sum.wins + stats.wins, lists: sum.lists + stats.lists };
    },
    { wins: 0, lists: 0 },
  );
  const lines = [
    `${books.length} prize-recognized ${books.length === 1 ? "book" : "books"}`,
    totals.wins ? `${totals.wins} ${totals.wins === 1 ? "win" : "wins"}` : "",
    totals.lists ? `${totals.lists} ${totals.lists === 1 ? "listing" : "listings"}` : "",
  ].filter(Boolean);
  return renderShareCard({
    eyebrow: "Author",
    title: author?.name ?? "Author",
    lines,
    covers: await loadShareCovers(books, books.length === 1 ? 1 : 5),
    coverLayout: books.length === 1 ? "single" : "fan",
    footer: books[0] ? `Most recognized: ${books[0].title}` : "Prize-recognized books",
  });
}
