import Link from "next/link";
import { PAGE } from "@/lib/list-params";

/**
 * Under a long list: "Showing 26–50" with Previous and Next. Page 1 has no
 * Previous; the last page has no Next. Or the empty state for a search.
 */
export function ListFoot({ page, size = PAGE, shown, hasNext, prevHref, nextHref, searching, clearHref }: {
  page: number; size?: number; shown: number; hasNext: boolean; prevHref: string; nextHref: string; searching: boolean; clearHref: string;
}) {
  if (shown === 0) {
    return (
      <p className="notice info" style={{ margin: 0 }}>
        {page > 1 ? <>No more results. <Link href={prevHref}>Go back a page.</Link></>
          : searching ? <>No matches. <Link href={clearHref}>Clear the search.</Link></> : "Nothing here yet."}
      </p>
    );
  }
  const first = (page - 1) * size + 1;
  return (
    <nav className="pager" aria-label="Pages">
      <span className="small muted">Showing {first}–{first + shown - 1}{page > 1 || hasNext ? ` · page ${page}` : ""}</span>
      <span className="pager-buttons">
        {page > 1 && <Link href={prevHref} scroll={false} className="btn secondary small-btn" rel="prev">← Previous</Link>}
        {hasNext && <Link href={nextHref} scroll={false} className="btn secondary small-btn" rel="next">Next →</Link>}
      </span>
    </nav>
  );
}
