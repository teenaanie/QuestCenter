import Link from "next/link";
import { MAX_ROWS } from "@/lib/list-params";

/** "Showing 50 · Show more" under a list, or the empty state for a search. */
export function ListFoot({ shown, hasMore, moreHref, searching, clearHref }: {
  shown: number; hasMore: boolean; moreHref: string; searching: boolean; clearHref: string;
}) {
  if (shown === 0) {
    return (
      <p className="notice info" style={{ margin: 0 }}>
        {searching ? <>No matches. <Link href={clearHref}>Clear the search.</Link></> : "Nothing here yet."}
      </p>
    );
  }
  return (
    <p className="small muted list-foot" style={{ margin: 0 }}>
      Showing {shown}.
      {hasMore && shown < MAX_ROWS && <> <Link href={moreHref} scroll={false} className="btn secondary small-btn">Show more</Link></>}
      {hasMore && shown >= MAX_ROWS && " Narrow the search to see the rest."}
    </p>
  );
}
