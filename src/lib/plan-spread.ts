/**
 * Builds a plan without AI: spreads a programme's modules across the batch's
 * weeks or months in proportion to each module's hours, keeping their order.
 * The teacher edits the result before approving it.
 */
export type SpreadModule = { title: string; hours: number; topics: string[] };
export type SpreadUnit = { title: string; module_title: string; topics: string[]; outcomes: string[] };

export function spreadModules(modules: SpreadModule[], count: number): SpreadUnit[] {
  if (count <= 0) return [];
  if (modules.length === 0) {
    return Array.from({ length: count }, (_, i) => ({ title: `Unit ${i + 1}`, module_title: "", topics: [], outcomes: [] }));
  }
  const weights = modules.map((m) => (m.hours > 0 ? m.hours : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  // Which units each module occupies: from its start to its end on a 0..count scale.
  let start = 0;
  const groups: number[][] = Array.from({ length: count }, () => []);
  modules.forEach((_, mi) => {
    const end = start + (weights[mi] / total) * count;
    const first = Math.min(count - 1, Math.floor(start + 1e-9));
    const last = Math.min(count - 1, Math.max(first, Math.ceil(end - 1e-9) - 1));
    // A short module that doesn't fill a whole unit shares the unit its middle falls in.
    if (end - start < 1) groups[Math.min(count - 1, Math.floor((start + end) / 2))].push(mi);
    else for (let u = first; u <= last; u++) groups[u].push(mi);
    start = end;
  });
  // A unit left empty (rounding) takes the module before it.
  for (let u = 0; u < count; u++) if (groups[u].length === 0) groups[u] = [...(groups[u - 1] ?? [0]).slice(-1)];

  return groups.map((g, u) => {
    if (g.length > 1) {
      const ms = g.map((i) => modules[i]);
      return { title: ms.map((m) => m.title).join(" and "), module_title: ms[0].title, topics: ms.flatMap((m) => m.topics).slice(0, 8), outcomes: [] };
    }
    const mi = g[0];
    const span = groups.map((x, i) => (x.length === 1 && x[0] === mi ? i : -1)).filter((i) => i >= 0);
    const part = span.indexOf(u);
    const m = modules[mi];
    const per = Math.ceil(m.topics.length / span.length) || 0;
    const topics = per ? m.topics.slice(part * per, part * per + per) : [];
    return {
      title: span.length > 1 ? `${m.title} (part ${part + 1} of ${span.length})` : m.title,
      module_title: m.title,
      topics: topics.length ? topics : ["Practice and revision"],
      outcomes: [],
    };
  });
}
