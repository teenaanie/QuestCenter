import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { csvAllowed, csvResponse, one } from "@/lib/csv-route";

/** The batch's students as CSV, read as the signed-in person. */
export async function GET(_req: Request, ctx: RouteContext<"/batch/[id]/people/export">) {
  const { refuse } = await csvAllowed("teacher", "ops", "super_admin", "partner");
  if (refuse) return refuse;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: batch } = await supabase.from("batch").select("name").eq("id", id).maybeSingle();
  if (!batch) return new NextResponse("Not found", { status: 404 });
  const { data, error } = await supabase.from("enrolment")
    .select("status, placement_ready, background, created_at, student:student_id(full_name, email)")
    .eq("batch_id", id).in("status", ["active", "pending", "completed"]).limit(2000);
  if (error) return new NextResponse("Couldn't read students", { status: 500 });
  const rows: (string | number | null)[][] = [["Name", "Email", "Status", "Degree", "Year", "English level", "Ready for placement", "Added on"]];
  for (const e of (data ?? []).sort((a, b) => (one(a.student)?.full_name ?? "").localeCompare(one(b.student)?.full_name ?? ""))) {
    const s = one(e.student as unknown as { full_name: string; email: string } | null);
    const bg = (e.background ?? {}) as { degree?: string; year?: string; english_level?: string };
    rows.push([s?.full_name ?? "", s?.email ?? "", e.status, bg.degree ?? "", bg.year ?? "", bg.english_level ?? "", e.placement_ready ? "yes" : "", String(e.created_at).slice(0, 10)]);
  }
  return csvResponse(rows, "students", batch.name);
}
