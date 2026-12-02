"use client";

import { ArrowUpRight, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { DONATE_URL, MONTHLY_SUPPORT_LABEL, MONTHLY_SUPPORT_URL, NEWSLETTER_URL } from "@/lib/support-links";
import {
  dismissSupportPrompt,
  parseSupportState,
  recordDistinctBookView,
  recordDonateClick,
  recordSupportMoment,
  recordVisitDay,
  SUPPORT_STORAGE_KEY,
  type SupportMoment,
  type SupportPromptReason,
  type SupportState,
} from "@/lib/support-prompt-session";
import { SUPPORT_MOMENT_EVENT, type SupportSignal } from "@/lib/support-signals";

type SupportPromptContextValue = {
  recordBookView: (bookIdOrSlug: string) => void;
};

const SupportPromptContext = createContext<SupportPromptContextValue>({
  recordBookView: () => undefined,
});

function readState(): SupportState {
  try {
    return parseSupportState(window.localStorage.getItem(SUPPORT_STORAGE_KEY));
  } catch {
    return parseSupportState(null);
  }
}

function writeState(state: SupportState) {
  try {
    window.localStorage.setItem(SUPPORT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private browsing can refuse storage; the card then behaves as if each visit were the first.
  }
}

function isDonateLink(target: EventTarget | null) {
  const anchor = target instanceof Element ? target.closest("a[href]") : null;
  return anchor instanceof HTMLAnchorElement && [DONATE_URL, MONTHLY_SUPPORT_URL].some((url) => anchor.href.startsWith(url));
}

export function SupportPromptProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const viewedBooksRef = useRef(new Set<string>());
  const askedThisVisitRef = useRef(false);
  const [pendingReason, setPendingReason] = useState<SupportPromptReason | null>(null);
  const [reason, setReason] = useState<SupportPromptReason | null>(null);

  const handleMoment = useCallback((moment: SupportMoment) => {
    const result = recordSupportMoment(readState(), moment, Date.now());
    writeState(result.state);
    if (!result.reason || askedThisVisitRef.current) return;
    askedThisVisitRef.current = true;
    setPendingReason(result.reason);
  }, []);

  const recordBookView = useCallback((bookIdOrSlug: string) => {
    if (recordDistinctBookView(viewedBooksRef.current, bookIdOrSlug).added) handleMoment({ kind: "book-view" });
  }, [handleMoment]);

  useEffect(() => {
    writeState(recordVisitDay(readState(), Date.now()));

    const onSignal = (event: Event) => {
      const kind = (event as CustomEvent<SupportSignal>).detail;
      if (kind === "saved" || kind === "shared") handleMoment({ kind });
    };
    const onClick = (event: MouseEvent) => {
      if (!isDonateLink(event.target)) return;
      writeState(recordDonateClick(readState(), Date.now()));
      setPendingReason(null);
      setReason(null);
    };
    window.addEventListener(SUPPORT_MOMENT_EVENT, onSignal);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener(SUPPORT_MOMENT_EVENT, onSignal);
      document.removeEventListener("click", onClick, true);
    };
  }, [handleMoment]);

  useEffect(() => {
    const match = pathname.match(/^\/books\/([^/]+)$/);
    if (match?.[1]) recordBookView(`book-${decodeURIComponent(match[1])}`);
  }, [pathname, recordBookView]);

  // Wait for the book drawer to close, and give a "Link copied" or "Saved" toast time to finish.
  useEffect(() => {
    if (!pendingReason) return;
    let timer = 0;
    const tryShow = () => {
      if (document.querySelector(".book-drawer-layer")) {
        timer = window.setTimeout(tryShow, 1000);
        return;
      }
      setReason(pendingReason);
      setPendingReason(null);
    };
    timer = window.setTimeout(tryShow, pendingReason === "books" ? 800 : 2600);
    return () => window.clearTimeout(timer);
  }, [pendingReason]);

  const close = useCallback(() => {
    writeState(dismissSupportPrompt(readState(), Date.now()));
    setReason(null);
  }, []);

  return (
    <SupportPromptContext.Provider value={{ recordBookView }}>
      {children}
      {reason ? <SupportCard onClose={close} reason={reason} /> : null}
    </SupportPromptContext.Provider>
  );
}

export function useSupportPrompt() {
  return useContext(SupportPromptContext);
}

const LEADS: Record<SupportPromptReason, string> = {
  books: "Finding good books here?",
  saved: "Building a reading list?",
  shared: "Thanks for sharing the index.",
};

function SupportCard({ reason, onClose }: { reason: SupportPromptReason; onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector(".book-drawer-layer")) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <aside aria-labelledby="support-card-title" className="support-card" role="complementary">
      <button aria-label="Close" className="support-card-close focus-ring" onClick={onClose} type="button">
        <X aria-hidden="true" size={15} />
      </button>
      <p className="support-card-title" id="support-card-title">
        {LEADS[reason]}
      </p>
      <p className="support-card-body">
        The Book Prize Index is free, with no ads or accounts. Readers&rsquo; donations pay for hosting, the AI search,
        and keeping prize records up to date.
      </p>
      <div className="support-card-actions">
        <a className="support-card-donate focus-ring" href={DONATE_URL} rel="noreferrer" target="_blank">
          Donate
          <ArrowUpRight aria-hidden="true" size={14} />
        </a>
        <a className="support-card-secondary focus-ring" href={MONTHLY_SUPPORT_URL} rel="noreferrer" target="_blank">
          Or give {MONTHLY_SUPPORT_LABEL}
        </a>
      </div>
      <p className="support-card-note">
        You can also support the research behind it by{" "}
        <a className="support-card-secondary focus-ring" href={NEWSLETTER_URL} onClick={onClose} rel="noreferrer" target="_blank">
          subscribing to Res Obscura
        </a>
        .
      </p>
    </aside>
  );
}
