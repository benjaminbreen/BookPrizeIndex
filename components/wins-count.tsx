import { winsLabel } from "@/lib/recognition-score";

function majorNote(wins: number, majorWins: number) {
  if (!majorWins) return "";
  if (majorWins >= wins) return wins === 1 ? "major" : "all major";
  return `${majorWins} major`;
}

/** Table cell content: the win count with the number of major-prize wins beneath it. */
export function WinsCount({ majorWins, wins }: { majorWins: number; wins: number }) {
  const note = majorNote(wins, majorWins);
  return (
    <span className="wins-count" title={wins ? winsLabel(wins, majorWins) : undefined}>
      {wins}
      {note ? <span className="wins-count-major">{note}</span> : null}
    </span>
  );
}

/** Inline form for book cards, e.g. "7 wins (3 major)". */
export function WinsSummary({ majorWins, wins }: { majorWins: number; wins: number }) {
  const note = majorNote(wins, majorWins);
  return (
    <span className="shrink-0">
      <span className="plain-number text-[var(--ink)]">{wins}</span> {wins === 1 ? "win" : "wins"}
      {note ? <span> ({note})</span> : null}
    </span>
  );
}
