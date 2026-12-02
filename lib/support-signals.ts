/** Lets any component tell the donation card that the reader just saved or shared something. */
export const SUPPORT_MOMENT_EVENT = "book-prize-index:support-moment";

export type SupportSignal = "saved" | "shared";

export function signalSupportMoment(kind: SupportSignal) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<SupportSignal>(SUPPORT_MOMENT_EVENT, { detail: kind }));
}
