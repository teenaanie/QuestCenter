/** Content module names that differ from the programme's module titles. */
const ALIASES: Record<string, string[]> = {
  "visualising data using tableau": ["tableau"],
  "introduction to python": ["python basics"],
};

const norm = (s: string) => s.trim().toLowerCase();

/** Does a content module (e.g. "Tableau") belong to a programme module title? */
export function moduleMatches(programmeModule: string, contentModule: string) {
  const p = norm(programmeModule), c = norm(contentModule);
  if (!p || !c) return false;
  if (p === c || (ALIASES[p] ?? []).includes(c)) return true;
  return p.includes(c) || c.includes(p);
}

