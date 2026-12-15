/** Shared handling of `?q=` and `?page=` for long lists (search, Previous / Next pages). */
type Search = Record<string, string | string[] | undefined>;

/** Rows per page: 10 for most lists; students use 20. */
export const PAGE = 10;
export const STUDENT_PAGE = 20;

export const str = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : "");

/** The search text, trimmed and capped. */
export function searchText(sp: Search, param = "q") {
  return str(sp[param]).trim().slice(0, 80);
}

/**
 * Which page of a list to show (`?page=2`). `from`/`to` are for `.range(from, to)`,
 * which fetches one row more than a page so we know whether there is a next page.
 */
export function pageOf(sp: Search, size = PAGE) {
  const n = Number.parseInt(str(sp.page), 10);
  const page = Number.isFinite(n) && n > 0 ? Math.min(n, 5000) : 1;
  const from = (page - 1) * size;
  return { page, size, from, to: from + size };
}

/** One page of rows fetched with one extra, and whether a next page exists. */
export function pageRows<T>(rows: T[] | null | undefined, size = PAGE) {
  const all = rows ?? [];
  return { rows: all.slice(0, size), hasNext: all.length > size };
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

/** Another page of the same list, keeping every filter. */
export function pageHref(path: string, sp: Search, page: number) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) { const s = str(v); if (s && k !== "limit" && k !== "page") p.set(k, s); }
  if (page > 1) p.set("page", String(page));
  return `${path}${p.size ? `?${p}` : ""}`;
}

/** The page with the search cleared (other filters kept). */
export function clearHref(path: string, sp: Search) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) { const s = str(v); if (s && k !== "limit" && k !== "page" && k !== "q") p.set(k, s); }
  return `${path}${p.size ? `?${p}` : ""}`;
}
