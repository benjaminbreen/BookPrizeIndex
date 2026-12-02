"use client";

import { useCallback, useEffect, useState } from "react";

const BOOK_TYPE_STORAGE_KEY = "book-prize-book-type";

export type BookTypeChoice = "all" | "fiction" | "nonfiction";

/** Remembers the home page's Book Type choice across visits, like useAwardRegion does for Region. */
export function useBookTypeChoice() {
  const [bookType, setBookTypeState] = useState<BookTypeChoice>("all");

  useEffect(() => {
    try {
      const stored = localStorage.getItem(BOOK_TYPE_STORAGE_KEY);
      if (stored === "fiction" || stored === "nonfiction") setBookTypeState(stored);
    } catch {
      // Storage can be unavailable in privacy-restricted browser contexts.
    }
  }, []);

  const setBookType = useCallback((next: BookTypeChoice) => {
    setBookTypeState(next);
    try {
      if (next === "all") localStorage.removeItem(BOOK_TYPE_STORAGE_KEY);
      else localStorage.setItem(BOOK_TYPE_STORAGE_KEY, next);
    } catch {
      // The filter still works for the current page when storage is unavailable.
    }
  }, []);

  return [bookType, setBookType] as const;
}
