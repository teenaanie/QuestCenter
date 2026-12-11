import { NextResponse } from "next/server";
import { getMe } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

/** CSV of every register in the batch, one row per student per class (PRD FR-ATT-4). */
export async function GET(_req: Request, ctx: RouteContext<"/batch/[id]/attendance/export">) {
  const me = await getMe();
  if (!me || me === "uninvited" || !["teacher", "ops", "super_admin", "partner"].includes(me.role)) {
    return new NextResponse("Not allowed", { status: 403 });
  }
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const { data: batch } = await supabase.from("batch").select("name").eq("id", id).maybeSingle();
  if (!batch) return new NextResponse("Not found", { status: 404 });
  const { data } = await supabase.from("attendance_session")
    .select("held_on, topic, attendance_mark(status, student:student_id(full_name, email))")
    .eq("batch_id", id).order("held_on").limit(500);

  // Quote every cell, and stop spreadsheet formulas from running when the file is opened.
  const cell = (v: string | null | undefined) => {
    const s = (v ?? "").replace(/"/g, '""');
    return `"${/^[=+\-@]/.test(s) ? "'" + s : s}"`;
  };
  const lines = ["Date,Topic,Student,Email,Status"];
  for (const s of data ?? []) {
    for (const m of (s.attendance_mark ?? []) as { status: string; student: { full_name: string; email: string } | { full_name: string; email: string }[] | null }[]) {
      const st = Array.isArray(m.student) ? m.student[0] : m.student;
      lines.push([s.held_on, s.topic, st?.full_name, st?.email, m.status].map(cell).join(","));
    }
  }
  const name = batch.name.replace(/[^A-Za-z0-9-]+/g, "-").slice(0, 60);
  return new NextResponse(lines.join("\n") + "\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="attendance-${name}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
