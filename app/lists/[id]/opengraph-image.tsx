import { booksById } from "@/lib/data";
import { readSharedSemanticList } from "@/lib/semantic-list-storage";
import { loadShareCovers, renderShareCard, SHARE_CARD_SIZE } from "@/lib/share-card";
import type { Book } from "@/lib/types";

export const runtime = "nodejs";
export const revalidate = 31_536_000;
export const alt = "A search result list from The Book Prize Index";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const snapshot = await readSharedSemanticList(id);
  const books = (snapshot?.results ?? []).map((result) => booksById.get(result.bookId)).filter((book): book is Book => Boolean(book));
  const total = snapshot?.results.length ?? 0;
  const query = snapshot?.query.replace(/\s+/g, " ").trim() ?? "";
  const showQuery = snapshot && query.toLowerCase() !== snapshot.title.toLowerCase();
  return renderShareCard({
    eyebrow: `${total} ${total === 1 ? "book" : "books"} · Meaning search`,
    title: snapshot?.title ?? "Shared list",
    subtitle: showQuery ? `“${query}”` : undefined,
    lines: books.slice(0, 3).map((book, index) => `${index + 1}. ${book.title}`),
    covers: await loadShareCovers(books, 5),
    coverLayout: "fan",
    footer: "A list from The Book Prize Index",
  });
}
