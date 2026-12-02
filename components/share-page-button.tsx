"use client";

import { Share2 } from "lucide-react";
import { signalSupportMoment } from "@/lib/support-signals";
import { showToast } from "@/lib/toast";

/**
 * Shares the current page. Phones and tablets get the system share sheet;
 * elsewhere the link is copied and a short confirmation appears.
 */
export function SharePageButton({
  title,
  className = "share-page-button focus-ring inline-flex items-center justify-center gap-2 border hairline px-3 py-2.5 text-sm transition",
  label = "Share",
}: {
  title: string;
  className?: string;
  label?: string;
}) {
  async function share() {
    const url = `${window.location.origin}${window.location.pathname}`;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    if (touch && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url });
        signalSupportMoment("shared");
        return;
      } catch (error) {
        // Closing the share sheet is not an error worth reporting.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    const copied = await copyText(url);
    showToast(copied ? "Link copied" : "Could not copy the link");
    if (copied) signalSupportMoment("shared");
  }

  return (
    <button className={className} onClick={() => void share()} type="button">
      <Share2 aria-hidden="true" size={15} />
      {label}
    </button>
  );
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Some embedded browsers block the clipboard API; the older copy command still works there.
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    return copied;
  }
}
