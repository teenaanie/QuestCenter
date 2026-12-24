"use client";
import { useState } from "react";

/** Previous / Next under a list inside a page. Hidden when everything fits on one page. */
function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  if (total <= size) return null;
  const first = (page - 1) * size + 1;
  const last = Math.min(page * size, total);
  return (
    <nav className="pager" aria-label="Pages">
      <span className="small muted">Showing {first}–{last} of {total}</span>
      <span className="pager-buttons">
        {page > 1 && <button type="button" className="btn secondary small-btn" onClick={() => onPage(page - 1)}>← Previous</button>}
        {last < total && <button type="button" className="btn secondary small-btn" onClick={() => onPage(page + 1)}>Next →</button>}
      </span>
    </nav>
  );
}

/** A list (`<ul>` of items) shown 10 at a time. */
export function PagedList({ items, size = 10, className = "stack", style }: {
  items: React.ReactNode[]; size?: number; className?: string; style?: React.CSSProperties;
}) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const p = Math.min(page, pages);
  return (
    <>
      <ul className={className} style={style}>{items.slice((p - 1) * size, p * size)}</ul>
      <Pager page={p} size={size} total={items.length} onPage={setPage} />
    </>
  );
}

/** A list of blocks (not a `<ul>`) shown 10 at a time. */
export function PagedBlocks({ items, size = 10 }: { items: React.ReactNode[]; size?: number }) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const p = Math.min(page, pages);
  return (
    <>
      {items.slice((p - 1) * size, p * size)}
      <Pager page={p} size={size} total={items.length} onPage={setPage} />
    </>
  );
}

/** A table shown 10 rows at a time. */
export function PagedTable({ head, rows, size = 10, className = "table", wrapClassName = "table-wrap", foot }: {
  head: React.ReactNode; rows: React.ReactNode[]; size?: number; className?: string; wrapClassName?: string; foot?: React.ReactNode;
}) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(page, pages);
  return (
    <>
      <div className={wrapClassName}>
        <table className={className}>{head}<tbody>{rows.slice((p - 1) * size, p * size)}</tbody>{foot}</table>
      </div>
      <Pager page={p} size={size} total={rows.length} onPage={setPage} />
    </>
  );
}
