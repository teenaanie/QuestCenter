/** Shared handling of `?q=` and `?limit=` for long lists (search, "Show more"). */
type Search = Record<string, string | string[] | undefined>;

export const PAGE = 50;
export const MAX_ROWS = 500;

export const str = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : "");

/** The search text, trimmed and capped. */
export function searchText(sp: Search, param = "q") {
  return str(sp[param]).trim().slice(0, 80);
}

/** How many rows to show: 50, then +50 per "Show more", at most 500. */
export function rowLimit(sp: Search) {
  const n = Number.parseInt(str(sp.limit), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.ceil(n / PAGE) * PAGE, MAX_ROWS) : PAGE;
}

/**
 * Text for a PostgREST `ilike` pattern: `%` and `_` match literally, and
 * characters that break the `or(...)` filter syntax are dropped.
 */
export function ilikeText(q: string) {
  return q.replace(/[,()*"\\]/g, " ").replace(/[%_]/g, (c) => `\\${c}`);
}

/** Case-insensitive "contains" for lists filtered in the app. */
export function matches(q: string, ...fields: (string | null | undefined)[]) {
  if (!q) return true;
  const t = q.toLowerCase();
  return fields.some((f) => (f ?? "").toLowerCase().includes(t));
}

/** The same page with more rows, keeping every other filter. */
export function moreHref(path: string, sp: Search, limit: number) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) { const s = str(v); if (s && k !== "limit") p.set(k, s); }
  p.set("limit", String(Math.min(limit + PAGE, MAX_ROWS)));
  return `${path}?${p}`;
}

/** The page with the search cleared (other filters kept). */
export function clearHref(path: string, sp: Search) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) { const s = str(v); if (s && k !== "limit" && k !== "q") p.set(k, s); }
  return `${path}${p.size ? `?${p}` : ""}`;
}
