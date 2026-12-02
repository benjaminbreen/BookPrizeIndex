"use client";

import { useEffect } from "react";
import { parseSupportState, recordDonation, SUPPORT_STORAGE_KEY } from "@/lib/support-prompt-session";

export function DonationRecorder() {
  useEffect(() => {
    try {
      const state = parseSupportState(window.localStorage.getItem(SUPPORT_STORAGE_KEY));
      window.localStorage.setItem(SUPPORT_STORAGE_KEY, JSON.stringify(recordDonation(state, Date.now())));
    } catch {
      // Storage may be unavailable; the thank-you still shows.
    }
  }, []);
  return null;
}
