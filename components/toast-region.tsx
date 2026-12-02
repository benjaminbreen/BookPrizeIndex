"use client";

import { useEffect, useRef, useState } from "react";
import { TOAST_EVENT } from "@/lib/toast";

const VISIBLE_MS = 2200;

export function ToastRegion() {
  const [message, setMessage] = useState("");
  const [visible, setVisible] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const show = (event: Event) => {
      const text = (event as CustomEvent<string>).detail;
      if (!text) return;
      setMessage(text);
      setVisible(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setVisible(false), VISIBLE_MS);
    };
    window.addEventListener(TOAST_EVENT, show);
    return () => {
      window.removeEventListener(TOAST_EVENT, show);
      window.clearTimeout(timer.current);
    };
  }, []);

  return (
    <div aria-live="polite" className={`site-toast ${visible ? "site-toast-visible" : ""}`} role="status">
      {message}
    </div>
  );
}
