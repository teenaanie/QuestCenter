import "server-only";
import { createClient } from "@/lib/supabase/server";
import { todayIST as scheduleToday } from "@/lib/schedule";
import { programmesFor, combine } from "@/lib/batch-programmes";

/**
 * Reads used by more than one page. Every query runs as the signed-in person,
 * so the database's access rules decide what comes back.
 */

export type Module = { title: string; hours: number; topics: string[] };

export type Background = {
  degree?: string;
  year?: string;
  assessment_score?: number;
  english_level?: string;
};

export type StudentRow = {
  enrolmentId: string;
  studentId: string;
  name: string;
  email: string;
  batchId: string;
  batchName: string;
  placementReady: boolean;
  /** Demo data (made-up email), removed at go-live. */
  isSample: boolean;
  background: Background;
  /** True for a student who finished the batch (alumni); only when asked for. */
  completed?: boolean;
};

// Lists are capped so nothing ever loads "all rows" (checklist F4). A batch is
// at most a few dozen students; paging arrives with the larger views.
export const LIST_LIMIT = 200;

/** Active students; `includeCompleted` adds alumni (for placement). */
export async function visibleStudents(opts: { batchId?: string; includeCompleted?: boolean } = {}): Promise<StudentRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from("enrolment")
    .select("id, status, placement_ready, background, batch:batch_id(id, name), student:student_id(id, full_name, email, is_sample)")
    .in("status", opts.includeCompleted ? ["active", "completed"] : ["active"])
    .limit(LIST_LIMIT);
  if (opts.batchId) query = query.eq("batch_id", opts.batchId);

  const { data, error } = await query;
  if (error) throw new Error(`Couldn't load students (${error.code})`);

  return (data ?? [])
    .flatMap((r) => {
      const batch = one(r.batch);
      const student = one(r.student);
      if (!batch || !student) return [];
      return [{
        enrolmentId: r.id,
        studentId: student.id,
        name: student.full_name,
        email: student.email,
        batchId: batch.id,
        batchName: batch.name,
        placementReady: r.placement_ready,
        isSample: !!student.is_sample,
        background: (r.background ?? {}) as Background,
        completed: r.status === "completed",
      }];
    })
    .sort((a, b) => a.batchName.localeCompare(b.batchName) || a.name.localeCompare(b.name));
}

export type BatchRow = {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  cadence: "weekly" | "monthly";
  partnerName: string;
  programmeId: string;
  /** Every programme the batch runs, main first (0041). */
  programmeIds: string[];
  /** Each programme on its own, main first. */
  programmeList: { id: string; code: string; title: string }[];
  programmeCode: string;
  programmeTitle: string;
  modules: Module[];
  /** Demo batch, removed at go-live. */
  isSample: boolean;
};

export async function visibleBatches(): Promise<BatchRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("batch")
    .select("id, name, starts_on, ends_on, plan_cadence, is_sample, partner:partner_id(name), programme:programme_id(id, code, title, modules)")
    .order("name")
    .limit(LIST_LIMIT);
  if (error) throw new Error(`Couldn't load batches (${error.code})`);

  const progs = await programmesFor((data ?? []).map((b) => b.id));
  return (data ?? []).map((b) => {
    const partner = one(b.partner);
    const main = one(b.programme);
    const list = progs.get(b.id);
    const programme = list?.length ? { id: main?.id ?? list[0].id, ...combine(list) } : main;
    return {
      id: b.id,
      name: b.name,
      startsOn: b.starts_on,
      endsOn: b.ends_on,
      cadence: b.plan_cadence as "weekly" | "monthly",
      partnerName: partner?.name ?? "",
      programmeId: programme?.id ?? "",
      programmeIds: list?.length ? list.map((p) => p.id) : main ? [main.id] : [],
      programmeList: list?.length ? list.map((p) => ({ id: p.id, code: p.code, title: p.title })) : main ? [{ id: main.id, code: main.code, title: main.title }] : [],
      programmeCode: programme?.code ?? "",
      programmeTitle: programme?.title ?? "",
      modules: (programme?.modules ?? []) as Module[],
      isSample: !!b.is_sample,
    };
  });
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const supabase = await createClient();
  const { data } = await supabase.from("app_setting").select("value").eq("key", key).maybeSingle();
  return (data?.value as T) ?? fallback;
}

/** Supabase returns a joined row as an object or a one-item array depending on the relation. */
function one<T>(v: T | T[] | null | undefined): T | undefined {
  return Array.isArray(v) ? v[0] : (v ?? undefined);
}

/** "12 Dec 2026". Takes a date ("2026-12-12") or a full timestamp, shown as the IST date. */
export function formatDate(iso: string) {
  const opts = { day: "numeric", month: "short", year: "numeric" } as const;
  if (iso.length > 10) return new Date(iso).toLocaleDateString("en-IN", { ...opts, timeZone: "Asia/Kolkata" });
  return new Date(iso + "T00:00:00").toLocaleDateString("en-IN", opts);
}

/** The current time, read inside an async server step so render stays pure. */
export async function nowMs() {
  return Date.now();
}

/** Today's date in India as YYYY-MM-DD, read inside an async server step so render stays pure. */
export async function todayIST() {
  return scheduleToday();
}
