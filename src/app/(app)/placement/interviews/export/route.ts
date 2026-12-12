import { createClient } from "@/lib/supabase/server";
import { csvAllowed, csvResponse, one } from "@/lib/csv-route";
import { STAGES, type Stage } from "@/lib/tracking";

/** Every job interview the placement team can see, as CSV. */
export async function GET() {
  const { refuse } = await csvAllowed("placement", "ops", "super_admin");
  if (refuse) return refuse;
  const supabase = await createClient();
  const { data, error } = await supabase.from("placement_interview")
    .select("company, role_title, held_on, stage, monthly_salary_inr, joining_on, ended_on, confirmed_at, notes, student:student_id(full_name, email)")
    .order("held_on", { ascending: false }).limit(5000);
  if (error) return new Response("Couldn't read job interviews", { status: 500 });
  const rows: (string | number | null)[][] = [["Student", "Email", "Company", "Role", "Date", "Stage", "Monthly salary (INR)", "Joining date", "Ended on", "Confirmed", "Notes"]];
  for (const r of data ?? []) {
    const s = one(r.student as unknown as { full_name: string; email: string } | null);
    rows.push([s?.full_name ?? "", s?.email ?? "", r.company, r.role_title ?? "", r.held_on, STAGES[r.stage as Stage] ?? r.stage,
      r.monthly_salary_inr ?? "", r.joining_on ?? "", r.ended_on ?? "", r.confirmed_at ? "yes" : "", r.notes ?? ""]);
  }
  return csvResponse(rows, "job-interviews");
}
