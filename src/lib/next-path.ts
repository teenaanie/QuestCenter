/**
 * Where to send someone after sign-in. Only a short list of our own pages is
 * allowed, so a link can never bounce a person to another site.
 */
export function safeNext(v: unknown): string | null {
  return typeof v === "string" && /^\/join\/[a-z0-9]{8}$/.test(v) ? v : null;
}

/** The same check, read from the address bar in the browser (at click time). */
export function nextFromLocation(): string | null {
  if (typeof window === "undefined") return null;
  return safeNext(new URLSearchParams(window.location.search).get("next"));
}
