/** A brief status message shown at the bottom of the screen by ToastRegion. */
export const TOAST_EVENT = "book-prize-index:toast";

export function showToast(message: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<string>(TOAST_EVENT, { detail: message }));
}
