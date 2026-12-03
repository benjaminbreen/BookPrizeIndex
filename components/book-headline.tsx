import type { BrowseBookHeadline } from "@/lib/browse-types";

const STATUS_LABELS: Record<string, string> = {
  winner: "Winner",
  co_winner: "Co-winner",
  finalist: "Finalist",
  shortlist: "Shortlist",
  longlist: "Longlist",
  honorable_mention: "Honorable mention",
  commended: "Commended",
};

/** One line naming a book's leading honour, e.g. "Winner · Booker Prize 2019". */
export function BookHeadline({ headline, className = "" }: { headline?: BrowseBookHeadline; className?: string }) {
  if (!headline) return null;
  const isWin = headline.status === "winner" || headline.status === "co_winner";
  const status = STATUS_LABELS[headline.status] ?? "Listed";
  return (
    <span className={`book-headline ${isWin ? "book-headline-win" : ""} ${className}`} title={`${status}, ${headline.label} ${headline.year}`}>
      <span className="book-headline-status">{status}</span>
      <span className="book-headline-label">{headline.label}</span>
      <span className="book-headline-year plain-number">{headline.year}</span>
    </span>
  );
}
