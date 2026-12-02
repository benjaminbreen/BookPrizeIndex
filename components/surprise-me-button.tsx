"use client";

import { Dices } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SurpriseWinners } from "@/lib/browse-types";
import { showToast } from "@/lib/toast";

let winnersRequest: Promise<SurpriseWinners> | null = null;

/** The winner list is a static file (about 170 KB compressed), fetched once, on first hover or click. */
function loadWinners() {
  winnersRequest ??= fetch("/data/surprise-winners.json").then((response) => {
    if (!response.ok) throw new Error(`Winner list returned ${response.status}`);
    return response.json() as Promise<SurpriseWinners>;
  });
  winnersRequest.catch(() => {
    winnersRequest = null;
  });
  return winnersRequest;
}

function pick<T>(items: T[]) {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * Opens a random prize winner. It picks a prize first, then a winner of that prize,
 * so the small and specialist prizes come up as often as the famous ones.
 */
export function SurpriseMeButton({ className = "" }: { className?: string }) {
  const router = useRouter();
  const [rolling, setRolling] = useState(false);

  async function surprise() {
    if (rolling) return;
    setRolling(true);
    try {
      const data = await loadWinners();
      const prize = pick(data.prizes.filter((entry) => entry.winners.length));
      const [slug, year] = pick(prize.winners);
      showToast(`Winner of the ${prize.name}, ${year}`);
      router.push(`/books/${slug}`);
      // The page changes, so the dice keep rolling until it does.
    } catch {
      setRolling(false);
      showToast("Could not pick a book. Try again.");
    }
  }

  return (
    <button
      aria-busy={rolling}
      className={`surprise-button focus-ring touch-target ${rolling ? "surprise-button-rolling" : ""} ${className}`.trim()}
      onClick={() => void surprise()}
      onFocus={() => void loadWinners().catch(() => undefined)}
      onMouseEnter={() => void loadWinners().catch(() => undefined)}
      title="Open a random prize winner"
      type="button"
    >
      <Dices aria-hidden="true" className="surprise-button-dice" size={17} />
      Surprise me
    </button>
  );
}
