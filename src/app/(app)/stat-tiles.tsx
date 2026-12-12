/**
 * A row of numbers at the top of a dashboard. Two per row on a phone, as many
 * as fit (at least 160 px each) on a wider screen. A tile with `href` is a link.
 */
export type StatTile = { label: string; value: string | number; hint?: string; href?: string; tone?: "ok" | "warn" | "risk" };

export function StatTiles({ tiles }: { tiles: StatTile[] }) {
  return (
    <ul className="stat-tiles" role="list" style={{ "--n": tiles.length } as React.CSSProperties}>
      {tiles.map((t) => {
        const body = (
          <>
            <span className="stat-value">{t.value}</span>
            <span className="stat-label">{t.label}</span>
            {t.hint && <span className="stat-hint">{t.hint}</span>}
          </>
        );
        return (
          <li key={t.label} className={`stat-tile${t.tone ? ` ${t.tone}` : ""}`}>
            {t.href ? <a href={t.href}>{body}</a> : <div>{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}
