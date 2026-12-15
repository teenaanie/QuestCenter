import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Module } from "@/lib/data";

/** One of a batch's programmes, in the order the batch runs them (migration 0041). */
export type ProgrammeInfo = {
  id: string; code: string; title: string; hours: number; modules: Module[]; about: string | null; website: string | null;
};

type Row = { batch_id: string; position: number; programme: ProgrammeRow | ProgrammeRow[] | null };
type ProgrammeRow = { id: string; code: string; title: string; hours: number | null; modules: Module[] | null; about?: string | null; website?: string | null };

/** Programmes for each batch, main one first. Runs as the signed-in person. */
export async function programmesFor(batchIds: string[]): Promise<Map<string, ProgrammeInfo[]>> {
  const out = new Map<string, ProgrammeInfo[]>();
  if (batchIds.length === 0) return out;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("batch_programme")
    .select("batch_id, position, programme:programme_id(id, code, title, hours, modules, about, website)")
    .in("batch_id", batchIds)
    .order("position")
    .limit(batchIds.length * 6);
  if (error) throw new Error(`Couldn't load programmes (${error.code})`);
  for (const r of (data ?? []) as Row[]) {
    const p = Array.isArray(r.programme) ? r.programme[0] : r.programme;
    if (!p) continue;
    const list = out.get(r.batch_id) ?? [];
    list.push({
      id: p.id, code: p.code, title: p.title, hours: p.hours ?? 0, modules: (p.modules ?? []) as Module[],
      about: p.about ?? null, website: p.website ?? null,
    });
    out.set(r.batch_id, list);
  }
  return out;
}

/** The batch-level view of several programmes: names joined, hours added, modules in order. */
export function combine(list: ProgrammeInfo[]) {
  return {
    ids: list.map((p) => p.id),
    code: list.map((p) => p.code).join(" + "),
    title: list.map((p) => p.title).join(" + "),
    hours: list.reduce((n, p) => n + p.hours, 0),
    modules: list.flatMap((p) => p.modules),
  };
}

type Nested = { title: string; hours: number | null; code?: string };
/**
 * For a batch row read with `programme:programme_id(...)` and
 * `batch_programme(position, programme:programme_id(...))`: every programme, main first.
 */
export function nestedProgrammes(batch: { programme?: unknown; batch_programme?: unknown } | null | undefined): Nested[] {
  if (!batch) return [];
  const one = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? v[0] : v) ?? undefined;
  const list = ((batch.batch_programme ?? []) as { position: number; programme: Nested | Nested[] | null }[])
    .slice().sort((a, b) => a.position - b.position).map((r) => one(r.programme)).filter(Boolean) as Nested[];
  if (list.length) return list;
  const main = one(batch.programme as Nested | Nested[] | null);
  return main ? [main] : [];
}
