import { appearancesByBookId, awardsById, booksBySlug, statusLabels } from "@/lib/data";
import { loadShareCover, renderShareCard, SHARE_CARD_SIZE } from "@/lib/share-card";
import { bookTypeLabel, effectiveBookType } from "@/lib/book-type";
import type { AwardAppearance } from "@/lib/types";

export const runtime = "nodejs";
export const revalidate = 86400;
export const alt = "A book on The Book Prize Index";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = booksBySlug.get(slug);
  if (!book) {
    return renderShareCard({ eyebrow: "Book", title: "The Book Prize Index", covers: [], coverLayout: "single", footer: "Prize-recognized books" });
  }
  const appearances = [...(appearancesByBookId.get(book.id) ?? [])].sort(compareForCard);
  const lines = appearances.slice(0, 3).map((appearance) => {
    const award = awardsById.get(appearance.awardId);
    return `${statusLabels[appearance.status]} · ${award?.shortName ?? award?.name ?? "Prize"} · ${appearance.year}`;
  });
  const more = appearances.length - lines.length;
  const authors = book.authors.map((author) => author.name).join(", ");
  return renderShareCard({
    eyebrow: [bookTypeLabel(effectiveBookType(book.bookType)), book.publicationYear].filter(Boolean).join(" · "),
    title: book.title,
    subtitle: authors ? `by ${authors}` : undefined,
    lines,
    covers: [await loadShareCover(book)],
    coverLayout: "single",
    footer: more > 0 ? `and ${more} more prize ${more === 1 ? "listing" : "listings"}` : "Prize-recognized books",
  });
}

function compareForCard(a: AwardAppearance, b: AwardAppearance) {
  const win = (status: AwardAppearance["status"]) => Number(status === "winner" || status === "co_winner");
  const major = (appearance: AwardAppearance) => Number(awardsById.get(appearance.awardId)?.awardType === "major_award");
  return win(b.status) - win(a.status) || major(b) - major(a) || b.year - a.year || a.statusRank - b.statusRank;
}
