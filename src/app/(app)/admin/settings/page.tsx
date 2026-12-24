import { FoldCard } from "../../fold-card";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { ActionForm } from "../../action-form";
import { saveSetting } from "../actions";

export const metadata: Metadata = { title: "Settings" };
export const instant = false;

type Field = { key: string; label: string; help: string; kind: "number" | "url" | "model" | "level"; unit?: string; superOnly?: boolean };

const GROUPS: { title: string; fields: Field[] }[] = [
  { title: "Attendance", fields: [
    { key: "attendance.threshold_percent", label: "Low-attendance line", help: "Students below this get a weekly reminder and are flagged to their teacher.", kind: "number", unit: "%" },
    { key: "attendance.window_days", label: "Counted over", help: "How far back attendance is counted.", kind: "number", unit: "days" },
  ]},
  { title: "Learning plan and support", fields: [
    { key: "plan.behind_threshold_weeks", label: "Behind-plan warning", help: "A student this far behind their plan is marked at risk.", kind: "number", unit: "weeks" },
    { key: "support.response_days", label: "Talk to Us response target", help: "Requests waiting longer than this show as overdue.", kind: "number", unit: "working days" },
  ]},
  { title: "Reminders", fields: [
    { key: "reminder.class_minutes_before", label: "Class reminder", help: "Students and teachers are reminded this long before each class (holidays and breaks are skipped). 0 turns class reminders off.", kind: "number", unit: "minutes before" },
    { key: "reminder.assignment_days_before", label: "Assignment reminder", help: "Students who haven't handed in are reminded this many days before the due date, and again if it's overdue. 0 sends only the overdue reminder.", kind: "number", unit: "days before" },
  ]},
  { title: "Interviews", fields: [
    { key: "interview.max_attempts", label: "English interview attempts", help: "Per student. Teachers and ops can grant extra attempts to one student.", kind: "number" },
    { key: "interview.technical_url", label: "Technical interview link", help: "Where the technical interview button sends students (NG).", kind: "url" },
  ]},
  { title: "Placement suggestion", fields: [
    { key: "placement.suggest_attendance", label: "Attendance at least", help: "A student meeting all three shows as \"Suggested\" for placement. A teacher or founder still decides.", kind: "number", unit: "%" },
    { key: "placement.suggest_handed_in", label: "Assignments handed in at least", help: "Share of due assignments handed in.", kind: "number", unit: "%" },
    { key: "placement.suggest_english", label: "Best English interview level at least", help: "From the practice English interview.", kind: "level" },
  ]},
  { title: "AI tutor", fields: [
    { key: "tutor.daily_question_cap", label: "Questions per student per day", help: "Keeps AI cost under control. 0 turns the tutor off.", kind: "number" },
  ]},
  { title: "AI models and budget (super admin)", fields: [
    { key: "ai.credit_balance_inr", label: "Claude account credit", help: "Claude doesn't let this app read its balance. Each time you add credit or check it, enter the balance from console.anthropic.com under Plans & Billing in rupees (the console shows dollars; multiply by the rate below). The app then subtracts the Claude use it logs, so the figure above is an estimate. Voice costs billed by Sarvam are not included.", kind: "number", unit: "₹", superOnly: true },
    { key: "ai.credit_warn_inr", label: "Warn me when about this much is left", help: "Founders and ops get a bell alert, at most once every 12 hours. 0 turns the warning off.", kind: "number", unit: "₹", superOnly: true },
    { key: "ai.monthly_cap_inr", label: "Monthly AI budget", help: "AI features pause for the rest of the month once this is spent.", kind: "number", unit: "₹", superOnly: true },
    { key: "ai.inr_per_usd", label: "Rupees per US dollar", help: "AI providers bill in dollars; spend is shown in rupees at this rate.", kind: "number", unit: "₹", superOnly: true },
    { key: "ai.model.tutor", label: "Tutor model", help: "Answers students' questions. Cheapest model that answers well.", kind: "model", superOnly: true },
    { key: "ai.model.translate", label: "Translation model", help: "Translates tutor answers into Hindi or Marathi on request.", kind: "model", superOnly: true },
    { key: "ai.model.plan", label: "Learning plan model", help: "Drafts the weekly or monthly plans.", kind: "model", superOnly: true },
    { key: "ai.model.interview_partner", label: "Interviewer model", help: "Speaks as the interviewer during practice.", kind: "model", superOnly: true },
    { key: "ai.model.interview_evaluate", label: "Interview scoring model", help: "Writes the interview report.", kind: "model", superOnly: true },
  ]},
];

export default async function SettingsPage() {
  const me = await requireRole("ops", "super_admin");
  const isSuper = me.role === "super_admin";
  const supabase = await createClient();
  const { data } = await supabase.from("app_setting").select("key, value, updated_at, updater:updated_by(full_name)");
  const byKey = new Map((data ?? []).map((r) => [r.key, r]));
  const status = isSuper
    ? ((await supabase.rpc("ai_credit_status")).data as { left: number; recorded: number; since: string; warn: number } | null)
    : null;
  const { data: audit } = await supabase.from("audit_event").select("at, entity_id, before, after, actor:actor_id(full_name)")
    .eq("action", "update_setting").order("at", { ascending: false }).limit(10);

  return (
    <>
      <div>
        <p className="small muted"><Link href="/admin">← Admin</Link></p>
        <h1>Settings</h1>
        <p className="muted">Changes take effect straight away and are recorded in the audit log.</p>
      </div>
      {GROUPS.map((g) => (
        <section key={g.title} className="card stack">
          <h2>{g.title}</h2>
          {isSuper && g.title.startsWith("AI models and budget") && (status ? (
            <p className={`notice ${status.left < status.warn ? "error" : "info"}`} role={status.left < status.warn ? "alert" : "status"} style={{ margin: 0 }}>
              <strong>Claude credit left: about ₹{status.left.toLocaleString("en-IN")}.</strong>{" "}
              {status.left < status.warn ? "That is below your warning line. Add credit at console.anthropic.com, then enter the new balance below. " : ""}
              Worked out from ₹{status.recorded.toLocaleString("en-IN")} recorded on {new Date(status.since).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}, minus the Claude use logged since.
            </p>
          ) : (
            <p className="notice info" style={{ margin: 0 }}>Credit isn&apos;t tracked yet. Enter the Claude account balance below to turn on the low-credit warning.</p>
          ))}
          {g.fields.map((f) => {
            const row = byKey.get(f.key);
            const value = row ? (typeof row.value === "string" ? row.value : JSON.stringify(row.value)) : "";
            const editable = isSuper || !f.superOnly;
            const updater = row?.updater as { full_name: string } | { full_name: string }[] | null | undefined;
            const who = Array.isArray(updater) ? updater[0]?.full_name : updater?.full_name;
            return (
              <div key={f.key} className="stack" style={{ gap: 4, maxWidth: 520 }}>
                {editable ? (
                  // A level is saved as text, like a model name; the database checks the value.
                  <ActionForm action={saveSetting} hidden={{ key: f.key, kind: f.kind === "level" ? "model" : f.kind }} label="Save">
                    <label>{f.label}{f.unit && <span className="muted"> ({f.unit})</span>}
                      {f.kind === "level" ? (
                        <select name="value" defaultValue={value.replace(/"/g, "")} required>
                          {["A2", "B1", "B2", "C1"].map((l) => <option key={l} value={l}>{l}</option>)}
                        </select>
                      ) : (
                        <input name="value" defaultValue={value} required
                          type={f.kind === "number" ? "number" : f.kind === "url" ? "url" : "text"}
                          inputMode={f.kind === "number" ? "numeric" : undefined} step="any" />
                      )}
                    </label>
                  </ActionForm>
                ) : (
                  <p style={{ margin: 0 }}>{f.label}: <strong>{value}</strong>{f.unit && ` ${f.unit}`}</p>
                )}
                <p className="small muted" style={{ margin: 0 }}>
                  {f.help}{row?.updated_at && who ? ` Last changed by ${who}.` : ""}
                </p>
              </div>
            );
          })}
        </section>
      ))}
      <FoldCard id="settings-recent-changes" title="Recent changes" defaultOpen>
        {(audit ?? []).length === 0 ? <p className="muted small" style={{ margin: 0 }}>No changes yet.</p> : (
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {(audit ?? []).map((a, i) => {
              const actor = a.actor as { full_name: string } | { full_name: string }[] | null;
              const name = Array.isArray(actor) ? actor[0]?.full_name : actor?.full_name;
              return <li key={i}>{new Date(a.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · {name ?? "system"} changed <code>{a.entity_id}</code> from {JSON.stringify(a.before)} to {JSON.stringify(a.after)}</li>;
            })}
          </ul>
        )}
      </FoldCard>
    </>
  );
}
