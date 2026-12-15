import { createClient } from "@/lib/supabase/server";
import { moduleMatches } from "@/lib/module-match";

export type Material = { title: string; url: string | null; kind: string };

/**
 * TQC material for each programme module, from the tutor's indexed content (FR-PLAN-4).
 * One entry per source document, slides and notebooks first.
 */
export async function materialsByModule(programmeIds: string | string[], moduleTitles: string[]) {
  const ids = Array.isArray(programmeIds) ? programmeIds : [programmeIds];
  const supabase = await createClient();
  const { data } = await supabase
    .from("content_chunk").select("module_title, source_title, source_kind, source_url")
    .in("programme_id", ids).limit(2000);
  const order = ["video", "slides", "notebook", "notes", "assignment", "curriculum"];
  const out = new Map<string, Material[]>();
  for (const m of moduleTitles) {
    const seen = new Map<string, Material>();
    for (const r of data ?? []) {
      if (!r.module_title || !moduleMatches(m, r.module_title)) continue;
      const key = `${r.source_kind}|${r.source_title}`;
      if (!seen.has(key)) seen.set(key, { title: r.source_title.trim(), url: r.source_url, kind: r.source_kind });
    }
    out.set(m, [...seen.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)));
  }
  return out;
}
