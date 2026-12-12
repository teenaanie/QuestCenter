import { NextResponse } from "next/server";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { csvBody, csvFilename, firstDay, lastDay, monthLabel, monthPercent, type Mark } from "@/lib/month";

type Marked = { status: Mark; student_id: string; student: { full_name: string; email: string } | { full_name: string; email: string }[] | null };
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);

/**
 * Attendance as CSV, read as the signed-in person (the access rules decide what
 * comes back). Without ?month: every register, one row per student per class
 * (PRD FR-ATT-4). With ?month=YYYY-MM: that month as a grid, one row per student.
 */
export async function GET(req: Request, ctx: RouteContext<"/batch/[id]/attendance/export">) {
  const me = await getMe();
  if (!me || me === "uninvited" || !["teacher", "ops", "super_admin", "partner"].includes(me.role)) {
    return new NextResponse("Not allowed", { status: 403 });
  }
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const month = new URL(req.url).searchParams.get("month");
  if (month !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return new NextResponse("Bad month", { status: 400 });

  const supabase = await createClient();
  const { data: batch } = await supabase.from("batch").select("name").eq("id", id).maybeSingle();
  if (!batch) return new NextResponse("Not found", { status: 404 });

  let q = supabase.from("attendance_session")
    .select("held_on, topic, online, attendance_mark(status, student_id, student:student_id(full_name, email))")
    .eq("batch_id", id).order("held_on").limit(1000);
  if (month) q = q.gte("held_on", firstDay(month)).lte("held_on", lastDay(month));
  const { data, error } = await q;
  if (error) return new NextResponse("Couldn't read attendance", { status: 500 });

  let rows: (string | number | null)[][];
  if (!month) {
    rows = [["Date", "Topic", "Online", "Student", "Email", "Status"]];
    for (const s of data ?? []) {
      for (const m of (s.attendance_mark ?? []) as Marked[]) {
        const st = one(m.student);
        rows.push([s.held_on, s.topic, s.online ? "yes" : "", st?.full_name ?? "", st?.email ?? "", m.status]);
      }
    }
  } else {
    const days = (data ?? []).map((s) => s.held_on as string);
    const people = new Map<string, { name: string; email: string; marks: Map<string, Mark> }>();
    for (const s of data ?? []) {
      for (const m of (s.attendance_mark ?? []) as Marked[]) {
        const st = one(m.student);
        const p = people.get(m.student_id) ?? { name: st?.full_name ?? "", email: st?.email ?? "", marks: new Map() };
        p.marks.set(s.held_on, m.status);
        people.set(m.student_id, p);
      }
    }
    rows = [["Student", "Email", ...days, `${monthLabel(month)} %`]];
    for (const p of [...people.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      const row = days.map((d) => p.marks.get(d));
      const pct = monthPercent(row);
      rows.push([p.name, p.email, ...row.map((m) => m ?? ""), pct == null ? "" : pct]);
    }
  }

  return new NextResponse(csvBody(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${csvFilename("attendance", batch.name, month ?? "all")}"`,
      "Cache-Control": "no-store",
    },
  });
}
