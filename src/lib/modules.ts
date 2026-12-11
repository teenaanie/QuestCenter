export type ModuleInput = { title: string; hours: number; topics: string[] };

/**
 * One module per line: "Title | hours | topic; topic; topic".
 * Hours and topics are optional. Blank lines are skipped.
 */
export function parseModules(text: string): { ok: true; modules: ModuleInput[] } | { ok: false; message: string } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { ok: false, message: "Add at least one module." };
  if (lines.length > 60) return { ok: false, message: "Keep it to 60 modules or fewer." };
  const modules: ModuleInput[] = [];
  for (const [i, line] of lines.entries()) {
    const [title = "", hours = "", topics = ""] = line.split("|").map((c) => c.trim());
    if (title.length < 2 || title.length > 120) return { ok: false, message: `Line ${i + 1}: give the module a title (up to 120 characters).` };
    const h = hours === "" ? 0 : Number(hours);
    if (!Number.isInteger(h) || h < 0 || h > 500) return { ok: false, message: `Line ${i + 1}: hours should be a whole number.` };
    modules.push({ title, hours: h, topics: topics.split(";").map((t) => t.trim()).filter(Boolean).slice(0, 30) });
  }
  return { ok: true, modules };
}

export function formatModules(modules: ModuleInput[]): string {
  return modules.map((m) => [m.title, m.hours || "", (m.topics ?? []).join("; ")].join(" | ").replace(/( \| )+$/, "")).join("\n");
}
